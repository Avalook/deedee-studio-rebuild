// Checks a view-only copy: every internal address in every page exists, then key pages in a real browser.
//   node bench/pages-preview-check.mjs <folder> <address it is served at>
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [dir, address] = process.argv.slice(2)
const url = address.replace(/\/$/, '')
const base = new URL(url).pathname
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ĐẠT ' : 'LỖI '} ${name} ${detail}`)
}

// Already gone on the old website too (404 there on 24/12/2026).
const GONE = `${base}/media/posts/cfec53de73695decb7848a.mp4`
const missing = new Map()
const outside = new Map()
let count = 0
let open = 0
for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(path.join(dir, file), 'utf8')
  if (!html.includes('content="noindex,nofollow"')) open++
  const found = [
    ...[...html.matchAll(/\s(?:href|src|poster|data-src)="(\/(?!\/)[^"]*)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/\s(?:srcset|imagesrcset)="([^"]*)"/gi)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s/)[0])),
    ...[...html.matchAll(/url\((?:["']|&quot;|&#x27;)?(\/(?!\/)[^"')&]*)/g)].map((m) => m[1]),
  ]
  for (const link of found) {
    count++
    if (link === GONE) continue
    if (!link.startsWith(`${base}/`)) { outside.set(link, file); continue }
    const target = path.join(dir, decodeURIComponent(link.slice(base.length).split(/[?#]/)[0].replaceAll('&amp;', '&')))
    if (!existsSync(target) || (statSync(target).isDirectory() && !existsSync(path.join(target, 'index.html')))) missing.set(link, file)
  }
  if (/localhost|127\.0\.0\.1/.test(html)) outside.set('localhost', file)
}
check('Không đường dẫn nào trỏ ra ngoài thư mục web', outside.size === 0, JSON.stringify([...outside].slice(0, 5)))
check('Đường dẫn nào cũng có trang hoặc tệp thật', missing.size === 0, `${count} đường dẫn, thiếu ${missing.size} ${JSON.stringify([...missing].slice(0, 8))}`)
check('Trang nào cũng chặn Google', open === 0, `${open} trang chưa chặn`)

const browser = await chromium.launch({ channel: 'chrome' })
await Promise.all(['/', '/en/', '/our-work', '/studio', '/news', '/contact-us', '/contact-short-form'].map(async (route) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`))
  const res = await page.goto(url + route, { waitUntil: 'load' })
  for (let y = 0; y < 12; y++) { await page.mouse.wheel(0, 800); await page.waitForTimeout(150) }
  await page.waitForTimeout(800)
  const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth && i.src).map((i) => i.src))
  const inside = page.url().startsWith(`${url}/`)
  check(`Mở ${route}`, res.ok() && inside && !errors.length && !broken.length, `${errors.slice(0, 3)} ${broken.slice(0, 3)}`)
  await page.close()
}))

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(`${url}/`)
const link = page.locator('[data-nav] a').nth(1)
await link.click()
await page.waitForLoadState()
check('Bấm menu vẫn ở trong web', page.url().startsWith(`${url}/`) && !(await page.title()).includes('404'), page.url())
await browser.close()
console.log(failed ? `${failed} lỗi` : 'Tất cả đạt')
process.exit(failed ? 1 : 0)
