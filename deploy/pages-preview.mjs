// Turns a published site folder into a view-only copy that works under a sub-address such as GitHub Pages.
//   node deploy/pages-preview.mjs <site folder> <new empty folder> <https://owner.github.io/repo>
// Kept out of search engines. Leaves out the trial pages. The contact form cannot send from there and says so.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [from, to, address] = process.argv.slice(2)
if (!address) throw new Error('Cần: <thư mục web> <thư mục mới> <địa chỉ>')
if (existsSync(to)) throw new Error(`${to} đã có sẵn`)
const url = address.replace(/\/$/, '')
const base = new URL(url).pathname
const SKIP = ['khuyen-mai-mau', 'khuyen-mai-tu-dung']
const FORM_FAILED = { vi: 'Đây là bản xem thử nên form chưa gửi được.', en: 'This is a preview, so the form cannot send yet.' }

cpSync(from, to, { recursive: true })
for (const slug of SKIP) for (const lang of ['', 'en']) rmSync(path.join(to, lang, slug), { recursive: true, force: true })
rmSync(path.join(to, 'sitemap.xml'), { force: true })

// An address from the site root: starts with one slash, not two.
const rooted = (value) => value.replace(/^(\s*)\/(?!\/)/, `$1${base}/`)
const escaped = (text) => text.replaceAll('"', '&quot;')

function page(html) {
  const lang = /<html[^>]*lang="en"/.test(html) ? 'en' : 'vi'
  return html
    .replace(/(\s(?:href|src|poster|data-src|data-endpoint)=")([^"]*)/g, (_, name, value) => name + rooted(value))
    .replace(/(\s(?:srcset|imagesrcset)=")([^"]*)/gi, (_, name, value) => name + value.split(',').map(rooted).join(','))
    .replace(/(url\((?:["']|&quot;|&#x27;)?)\/(?!\/)/g, `$1${base}/`)
    .replace(/(data-messages="[^"]*?&quot;failed&quot;:&quot;).*?(?=&quot;[,}])/g, (_, before) => before + escaped(FORM_FAILED[lang]))
    .replaceAll(/http:\/\/localhost:\d+/g, url)
    .replace('<head>', '<head><meta name="robots" content="noindex,nofollow">')
}

let pages = 0
for (const file of readdirSync(to, { recursive: true })) {
  if (!/\.(html|css)$/.test(file)) continue
  const full = path.join(to, file)
  writeFileSync(full, page(readFileSync(full, 'utf8')))
  if (file.endsWith('.html')) pages++
}
// Old addresses still used inside articles. The real server redirects them; a static host needs a page.
for (const [old, now] of Object.entries({ careers: 'carrers', 'en/careers': 'en/carrers', 'en/aboutus': 'en/studio' })) {
  mkdirSync(path.join(to, old), { recursive: true })
  writeFileSync(path.join(to, old, 'index.html'), `<!doctype html><html><head><meta name="robots" content="noindex,nofollow"><meta http-equiv="refresh" content="0;url=${base}/${now}/"><title>DeeDee</title></head><body><a href="${base}/${now}/">DeeDee</a></body></html>`)
}
writeFileSync(path.join(to, '.nojekyll'), '')
console.log(`${pages} trang, địa chỉ ${url}/`)
