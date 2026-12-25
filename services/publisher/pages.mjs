// A finished site folder -> a copy that works at a GitHub Pages address -> one commit on the Pages branch.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { legacyTarget, SAME_PAGE } from '../static/legacy.mjs'
import { cloneTree } from './clone.mjs'
import { clearLocks, git, PID, remoteHead } from './git.mjs'

const FORM_FAILED = { vi: 'Form chưa nối. Vui lòng gửi email tới contact@deedeestudio.net.', en: 'This form is not connected yet. Please email contact@deedeestudio.net.' }
// Addresses of the old website that have changed. A static host cannot redirect, so each gets a tiny page.
const OLD = JSON.parse(readFileSync(new URL('./old-addresses.json', import.meta.url), 'utf8'))
// On the "not found" page: the same rules as in ../static/legacy.mjs for names that no list has foreseen.
const NEW_NAME = `(function(){try{var b=BASE,p=decodeURIComponent(location.pathname).slice(b.length).normalize('NFC'),t=function(a){return p.replace(/&/g,a).replace(/['’"“”:;,.!?()[\\]+]/g,'').replace(/-{2,}/g,'-').replace(/-(?=\\/|$)/g,'').replace(/\\/$/,'')},c=[t('and'),t('')];(function next(){var x=c.shift();if(!x)return;if(x===p.replace(/\\/$/,''))return next();var u=b+x.split('/').map(encodeURIComponent).join('/')+'/';fetch(u,{method:'HEAD'}).then(function(r){r.ok?location.replace(u):next()},next)})()}catch(e){}})()`
// GitHub's limits: 1 GB for a site, 100 MB for a file.
const MAX_SITE = 950 * 1024 * 1024
const MAX_FILE = 99 * 1024 * 1024

const escaped = (text) => text.replaceAll('"', '&quot;')

/**
 * @param {{ from: string, to: string, url: string, id: string, hidden?: boolean, formWorks?: boolean, skip?: string[] }} options
 *   url: where the copy will be served; hidden: ask search engines to stay away; skip: page names to leave out
 */
export async function makePagesCopy({ from, to, url, id, hidden = true, formWorks = false, skip = [] }) {
  url = url.replace(/\/$/, '')
  const base = new URL(url).pathname.replace(/\/$/, '')
  rmSync(to, { recursive: true, force: true })
  await cloneTree(from, to)
  for (const slug of skip) for (const lang of ['', 'en']) rmSync(path.join(to, lang, slug), { recursive: true, force: true })
  if (hidden) rmSync(path.join(to, 'sitemap.xml'), { force: true })

  // An address from the site root starts with one slash, not two.
  const rooted = (value) => value.replace(/^(\s*)\/(?!\/)/, `$1${base}/`)
  const robots = hidden ? '<meta name="robots" content="noindex,nofollow">' : ''
  const page = (html) => {
    const lang = /<html[^>]*lang="en"/.test(html) ? 'en' : 'vi'
    let out = html
      .replace(/(\s(?:href|src|poster|data-src|data-endpoint)=")([^"]*)/g, (_, name, value) => name + rooted(value))
      .replace(/(\s(?:srcset|imagesrcset)=")([^"]*)/gi, (_, name, value) => name + value.split(',').map(rooted).join(','))
      .replace(/(url\((?:["']|&quot;|&#x27;)?)\/(?!\/)/g, `$1${base}/`)
      .replaceAll(/http:\/\/(?:localhost|127\.0\.0\.1):\d+/g, url)
    if (!formWorks) out = out.replace(/(data-messages="[^"]*?&quot;failed&quot;:&quot;).*?(?=&quot;[,}])/g, (_, before) => before + escaped(FORM_FAILED[lang]))
    return out.replace('<head>', `<head>${robots}`)
  }

  let pages = 0
  let total = 0
  for (const file of readdirSync(to, { recursive: true })) {
    const full = path.join(to, file)
    const info = statSync(full)
    if (!info.isFile()) continue
    if (info.size > MAX_FILE) throw new Error(`Tệp quá lớn, GitHub không nhận (tối đa 99 MB): ${file}`)
    total += info.size
    if (!/\.(html|css)$/.test(file)) continue
    writeFileSync(full, page(readFileSync(full, 'utf8')))
    if (file.endsWith('.html')) pages++
  }
  if (total > MAX_SITE) throw new Error(`Website nặng ${Math.round(total / 1024 / 1024)} MB, GitHub chỉ nhận tới 1 GB. Bớt ảnh hoặc video rồi đăng lại.`)

  // Search engines treat an immediate refresh with a canonical address as "moved for good".
  const moved = (target) => {
    const href = escaped(`${base}${target}`)
    return `<!doctype html><html><head><meta charset="utf-8">${robots}<link rel="canonical" href="${escaped(new URL(target.replace(/^\//, ''), `${url}/`).href)}"><meta http-equiv="refresh" content="0;url=${href}"><title>DeeDee</title></head><body><a href="${href}">DeeDee</a></body></html>`
  }
  const names = [...['', 'en/'].flatMap((lang) => Object.keys(SAME_PAGE).map((old) => lang + old)), ...OLD]
  for (const old of names) {
    // Windows has no file names with a colon: those few are left to the script in 404.html.
    if (/[:<>"|?*\\]/.test(old)) continue
    const folder = path.join(to, old)
    if (existsSync(path.join(folder, 'index.html'))) continue
    const found = await legacyTarget(to, `/${old.split('/').map(encodeURIComponent).join('/')}`)
    if (!found) continue
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'index.html'), moved(found.to.includes('?') ? found.to.replace('?', '/?') : `${found.to}/`))
  }
  if (!existsSync(path.join(to, '404.html'))) {
    writeFileSync(
      path.join(to, '404.html'),
      `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Không tìm thấy trang | DeeDee</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;text-align:center;padding:24px;background:#1b1333;color:#fff;font:18px/1.5 system-ui,sans-serif}a{color:#ffd24a}</style></head><body><h1>Không tìm thấy trang</h1><p>Trang này đã đổi địa chỉ hoặc không còn nữa.</p><p><a href="${base}/">Về trang chủ</a> · <a href="${base}/en/">English</a></p><script>${NEW_NAME.replace('BASE', JSON.stringify(base))}</script></body></html>`,
    )
  }
  writeFileSync(path.join(to, '.nojekyll'), '')
  writeFileSync(path.join(to, 'release.json'), JSON.stringify({ id }))
  return { pages, bytes: total }
}

/**
 * Puts `folder` on `branch` of `remote` as one new commit. All or nothing: visitors keep the old site when it fails.
 * `store` is a private Git folder kept between runs, so that only what changed is sent.
 */
export async function pushFolder({ folder, store, remote, branch, message }) {
  if (!existsSync(path.join(store, 'HEAD'))) {
    mkdirSync(store, { recursive: true })
    await git(['init', '--quiet', '--bare', store])
  }
  await clearLocks(store)
  for (let attempt = 1; ; attempt++) {
    const parent = await remoteHead(remote, branch)
    if (parent) {
      const known = await git(['cat-file', '-e', `${parent}^{tree}`], { cwd: store }).then(() => true, () => false)
      if (!known) {
        // Names of files only: their contents are already here or not needed. A named remote makes Git remember that.
        await git(['config', 'remote.origin.url', remote], { cwd: store })
        await git(['config', 'remote.origin.promisor', 'true'], { cwd: store })
        await git(['config', 'remote.origin.partialclonefilter', 'blob:none'], { cwd: store })
        await git(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', `+refs/heads/${branch}:refs/deedee/seen`], { cwd: store })
      }
    }
    const env = { GIT_DIR: store, GIT_WORK_TREE: folder }
    await git(['add', '--all', '--force', '.'], { cwd: folder, env })
    const tree = await git(['write-tree', '--missing-ok'], { cwd: folder, env })
    if (parent && tree === (await git(['rev-parse', `${parent}^{tree}`], { cwd: store }))) return { commit: parent, changed: false }
    const commit = await git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message], { cwd: store })
    try {
      await git(['push', '--quiet', remote, `${commit}:refs/heads/${branch}`], { cwd: store, timeout: 6 * 60 * 60 * 1000, pidFile: path.join(store, PID) })
    } catch (error) {
      // Somebody else was a moment faster. The site is made from the whole content, so just put it on top.
      if (error.kind === 'behind' && attempt < 3) continue
      throw error
    }
    await git(['update-ref', 'refs/deedee/seen', commit], { cwd: store })
    return { commit, changed: true }
  }
}
