// Same words on the live and the new page: where they sit and how they are set. Prints only what differs.
// usage: SITE_PASS=… node bench/parity-text.mjs /our-work [width] [--all] [--old|--new]   (--old / --new: just list that page)
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const [route = '/', width = '1440'] = args.filter((a) => !a.startsWith('--'))
const bases = { old: process.env.OLD_URL ?? 'https://deedeestudio.net', new: process.env.NEW_URL ?? 'http://localhost:8081' }
const browser = await chromium.launch({ channel: 'chrome' })

async function read(target) {
  const context = await browser.newContext({
    viewport: { width: Number(width), height: Number(width) < 768 ? 844 : 900 },
    ...(target === 'new' && process.env.SITE_PASS ? { httpCredentials: { username: 'deedee', password: process.env.SITE_PASS, origin: new URL(bases.new).origin } } : {}),
  })
  const page = await context.newPage()
  await page.goto(bases[target] + route, { waitUntil: 'load', timeout: 90000 })
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight && y < 9000; y += 700) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 120)) }
    scrollTo({ top: 0, behavior: 'instant' })
    await new Promise((r) => setTimeout(r, 600))
  })
  const list = await page.evaluate(() => {
    const out = []
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const shown = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && Number(s.opacity) > 0.01 && r.width > 1 && r.height > 1 }
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim()
      const el = walk.currentNode.parentElement
      if (!text || /^(script|style|noscript)$/i.test(el.tagName) || !shown(el)) continue
      const range = document.createRange()
      range.selectNodeContents(walk.currentNode)
      const r = range.getBoundingClientRect()
      if (r.width < 1) continue
      const s = getComputedStyle(el)
      out.push({ text: text.slice(0, 60), x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height), size: Number(parseFloat(s.fontSize).toFixed(1)), weight: s.fontWeight, family: s.fontFamily.split(',')[0].replace(/["']/g, ''), color: s.color, lh: s.lineHeight, caps: s.textTransform })
    }
    for (const el of document.querySelectorAll('img')) {
      const r = el.getBoundingClientRect()
      if (r.width > 20 && shown(el)) out.push({ img: (el.currentSrc || el.src).split('/').pop().slice(0, 40), x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) })
    }
    return { list: out, height: document.documentElement.scrollHeight }
  })
  await context.close()
  return list
}

const line = (t) => t.img ? `ảnh ${t.img} ${t.x},${t.y} ${t.w}x${t.h}` : `"${t.text}" ${t.x},${t.y} ${t.w}x${t.h} ${t.size}/${t.weight}/${t.lh} ${t.family} ${t.color} ${t.caps === 'none' ? '' : t.caps}`
if (flags.has('--old') || flags.has('--new')) {
  const { list, height } = await read(flags.has('--old') ? 'old' : 'new')
  console.log(`cao ${height}`)
  list.sort((a, b) => a.y - b.y).forEach((t) => console.log(line(t)))
} else {
  const [a, b] = await Promise.all([read('old'), read('new')])
  console.log(`cao: cũ ${a.height}, mới ${b.height}`)
  const key = (t) => t.text?.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const rest = b.list.filter((t) => t.text)
  for (const t of a.list.filter((x) => x.text).sort((p, q) => p.y - q.y)) {
    const at = rest.findIndex((x) => key(x) === key(t))
    if (at < 0) { console.log(`- chỉ cũ: ${line(t)}`); continue }
    const [n] = rest.splice(at, 1)
    const diff = []
    for (const k of ['x', 'y', 'w', 'h']) if (Math.abs(t[k] - n[k]) > 3) diff.push(`${k} ${t[k]}→${n[k]}`)
    if (Math.abs(t.size - n.size) > 0.4) diff.push(`cỡ ${t.size}→${n.size}`)
    for (const k of ['weight', 'color']) if (t[k] !== n[k]) diff.push(`${k} ${t[k]}→${n[k]}`)
    if (diff.length || flags.has('--all')) console.log(`"${t.text.slice(0, 40)}" ${t.family} ${diff.join(' | ')}`)
  }
  rest.forEach((t) => console.log(`+ chỉ mới: ${line(t)}`))
}
await browser.close()
