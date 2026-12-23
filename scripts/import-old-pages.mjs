// Pages of the old site that the new one lacked -> editable GrapesJS pages in the CMS (text and pictures in
// reading order, not the old layout). A page whose address already exists is left alone, so it can be rerun.
//   CMS_URL=http://localhost:8082 DD_VAR=<folder with ACCOUNTS.local.txt> node scripts/import-old-pages.mjs <old-static-site-dir>
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { call, login } from './lib/cms.mjs'

const old = path.resolve(process.argv[2])
const SLUGS = ['studio', 'carrers', 'privacy-policy', 'service', 'freefire', 'freefirehack', 'home-again', 'webinar', 'webinar-popular-types-animation']
// Pages whose pictures were drawn for a dark background.
const DARK = new Set(['home-again'])
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' }

const browser = await chromium.launch({ channel: 'chrome' })
// The saved pages carry live trackers: no scripts and nothing from the network.
const context = await browser.newContext({ javaScriptEnabled: false })
await context.route(/^https?:/, (route) => route.abort())
const tab = await context.newPage()

async function read(file) {
  // A file that only forwards to another address has no content of its own.
  if (!existsSync(file) || /http-equiv="?refresh/i.test(readFileSync(file, 'utf8').slice(0, 3000))) return null
  await tab.goto(`file://${file}`, { waitUntil: 'domcontentloaded' })
  return tab.evaluate(() => {
    const root = document.querySelector('#PAGES_CONTAINER') || document.querySelector('main') || document.body
    const items = []
    const seen = new Set()
    for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,img,iframe')) {
      if (el.closest('header,footer,nav,noscript')) continue
      const tag = el.tagName.toLowerCase()
      if (tag === 'img') {
        const src = el.getAttribute('src') || ''
        const width = Number(el.getAttribute('width')) || 0
        if (src.startsWith('/assets/') && (!width || width >= 120) && !seen.has(src)) items.push({ tag, src, alt: el.getAttribute('alt') || '' })
        seen.add(src)
      } else if (tag === 'iframe') {
        const src = el.getAttribute('src') || ''
        if (/youtube|vimeo/.test(src)) items.push({ tag: 'video', src })
      } else {
        if (tag === 'p' && el.closest('li')) continue
        const text = el.textContent.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim()
        if (text && !seen.has(text)) items.push({ tag, text })
        seen.add(text)
      }
    }
    const title = document.title.split('|')[0].trim()
    return { title, items }
  })
}

const token = await login('admin')
const uploaded = new Map()
async function media(src, alt) {
  const file = path.join(old, decodeURIComponent(src.split('?')[0]))
  const type = MIME[path.extname(file).toLowerCase()]
  if (!type || !file.startsWith(`${old}${path.sep}`) || !existsSync(file)) return null
  if (uploaded.has(file)) return uploaded.get(file)
  const name = `old-${path.basename(file)}`
  const found = await call(`/api/media?depth=0&limit=1&where[filename][equals]=${encodeURIComponent(name.toLowerCase())}`, { token })
  let id = found.docs[0]?.id
  if (!id) {
    const form = new FormData()
    form.append('file', new Blob([readFileSync(file)], { type }), name)
    form.append('_payload', JSON.stringify({ alt: alt.slice(0, 200) }))
    id = (await call('/api/media', { method: 'POST', token, form })).doc.id
  }
  uploaded.set(file, id)
  return id
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
async function toHtml(items) {
  const out = []
  let list = false
  let heading = 0
  for (const item of items) {
    if (list && item.tag !== 'li') out.push('</ul>'), (list = false)
    if (item.tag === 'img') {
      const id = await media(item.src, item.alt)
      if (id) out.push(`<img data-media="${id}" alt="${esc(item.alt)}">`)
    } else if (item.tag === 'video') out.push(`<p><a href="${esc(item.src)}" target="_blank">Xem video</a></p>`)
    else if (item.tag === 'li') {
      if (!list) out.push('<ul>'), (list = true)
      out.push(`<li>${esc(item.text)}</li>`)
    } else if (item.tag === 'p') out.push(`<p>${esc(item.text)}</p>`)
    else out.push(heading++ ? `<h2>${esc(item.text)}</h2>` : `<h1>${esc(item.text)}</h1>`)
  }
  if (list) out.push('</ul>')
  return `<section class="old-page">${out.join('')}</section>`
}
const css = [
  '.old-page{padding:48px max(20px, calc((100% - 820px) / 2));line-height:1.7}',
  '.old-page h1{font-size:clamp(28px,5vw,44px);line-height:1.2;margin:0 0 24px}',
  '.old-page h2{font-size:clamp(20px,3vw,28px);line-height:1.3;margin:32px 0 12px}',
  '.old-page p{margin:0 0 14px}.old-page ul{margin:0 0 14px;padding-left:22px}',
  '.old-page img{display:block;max-width:100%;height:auto;margin:24px auto;border-radius:12px}',
].join('')

let made = 0
for (const slug of SLUGS) {
  const en = await read(path.join(old, 'en', slug, 'index.html'))
  const vi = (await read(path.join(old, slug, 'index.html'))) ?? en
  if (!vi) {
    console.log('không có tệp:', slug)
    continue
  }
  const found = await call(`/api/pages?draft=true&depth=0&limit=1&where[slug][equals]=${slug}`, { token })
  if (found.docs.length) {
    console.log('đã có, bỏ qua:', slug)
    continue
  }
  const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title: vi.title || slug, slug, engine: 'grapes' } })
  // Half a page would be skipped on the next run, so a failure removes it.
  try {
  if (en?.title) await call(`/api/pages/${id}?locale=en&draft=true`, { method: 'PATCH', token, json: { title: en.title } })
  for (const [locale, page] of [['vi', vi], ['en', en]]) {
    if (!page) continue
    const { updatedAt } = await call(`/api/pages/${id}?draft=true&depth=0`, { token })
    await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale, project: {}, html: await toHtml(page.items), css: css + (DARK.has(slug) ? '.old-page{background:#141414;color:#fff}' : ''), baseUpdatedAt: updatedAt, approve: true } })
  }
  } catch (error) {
    await call(`/api/pages/${id}`, { method: 'DELETE', token })
    throw error
  }
  made++
  console.log('đã tạo:', slug, `(${vi.items.length} khối chữ/ảnh)`)
}
await browser.close()
console.log(`${made} trang mới. Bấm "Đăng website" để đưa lên.`)
