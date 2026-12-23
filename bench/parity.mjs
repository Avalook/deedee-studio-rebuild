// How far is the new site from the live one? Full-page pictures side by side, plus every animation that runs while scrolling.
// usage: SITE_PASS=… node bench/parity.mjs <outDir> [page,page…] [width,width…]
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [outDir, only, widthList] = process.argv.slice(2)
const targets = { old: process.env.OLD_URL ?? 'https://deedeestudio.net', new: process.env.NEW_URL ?? 'http://localhost:8081' }
const pages = {
  home: '/', work: '/our-work', project: '/all-project/chivalware', news: '/news', post: '/post/chia-khoa-cho-mot-quy-trinh-hop-tac-quoc-te',
  testimonials: '/testimonials', short: '/contact-short-form', long: '/contact-long-form', contact: '/contact-us', careers: '/carrers', studio: '/studio', privacy: '/privacy-policy', service: '/service',
  webinar: '/webinar', again: '/home-again', freefire: '/freefire',
}
const names = only ? only.split(',') : Object.keys(pages)
const widths = (widthList ?? '390,1440').split(',').map(Number)
fs.mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const report = []
for (const width of widths) for (const name of names) for (const [target, base] of Object.entries(targets)) {
  if (process.env.TARGET && process.env.TARGET !== target) continue
  const context = await browser.newContext({
    viewport: { width, height: width < 768 ? 844 : 900 },
    ...(target === 'new' && process.env.SITE_PASS ? { httpCredentials: { username: 'deedee', password: process.env.SITE_PASS, origin: new URL(base).origin } } : {}),
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)))
  // Animations are noted as they start: most are over by the time a picture is taken.
  await page.addInitScript(() => {
    const seen = (window.__motion = new Map())
    const label = (el) => el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className?.baseVal ?? el.className ?? '').trim().split(/\s+/).slice(0, 2).join('.')} "${(el.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)}"` : '?'
    const look = () => {
      for (const a of document.getAnimations()) {
        const el = a.effect?.target
        const t = a.effect?.getTiming?.() ?? {}
        const kind = a.animationName ?? (a.transitionProperty ? `transition:${a.transitionProperty}` : 'script')
        const key = `${kind}|${label(el)}`
        if (seen.has(key)) continue
        const frames = (a.effect?.getKeyframes?.() ?? []).map(({ computedOffset, offset, composite, easing, ...f }) => ({ ...f, at: computedOffset }))
        seen.set(key, { kind, el: label(el), y: Math.round((el?.getBoundingClientRect().top ?? 0) + scrollY), duration: t.duration, delay: t.delay, iterations: t.iterations === Infinity ? 'infinite' : t.iterations, easing: t.easing, frames: JSON.stringify(frames).slice(0, 400) })
      }
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  const row = { target, page: name, width }
  try {
    const response = await page.goto(base + pages[name], { waitUntil: 'load', timeout: 90000 })
    row.status = response.status()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: path.join(outDir, `${name}-${width}-${target}-top.jpg`), type: 'jpeg', quality: 70 })
    for (let y = 0; y < await page.evaluate(() => document.documentElement.scrollHeight) && y < 14000; y += 450) {
      await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y)
      await page.waitForTimeout(260)
    }
    await page.waitForTimeout(700)
    Object.assign(row, await page.evaluate(() => ({ height: document.documentElement.scrollHeight, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), broken: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.currentSrc).length })))
    row.motion = await page.evaluate(() => [...window.__motion.values()])
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(outDir, `${name}-${width}-${target}.jpg`), fullPage: true, type: 'jpeg', quality: 60, timeout: 60000 })
  } catch (e) { row.error = e.message.split('\n')[0] }
  row.errors = errors.slice(0, 5)
  report.push(row)
  await context.close()
  console.log(width, name, target, row.error ?? `${row.status} h=${row.height} overflow=${row.overflow} broken=${row.broken} motion=${row.motion.length} js=${errors.length}`)
}
await browser.close()
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1))
