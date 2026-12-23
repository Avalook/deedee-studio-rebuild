// Phone interaction timings (Slow 4G + 4x CPU): menu open, project filter, page navigation.
// usage: node bench/interact.mjs <out.json>
import fs from 'node:fs'
import { chromium } from 'playwright'

const outPath = process.argv[2]
const RUNS = 5
const TARGETS = {
  'prod-live': 'https://deedeestudio.net',
  'prod-copy-local': 'http://127.0.0.1:4402',
  'poc-local': 'http://127.0.0.1:4400',
}
const NET = { offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 }

const visible = { opacityProperty: true, visibilityProperty: true }

/** ms from the click until `signature` changes and a frame is painted; null when nothing changes in 10s. */
async function respond(page, locator, signature) {
  await page.evaluate(([src, opts]) => {
    const read = new Function('opts', src)
    const before = read(opts)
    window.__r = new Promise((done) => {
      addEventListener('click', () => {
        const t0 = performance.now()
        const tick = () => {
          if (read(opts) !== before) requestAnimationFrame(() => done(performance.now() - t0))
          else if (performance.now() - t0 > 10000) done(null)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }, { capture: true, once: true })
    })
  }, [signature, visible])
  await locator.click({ timeout: 15000 })
  return page.evaluate(() => window.__r)
}

const LINKS = 'return [...document.querySelectorAll("a")].filter((a) => a.checkVisibility(opts)).length'
const IMAGES = 'return [...document.querySelectorAll("img")].filter((i) => i.checkVisibility(opts)).map((i) => i.getAttribute("src")).join()'

const open = async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.waitForLoadState('load', { timeout: 60000 }).catch(() => {})
  await page.waitForTimeout(2000)
}
const menuButton = (page) => page.getByRole('button', { name: /^(Mở menu|Menu)$/ }).filter({ visible: true }).first()

const FLOWS = {
  async menu(page, base) {
    await open(page, base + '/our-work')
    return respond(page, menuButton(page), LINKS)
  },
  async filter(page, base) {
    await open(page, base + '/our-work')
    return respond(page, page.getByRole('tab', { name: 'Long-form' }).first(), IMAGES)
  },
  // click in the open menu until the next page has painted its first content
  async navigate(page, base) {
    await open(page, base + '/all-project/chivalware')
    await menuButton(page).click()
    // The footer has a link with the same name, so take the one that is actually on top (the menu's).
    const links = page.getByRole('link', { name: 'Dự án', exact: true })
    await links.filter({ visible: true }).first().waitFor({ timeout: 15000 })
    await page.waitForTimeout(800)
    const onTop = await links.evaluateAll((all) => all.findIndex((a) => {
      const r = a.getBoundingClientRect()
      return a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }))
    const link = links.nth(onTop)
    const from = page.url()
    const t0 = Date.now()
    await link.click()
    await page.waitForURL((u) => u.href !== from && u.pathname.startsWith('/our-work'), { timeout: 120000, waitUntil: 'commit' })
    const painted = await page.waitForFunction(() => {
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]
      return fcp ? performance.timeOrigin + fcp.startTime : null
    }, null, { timeout: 120000, polling: 50 })
    return (await painted.jsonValue()) - t0
  },
}

const browser = await chromium.launch({ channel: 'chrome' })
const out = { at: new Date().toISOString(), browser: browser.version(), runs: RUNS, results: [] }
for (const [target, base] of Object.entries(TARGETS)) {
  for (const [flow, run] of Object.entries(FLOWS)) {
    if (process.argv[3] && process.argv[3] !== flow) continue
    const samples = []
    const errors = []
    for (let i = 0; i < RUNS; i++) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', NET)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      try {
        const ms = await run(page, base)
        if (typeof ms === 'number') samples.push(Math.round(ms))
        else errors.push('no visible change')
      } catch (e) {
        errors.push(e.message.split('\n')[0])
      }
      await context.close()
    }
    samples.sort((a, b) => a - b)
    const row = { target, flow, n: samples.length, median: samples[samples.length >> 1] ?? null, samples, errors }
    out.results.push(row)
    console.log(target, flow, 'median', row.median, 'n', row.n, errors[0] ?? '')
    fs.writeFileSync(outPath, JSON.stringify(out, null, 1))
  }
}
await browser.close()
