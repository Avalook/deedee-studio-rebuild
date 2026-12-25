// Builds a snapshot into a site, validates it and only then switches the live/preview symlink.
//   node cli.mjs publish|preview --id <id>    (snapshot.json already written by the CMS)
//   node cli.mjs rollback --id <releaseId>
// The last stdout line is a JSON result.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  cp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { cloneFiles } from './clone.mjs'
import { lock, unlock } from './lock.mjs'
import { expectedRoutes, validateSite } from './validate.mjs'

const ROOT = process.env.DD_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VAR = process.env.DD_VAR || path.join(ROOT, 'var')
const MEDIA = path.join(VAR, 'media')
const BUILD_TIMEOUT_MS = 10 * 60 * 1000
const HELD = process.env.DD_LOCK_HELD === '1'

const WIN = process.platform === 'win32'

/** rename() over an existing symlink is atomic: readers see the old site or the new one. */
async function point(link, target) {
  const tmp = `${link}.tmp-${process.pid}`
  await rm(tmp, { force: true })
  if (WIN) {
    // Only junctions are open to everybody there, and nothing can be renamed over them. This is the copy on the
    // person's own machine, so a blink without it does no harm.
    await symlink(target, tmp, 'junction')
    await rm(link, { force: true })
    await rename(tmp, link)
    return
  }
  await symlink(path.relative(path.dirname(link), target), tmp)
  await rename(tmp, link)
}

function astroBuild(snapshot, outDir) {
  return new Promise((resolve, reject) => {
    // Astro itself, not through pnpm: the app has no pnpm.
    const web = path.join(ROOT, 'apps/web')
    const astro = path.dirname(createRequire(path.join(web, 'package.json')).resolve('astro/package.json'))
    const child = spawn(process.execPath, [path.join(astro, 'bin/astro.mjs'), 'build'], {
      cwd: web,
      env: {
        ...process.env,
        // Building needs no way into GitHub or the database.
        DD_GIT_TOKEN: undefined,
        DATABASE_URL: undefined,
        PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
        NODE_ENV: 'production',
        SNAPSHOT: snapshot,
        MEDIA_DIR: MEDIA,
        OUT_DIR: outDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: !WIN,
      windowsHide: true,
    })
    let tail = ''
    const collect = (d) => {
      process.stdout.write(d)
      tail = (tail + d).slice(-30_000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    const stop = () => {
      try {
        if (WIN) child.kill()
        else process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* already gone */
      }
    }
    const timer = setTimeout(stop, BUILD_TIMEOUT_MS)
    // The build runs in a group of its own, so it has to be taken along when this process ends early.
    process.once('exit', stop)
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      process.off('exit', stop)
      if (code === 0) resolve()
      else {
        // The reason comes before a long list of places in the code.
        const reason = /ENOSPC[^\n]*|\[ERROR\][^\n]*/.exec(tail)?.[0] ?? ''
        reject(new Error(`Astro build lỗi (mã ${code}): ${reason}\n${tail.slice(-2000)}`))
      }
    })
  })
}

async function copyMedia(snapshot, outDir) {
  const urls = new Set()
  for (const media of Object.values(snapshot.media)) {
    urls.add(media.url)
    for (const variant of media.variants ?? []) urls.add(variant.url)
  }
  const missing = []
  const pairs = []
  for (const url of urls) {
    const relative = url.slice('/media/'.length)
    const from = path.join(MEDIA, relative)
    if (!url.startsWith('/media/') || url.includes('..') || !existsSync(from)) missing.push(url)
    else pairs.push([from, path.join(outDir, 'media', relative)])
  }
  if (missing.length) throw new Error(`Thiếu tệp media: ${missing.slice(0, 10).join(', ')}`)
  await cloneFiles(pairs)
}

/**
 * In the app the public site lives on GitHub Pages. First the content is saved, which also finds out whether another
 * machine has newer work; then the site goes out in one commit. Any failure leaves the public site as it was.
 */
async function goOnline(id, site) {
  const { DD_CONTENT_DIR, DD_CONTENT_REMOTE, DD_PAGES_REMOTE, DD_PAGES_BRANCH, DD_PAGES_SKIP, DD_PAGES_PUBLIC, DATABASE_URL, SITE_URL } = process.env
  // Loaded only here: a server publishes by switching a link and needs neither.
  if (DD_CONTENT_REMOTE) {
    const { ContentStore } = await import('./content.mjs')
    const store = new ContentStore({ dir: DD_CONTENT_DIR, databaseUrl: DATABASE_URL, remote: DD_CONTENT_REMOTE })
    await store.prepare()
    await store.save(`Đăng website ${id}`)
    console.log('Đã cất nội dung.')
  }
  if (!DD_PAGES_REMOTE) return
  const { makePagesCopy, pushFolder } = await import('./pages.mjs')
  const folder = path.join(VAR, 'pages-copy')
  const { pages, bytes } = await makePagesCopy({ from: site, to: folder, url: SITE_URL, id, hidden: DD_PAGES_PUBLIC !== '1', skip: DD_PAGES_SKIP?.split(',').filter(Boolean) })
  const { changed } = await pushFolder({ folder, store: path.join(VAR, 'pages.git'), remote: DD_PAGES_REMOTE, branch: DD_PAGES_BRANCH || 'gh-pages', message: `Website ${id}` })
  await rm(folder, { recursive: true, force: true })
  console.log(`Đã gửi lên mạng: ${pages} trang, ${Math.round(bytes / 1024 / 1024)} MB${changed ? '' : ' (không có gì mới)'}.`)
}

async function build(mode, id) {
  const dir = path.join(VAR, mode === 'preview' ? 'preview-builds' : 'releases', id)
  const site = path.join(dir, 'site')
  const snapshotFile = path.join(dir, 'snapshot.json')
  const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8'))
  if (mode === 'publish' && snapshot.release.preview !== false) {
    throw new Error('Snapshot chứa bản nháp, không được đăng.')
  }
  await rm(site, { recursive: true, force: true })
  // Astro renames its own temporary files into the output folder, which fails across file systems (a Docker
  // volume is one). So it builds next to its sources and the result is copied over.
  const work = path.join(ROOT, 'apps/web', `.out-${path.basename(path.dirname(site))}`)
  await rm(work, { recursive: true, force: true })
  await astroBuild(snapshotFile, work)
  await cp(work, site, { recursive: true })
  await rm(work, { recursive: true, force: true })
  if (!(await stat(site).catch(() => null))?.isDirectory()) throw new Error('Build không tạo ra thư mục site.')
  await copyMedia(snapshot, site)

  const routes = expectedRoutes(snapshot)
  const known = new Set()
  let problems = await validateSite(site, routes, known)
  // A preview holds everybody's drafts: one unfinished link must not take it away from the others.
  // Publishing still refuses it.
  if (mode === 'preview') {
    const links = problems.filter((p) => !p.startsWith('Thiếu trang:'))
    if (links.length) console.log(`CẢNH BÁO - ${links.length} liên kết hỏng, sẽ chặn đăng:\n${links.slice(0, 20).join('\n')}`)
    problems = problems.filter((p) => p.startsWith('Thiếu trang:'))
  }
  if (known.size) console.log(`CẢNH BÁO - liên kết tới nội dung chưa chuyển đổi: ${[...known].join(', ')}`)
  if (problems.length) {
    throw new Error(`Kiểm tra bản build thất bại (${problems.length} lỗi):\n${problems.slice(0, 20).join('\n')}`)
  }

  if (mode === 'publish') await goOnline(id, site)
  await writeFile(path.join(dir, 'ok'), new Date().toISOString())
  await point(path.join(VAR, mode === 'preview' ? 'preview' : 'current'), site)

  if (mode === 'preview') {
    const builds = path.join(VAR, 'preview-builds')
    for (const old of await readdir(builds)) {
      if (old !== id) await rm(path.join(builds, old), { recursive: true, force: true })
    }
  }
  if (mode === 'publish') await prune(id)
  return { pages: routes.length }
}

/** Old releases fill a small server's disk. Keep the newest ones (release ids sort by time) to roll back to. */
async function prune(current) {
  const keep = Number(process.env.KEEP_RELEASES || 0)
  if (!keep) return
  const releases = path.join(VAR, 'releases')
  const ids = (await readdir(releases)).sort().reverse()
  for (const old of ids.slice(Math.max(keep, 2))) {
    if (old !== current) await rm(path.join(releases, old), { recursive: true, force: true })
  }
}

async function rollback(id) {
  if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error('Mã bản phát hành không hợp lệ.')
  const dir = path.join(VAR, 'releases', id)
  await stat(path.join(dir, 'ok')).catch(() => {
    throw new Error(`Không tìm thấy bản đã đăng thành công: ${id}`)
  })
  const snapshot = JSON.parse(await readFile(path.join(dir, 'snapshot.json'), 'utf8'))
  const routes = expectedRoutes(snapshot)
  const problems = await validateSite(path.join(dir, 'site'), routes)
  if (problems.length) throw new Error(`Bản cũ không còn nguyên vẹn:\n${problems.slice(0, 10).join('\n')}`)
  await goOnline(id, path.join(dir, 'site'))
  await point(path.join(VAR, 'current'), path.join(dir, 'site'))
  return { pages: routes.length }
}

const { positionals, values } = parseArgs({ allowPositionals: true, options: { id: { type: 'string' } } })
const [command] = positionals
let locked = false
let result
try {
  if (!values.id || !['publish', 'preview', 'rollback'].includes(command)) {
    throw new Error('Dùng: cli.mjs publish|preview|rollback --id <id>')
  }
  // In the app the admin holds the lock for this process.
  if (!HELD) await lock(VAR)
  locked = true
  result = { ok: true, ...(command === 'rollback' ? await rollback(values.id) : await build(command, values.id)) }
} catch (error) {
  const full = /ENOSPC|No space left on device/i.test(error.message)
  if (full) console.log(error.message)
  result = { ok: false, error: full ? 'Ổ đĩa đã đầy. Xoá bớt tệp trên máy rồi đăng lại.' : error.message }
  process.exitCode = 1
  // A failed build is of no use to anyone; its snapshot stays for finding out why.
  if (locked && command !== 'rollback') {
    await rm(path.join(VAR, command === 'preview' ? 'preview-builds' : 'releases', values.id, 'site'), { recursive: true, force: true }).catch(() => {})
    await rm(path.join(ROOT, 'apps/web', `.out-${values.id}`), { recursive: true, force: true }).catch(() => {})
    await rm(path.join(VAR, 'pages-copy'), { recursive: true, force: true }).catch(() => {})
  }
} finally {
  if (locked && !HELD) await unlock(VAR)
}
console.log(`\n${JSON.stringify(result)}`)
