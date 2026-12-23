// Lab measurement, identical conditions for every target.
// usage: node bench/perf.mjs <config.json> <out.json>
// config: { "runs": 5, "targets": { "poc": "http://127.0.0.1:4400" }, "pages": { "home": "/" } }
import fs from 'node:fs'
import { chromium } from 'playwright'

const [configPath, outPath] = process.argv.slice(2)
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
const RUNS = config.runs ?? 5
const SETTLE_MS = config.settleMs ?? 12000

const PROFILES = {
  // DevTools "Slow 4G" preset and 4x CPU, the conditions used for the M0 baseline.
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    net: { offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 },
    cpu: 4,
  },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, net: null, cpu: 1 },
}

const OBSERVE = () => {
  const m = { lcp: 0, lcpEl: '', cls: 0, fcp: 0, long: [], videoFrame: null, videoPoster: null }
  window.__m = m
  const on = (type, fn) => new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true })
  on('largest-contentful-paint', (e) => {
    m.lcp = e.startTime
    const el = e.element
    m.lcpEl = el ? `${el.tagName.toLowerCase()} ${(e.url || el.textContent || '').slice(-80)}` : e.url
  })
  on('layout-shift', (e) => { if (!e.hadRecentInput) m.cls += e.value })
  on('paint', (e) => { if (e.name === 'first-contentful-paint') m.fcp = e.startTime })
  on('longtask', (e) => m.long.push({ start: e.startTime, dur: e.duration }))
  const hook = (v) => {
    if (v.__m) return
    v.__m = true
    if (v.poster) {
      const img = new Image()
      img.onload = () => { m.videoPoster ??= performance.now() }
      img.src = v.poster
    }
    v.requestVideoFrameCallback?.(() => { m.videoFrame ??= performance.now() })
  }
  new MutationObserver(() => document.querySelectorAll('video').forEach(hook)).observe(document, { subtree: true, childList: true })
}

const TYPES = { Document: 'html', Stylesheet: 'css', Script: 'js', Image: 'image', Media: 'video', Font: 'font' }

async function load(page, cdp, url) {
  const reqs = new Map()
  const onResp = (e) => reqs.set(e.requestId, { type: TYPES[e.type] ?? 'other', bytes: 0 })
  const onData = (e) => { const r = reqs.get(e.requestId); if (r) r.bytes += e.encodedDataLength }
  const onDone = (e) => { const r = reqs.get(e.requestId); if (r) r.bytes = Math.max(r.bytes, e.encodedDataLength) }
  cdp.on('Network.responseReceived', onResp)
  cdp.on('Network.dataReceived', onData)
  cdp.on('Network.loadingFinished', onDone)
  await page.goto(url, { waitUntil: 'commit', timeout: 120000 })
  await page.waitForLoadState('load', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(SETTLE_MS)
  const r = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0]
    const m = window.__m
    const long = m.long.filter((t) => t.start >= m.fcp)
    return {
      ttfb: nav.responseStart,
      fcp: m.fcp,
      lcp: m.lcp,
      lcpEl: m.lcpEl,
      cls: m.cls,
      tbt: long.reduce((s, t) => s + Math.max(0, t.dur - 50), 0),
      longTasks: m.long.length,
      load: nav.loadEventEnd || null,
      dom: document.getElementsByTagName('*').length,
      videoPoster: m.videoPoster,
      videoFrame: m.videoFrame,
    }
  })
  cdp.off('Network.responseReceived', onResp)
  cdp.off('Network.dataReceived', onData)
  cdp.off('Network.loadingFinished', onDone)
  const all = [...reqs.values()]
  r.requests = all.length
  for (const t of ['html', 'css', 'js', 'image', 'video', 'font', 'other']) {
    r[`${t}KB`] = +(all.filter((x) => x.type === t).reduce((s, x) => s + x.bytes, 0) / 1024).toFixed(1)
  }
  return r
}

const stat = (values) => {
  const v = values.filter((x) => typeof x === 'number').sort((a, b) => a - b)
  if (!v.length) return null
  const mid = v.length >> 1
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
  return { median: +median.toFixed(3), min: +v[0].toFixed(3), max: +v.at(-1).toFixed(3), n: v.length }
}

// Real Chrome: the bundled Chromium cannot decode H.264 video.
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
const out = { at: new Date().toISOString(), browser: browser.version(), runs: RUNS, settleMs: SETTLE_MS, results: [] }

for (const [profileName, profile] of Object.entries(PROFILES)) {
  for (const [target, base] of Object.entries(config.targets)) {
    for (const [name, path] of Object.entries(config.pages)) {
      const url = base + (typeof path === 'string' ? path : path[target])
      if (url.endsWith('undefined')) continue
      const samples = { cold: [], warm: [] }
      for (let i = 0; i < RUNS; i++) {
        const { net, cpu, ...ctxOptions } = profile
        const context = await browser.newContext(ctxOptions)
        await context.addInitScript(OBSERVE)
        const page = await context.newPage()
        const cdp = await context.newCDPSession(page)
        await cdp.send('Network.enable')
        if (net) await cdp.send('Network.emulateNetworkConditions', net)
        if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
        try {
          samples.cold.push(await load(page, cdp, url))
          await page.goto('about:blank')
          samples.warm.push(await load(page, cdp, url))
        } catch (e) {
          console.error(profileName, target, name, 'run', i, e.message.split('\n')[0])
        }
        await context.close()
      }
      for (const cache of ['cold', 'warm']) {
        const list = samples[cache]
        const row = { profile: profileName, target, page: name, url, cache, lcpEl: list[0]?.lcpEl, metrics: {} }
        for (const key of Object.keys(list[0] ?? {})) if (key !== 'lcpEl') row.metrics[key] = stat(list.map((s) => s[key]))
        out.results.push(row)
      }
      const c = out.results.at(-2).metrics
      console.log(profileName, target, name, 'FCP', c.fcp?.median, 'LCP', c.lcp?.median, 'videoFrame', c.videoFrame?.median, 'req', c.requests?.median)
      fs.writeFileSync(outPath, JSON.stringify(out, null, 1))
    }
  }
}
await browser.close()
