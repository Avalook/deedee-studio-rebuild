// Builds a snapshot into a site, validates it and only then switches the live/preview symlink.
//   node cli.mjs publish|preview --id <id>    (snapshot.json already written by the CMS)
//   node cli.mjs rollback --id <releaseId>
// The last stdout line is a JSON result.
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import {
  copyFile,
  cp,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { expectedRoutes, validateSite } from './validate.mjs'

const ROOT = process.env.DD_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VAR = process.env.DD_VAR || path.join(ROOT, 'var')
const MEDIA = path.join(VAR, 'media')
const LOCK = path.join(VAR, 'publish.lock')
const BUILD_TIMEOUT_MS = 10 * 60 * 1000

async function lock() {
  await mkdir(VAR, { recursive: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(LOCK, 'wx')
      await handle.writeFile(String(process.pid))
      await handle.close()
      return
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const pid = Number(await readFile(LOCK, 'utf8').catch(() => 0))
      let alive = false
      try {
        if (pid > 0) alive = process.kill(pid, 0)
      } catch {
        alive = false
      }
      if (alive) throw new Error(`Đang có một lượt đăng khác (pid ${pid}).`)
      await unlink(LOCK).catch(() => {})
    }
  }
  throw new Error('Không lấy được khoá đăng bài.')
}

/** rename() over an existing symlink is atomic: readers see the old site or the new one. */
async function point(link, target) {
  const tmp = `${link}.tmp-${process.pid}`
  await rm(tmp, { force: true })
  await symlink(path.relative(path.dirname(link), target), tmp)
  await rename(tmp, link)
}

function astroBuild(snapshot, outDir) {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', ['--filter', '@dd/web', 'build'], {
      cwd: ROOT,
      env: {
        ...process.env,
        PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
        NODE_ENV: 'production',
        SNAPSHOT: snapshot,
        MEDIA_DIR: MEDIA,
        OUT_DIR: outDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    let tail = ''
    const collect = (d) => {
      process.stdout.write(d)
      tail = (tail + d).slice(-2000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    const timer = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), BUILD_TIMEOUT_MS)
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`Astro build lỗi (mã ${code}):\n${tail}`))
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
  for (const url of urls) {
    if (!url.startsWith('/media/') || url.includes('..')) {
      missing.push(url)
      continue
    }
    const relative = url.slice('/media/'.length)
    const to = path.join(outDir, 'media', relative)
    await mkdir(path.dirname(to), { recursive: true })
    // Clone where the file system can (APFS), so releases do not multiply disk use.
    await copyFile(path.join(MEDIA, relative), to, constants.COPYFILE_FICLONE).catch(() => missing.push(url))
  }
  if (missing.length) throw new Error(`Thiếu tệp media: ${missing.slice(0, 10).join(', ')}`)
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
  await lock()
  locked = true
  result = { ok: true, ...(command === 'rollback' ? await rollback(values.id) : await build(command, values.id)) }
} catch (error) {
  result = { ok: false, error: error.message }
  process.exitCode = 1
} finally {
  if (locked) await unlink(LOCK).catch(() => {})
}
console.log(`\n${JSON.stringify(result)}`)
