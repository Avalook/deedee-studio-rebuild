// Controlled 2x2 experiment: {old markup, new build} x {original media, optimised media}.
// One server implementation for all four cases; within a site the URLs and markup are identical,
// only the bytes behind media URLs change.
//
//   node bench/perf4.mjs discover   # which files each page asks for -> $WORK/requests.json
//   node bench/perf4.mjs prepare    # media mapping (+ optimised copies where M1 has none) -> $WORK/map.json
//   node bench/perf4.mjs variants   # copies of the new build with a video fix applied -> $WORK/variants.json
//   node bench/perf4.mjs run        # measure -> docs/evidence/perf-m11/<OUT>.json
// env: CASES=old-orig,new-opt  PAGES=home,our-work  ROUNDS=5  OUT=matrix  H2=1
//      EXTRA_CASES=$WORK/variants.json  NEW_DIR=<built site>  WORK=<dir>
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import http2 from 'node:http2'
import { createHash, X509Certificate } from 'node:crypto'
import path from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { chromium } from 'playwright'
import { resolveFile } from '../services/static/resolve.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WORK = process.env.WORK || '/private/tmp/claude-501/s/643267010324/scratchpad/perf4'
const OLD_DIR = process.env.OLD_DIR || '/Users/quangdang/Documents/DeeDee-Rebuild-Audit/work/prod'
const NEW_DIR = process.env.NEW_DIR || path.join(WORK, 'new-site')
const EVIDENCE = path.join(REPO, 'docs/evidence/perf-m11')
const SETTLE_MS = Number(process.env.SETTLE_MS || 10000)
const ROUNDS = Number(process.env.ROUNDS || 5)

const PAGES = {
  home: '/',
  'our-work': '/our-work',
  chivalware: '/all-project/chivalware',
  post: '/post/chia-khoa-cho-mot-quy-trinh-hop-tac-quoc-te',
}
const CASES = {
  'old-orig': { site: 'old', media: 'orig', port: 4801 },
  'old-opt': { site: 'old', media: 'opt', port: 4802 },
  'new-orig': { site: 'new', media: 'orig', port: 4803 },
  'new-opt': { site: 'new', media: 'opt', port: 4804 },
}

// ---------- server ----------
// Same behaviour as services/static/server.mjs (the server M1 measured with): async file lookup, streamed
// brotli, same validators and cache headers. Response timing matters here: with six HTTP/1.1 connections a
// synchronous lookup reorders the answers and moved the old page's first video frame from 4.5 s to 11.4 s.
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.woff': 'font/woff', '.woff2': 'font/woff2',
}

// H2=1: the same server over TLS + HTTP/2 (self-signed certificate made in WORK), as a real host would serve it.
function tls() {
  const key = path.join(WORK, 'h2.key'), cert = path.join(WORK, 'h2.crt')
  fs.mkdirSync(WORK, { recursive: true })
  if (!fs.existsSync(cert)) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=127.0.0.1', '-keyout', key, '-out', cert], { stdio: 'pipe' })
  const spki = new X509Certificate(fs.readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' })
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), pin: createHash('sha256').update(spki).digest('base64') }
}
const TLS = process.env.H2 ? tls() : null
const SCHEME = TLS ? 'https' : 'http'

/** root: site directory; swap: url path -> replacement file. */
function serve(port, root, swap, seen) {
  async function handle(req, res) {
    const urlPath = req.url.split('?')[0]
    let found = await resolveFile(root, urlPath)
    if (swap[urlPath]) found = { file: swap[urlPath], stat: await fs.promises.stat(swap[urlPath]) }
    seen?.add(urlPath + (found ? '' : ' (404)'))
    if (!found) return res.writeHead(404).end()
    const { file, stat } = found
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
    const compressible = /^(text\/|application\/(json|xml)|image\/svg)/.test(type) && stat.size > 800
    const br = compressible && !req.headers.range && /\bbr\b/.test(req.headers['accept-encoding'] ?? '')
    const headers = {
      'Content-Type': type, 'Accept-Ranges': 'bytes', ETag: `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}${br ? 'br' : ''}"`,
      'Last-Modified': stat.mtime.toUTCString(), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': urlPath.startsWith('/_assets/') ? 'public, max-age=31536000, immutable' : type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600',
    }
    if (compressible) headers.Vary = 'Accept-Encoding'
    let start = 0, end = stat.size - 1, status = 200
    const range = !br && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    if (range && (range[1] || range[2])) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), end) }
      else start = Math.max(0, stat.size - Number(range[2]))
      if (start > end) return res.writeHead(416).end()
      status = 206
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`
    }
    if (br) headers['Content-Encoding'] = 'br'
    else headers['Content-Length'] = Math.max(0, end - start + 1)
    res.writeHead(status, headers)
    if (req.method === 'HEAD' || stat.size === 0) return res.end()
    const source = fs.createReadStream(file, { start, end })
    if (br) pipeline(source, zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }), res, () => {})
    else pipeline(source, res, () => {})
  }
  // A request the browser cancelled (media does this) ends in the catch; nothing to report.
  const listener = (req, res) => { handle(req, res).catch(() => res.destroy()) }
  const server = TLS ? http2.createSecureServer(TLS, listener) : http.createServer(listener)
  return new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', () => ok(server)))
}
const stop = (s) => { s.closeAllConnections?.(); s.close() }

// ---------- browser ----------
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
const NET = { offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 }
// Nothing may leave this machine (the old pages carry analytics), in every case alike.
const launch = () => chromium.launch({ channel: 'chrome', args: [...(TLS ? [`--ignore-certificate-errors-spki-list=${TLS.pin}`] : []), '--autoplay-policy=no-user-gesture-required','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })

const OBSERVE = () => {
  const m = { lcp: 0, lcpEl: '', cls: 0, fcp: 0, long: [], videoFrame: null, shifts: [], events: {} }
  window.__m = m
  const on = (type, fn) => new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true })
  on('largest-contentful-paint', (e) => {
    m.lcp = e.startTime
    const el = e.element
    m.lcpEl = el ? `${el.tagName.toLowerCase()} ${(e.url || el.textContent || '').slice(-80)}` : e.url
  })
  on('layout-shift', (e) => {
    if (e.hadRecentInput) return
    m.cls += e.value
    m.shifts.push({ t: Math.round(e.startTime), v: +e.value.toFixed(4), nodes: (e.sources ?? []).map((s) => s.node?.nodeType === 1 ? `${s.node.tagName.toLowerCase()}.${s.node.className}`.slice(0, 60) : s.node?.parentElement?.className ?? '?') })
  })
  on('paint', (e) => { if (e.name === 'first-contentful-paint') m.fcp = e.startTime })
  on('longtask', (e) => m.long.push({ start: e.startTime, dur: e.duration }))
  document.addEventListener('DOMContentLoaded', () => { m.events.dcl = performance.now() })
  addEventListener('load', () => { m.events.load = performance.now() })
  const hook = (v) => {
    if (v.__m) return
    v.__m = true
    const first = !m.events.hooked
    m.events.hooked = true
    if (first) {
      for (const type of ['loadstart', 'loadedmetadata', 'loadeddata', 'playing']) v.addEventListener(type, () => { m.events[type] ??= performance.now() })
      new MutationObserver(() => { if (v.getAttribute('src')) m.events.srcSet ??= performance.now() }).observe(v, { attributes: true, attributeFilter: ['src'] })
      if (v.getAttribute('src')) m.events.srcSet = performance.now()
    }
    v.requestVideoFrameCallback?.(() => { m.videoFrame ??= performance.now() })
  }
  new MutationObserver(() => document.querySelectorAll('video').forEach(hook)).observe(document, { subtree: true, childList: true })
}

const KIND = { Document: 'html', Stylesheet: 'css', Script: 'js', Image: 'image', Media: 'video', Font: 'font' }

/** One cold mobile load. */
async function load(browser, url, { waterfall } = {}) {
  const context = await browser.newContext(MOBILE)
  try {
    await context.addInitScript(OBSERVE)
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', NET)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const reqs = new Map()
    let t0
    cdp.on('Network.requestWillBeSent', (e) => {
      t0 ??= e.timestamp
      reqs.set(e.requestId, { url: e.request.url.replace(/^https?:\/\/127\.0\.0\.1:\d+/, '').slice(0, 90), type: KIND[e.type] ?? 'other', prio: e.request.initialPriority, range: e.request.headers.Range, start: Math.round((e.timestamp - t0) * 1000), bytes: 0 })
    })
    cdp.on('Network.dataReceived', (e) => { const r = reqs.get(e.requestId); if (r) { r.bytes += e.encodedDataLength; r.first ??= Math.round((e.timestamp - t0) * 1000); r.last = Math.round((e.timestamp - t0) * 1000) } })
    cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) { r.bytes = Math.max(r.bytes, e.encodedDataLength); r.end = Math.round((e.timestamp - t0) * 1000) } })
    await page.goto(url, { waitUntil: 'commit', timeout: 120000 })
    await page.waitForLoadState('load', { timeout: 90000 }).catch(() => {})
    await page.waitForTimeout(SETTLE_MS)
    const r = await page.evaluate(() => {
      const m = window.__m
      return {
        fcp: m.fcp, lcp: m.lcp, lcpEl: m.lcpEl, cls: m.cls,
        tbt: m.long.filter((t) => t.start >= m.fcp).reduce((s, t) => s + Math.max(0, t.dur - 50), 0),
        load: m.events.load ?? null, videoFrame: m.videoFrame, events: m.events, shifts: m.shifts,
        hasVideo: !!document.querySelector('video'),
      }
    })
    const all = [...reqs.values()].filter((x) => !x.url.startsWith('data:'))
    const local = all.filter((x) => x.url.startsWith('/'))
    r.requests = local.length
    r.blocked = all.length - local.length
    for (const t of ['html', 'css', 'js', 'image', 'video', 'font']) r[`${t}KB`] = +(local.filter((x) => x.type === t).reduce((s, x) => s + x.bytes, 0) / 1024).toFixed(1)
    r.totalKB = +(local.reduce((s, x) => s + x.bytes, 0) / 1024).toFixed(1)
    if (waterfall) r.waterfall = local
    return r
  } finally {
    await context.close()
  }
}

// ---------- discovery and media mapping ----------
const isFile = (p) => { try { return fs.statSync(p).isFile() } catch { return false } }
function locate(root, urlPath) {
  const p = decodeURIComponent(urlPath)
  for (const form of new Set([p, p.normalize('NFC'), p.normalize('NFD')])) {
    const base = path.join(root, form)
    for (const c of [base, path.join(base, 'index.html'), `${base}.html`]) if (isFile(c)) return c
  }
  return null
}
const roots = { old: OLD_DIR, new: NEW_DIR }
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const MEDIA = /\.(jpe?g|png|webp|avif|gif|mp4)$/i

async function discover() {
  const browser = await launch()
  const out = {}
  try {
    for (const [site, root] of Object.entries(roots)) {
      const seen = new Set()
      const server = await serve(site === 'old' ? 4801 : 4803, root, {}, seen)
      for (const p of Object.values(PAGES)) await load(browser, `http://127.0.0.1:${site === 'old' ? 4801 : 4803}${p}`)
      stop(server)
      out[site] = [...seen].sort()
      console.log(site, seen.size, 'paths,', out[site].filter((x) => x.endsWith('(404)')).length, 'missing')
    }
  } finally {
    await browser.close()
  }
  fs.writeFileSync(path.join(WORK, 'requests.json'), JSON.stringify(out, null, 1))
}

const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,codec_type,bit_rate:format=duration,bit_rate', '-of', 'json', f]).toString())

function prepare() {
  const requests = readJson(path.join(WORK, 'requests.json'))
  const oldAssets = fs.readdirSync(path.join(OLD_DIR, 'assets'))
  const newMedia = fs.readdirSync(path.join(NEW_DIR, 'media'))
  const optDir = path.join(WORK, 'opt'), origDir = path.join(WORK, 'orig')
  fs.mkdirSync(optDir, { recursive: true })
  fs.mkdirSync(origDir, { recursive: true })
  const HERO = path.join(OLD_DIR, 'assets/87183e0ecfb2a5b1be0c9966.mp4')
  const heroOpt = path.join(NEW_DIR, 'media/videos-hero.mp4')
  const size = (f) => fs.statSync(f).size
  const map = { old: {}, new: {} }
  const notes = { oldFromM1: [], oldEncodedHere: [], oldKeptOriginal: [], newFromOriginal: [], newNoOriginal: [] }

  // old markup: original bytes -> optimised bytes
  for (const url of requests.old.filter((u) => MEDIA.test(u))) {
    const file = locate(OLD_DIR, url)
    const name = path.basename(url)
    const stem = name.replace(/\.[^.]+$/, '')
    let opt
    if (file === HERO) opt = heroOpt
    else if (/^[0-9a-f]{24}$/.test(stem)) {
      const hit = newMedia.find((n) => n.replace(/\.[^.]+$/, '') === stem.slice(0, 22))
      if (hit) opt = path.join(NEW_DIR, 'media', hit)
    }
    if (opt) notes.oldFromM1.push([url, size(file), size(opt)])
    else if (!/\.gif$/i.test(name)) {
      // Same idea as M1: WebP, at most 1600 px wide, 720p H.264 for video.
      const video = /\.mp4$/i.test(name)
      const out = path.join(optDir, `${stem}${video ? '.mp4' : '.webp'}`)
      if (!isFile(out)) {
        try {
          if (video) execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-crf', '28', '-an', '-movflags', '+faststart', out])
          else execFileSync('cwebp', ['-quiet', '-q', '80', ...(probe(file).streams[0].width > 1600 ? ['-resize', '1600', '0'] : []), file, '-o', out], { stdio: 'pipe' })
        } catch { /* animated or unsupported input: stays original, listed below */ }
      }
      if (isFile(out) && size(out) < size(file)) { opt = out; notes.oldEncodedHere.push([url, size(file), size(out)]) }
    }
    if (opt) map.old[url] = opt
    else notes.oldKeptOriginal.push([url, size(file)])
  }

  // new build: optimised bytes -> original bytes
  // Renamed files are matched by picture: 16x16 RGBA thumbnail against what the old pages actually download.
  const thumb = (f) => {
    try {
      const { width, height } = probe(f).streams[0]
      return { f, ratio: width / height, px: execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-frames:v', '1', '-vf', 'scale=16:16,format=rgba', '-f', 'rawvideo', '-'], { stdio: 'pipe' }) }
    } catch { return null }
  }
  const pool = requests.old.filter((u) => /\.(jpe?g|png|webp)$/i.test(u)).map((u) => thumb(locate(OLD_DIR, u))).filter(Boolean)
  const byPicture = (f) => {
    const t = thumb(f)
    if (!t) return null
    const scored = pool
      .filter((c) => Math.abs(c.ratio / t.ratio - 1) < 0.04)
      .map((c) => ({ f: c.f, mse: t.px.reduce((s, v, i) => s + (v - c.px[i]) ** 2, 0) / t.px.length }))
      .filter((c) => c.mse < 60)
    if (!scored.length) return null
    const best = Math.min(...scored.map((c) => c.mse))
    // Several sizes of one picture score alike: take the heaviest of the closest ones.
    return scored.filter((c) => c.mse <= best + 10).sort((a, b) => size(b.f) - size(a.f))[0].f
  }
  notes.matchedByPicture = []
  for (const url of requests.new.filter((u) => u.startsWith('/media/') && MEDIA.test(u))) {
    const name = decodeURIComponent(path.basename(url))
    let orig
    if (name === 'videos-hero.mp4') orig = HERO
    else if (name.startsWith('videos-hero-poster')) {
      // The old page has no separate poster file: the unoptimised equivalent is a full-size frame of the original video.
      orig = path.join(origDir, 'hero-frame-1920.png')
      if (!isFile(orig)) execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', HERO, '-frames:v', '1', orig])
    } else {
      // M1 names carry the first 22 hex chars of the production asset (sometimes after "projects-"/"posts-").
      const stem = name.replace(/^(projects|posts|source)-/, '').slice(0, 22)
      const hit = /^[0-9a-f]{22}/.test(stem) && oldAssets.filter((a) => a.startsWith(stem) && MEDIA.test(a))[0]
      if (hit) orig = path.join(OLD_DIR, 'assets', hit)
      else {
        orig = byPicture(path.join(NEW_DIR, decodeURIComponent(url)))
        if (orig) notes.matchedByPicture.push([url, path.basename(orig)])
      }
    }
    if (orig) { map.new[url] = orig; notes.newFromOriginal.push([url, size(path.join(NEW_DIR, decodeURIComponent(url))), size(orig)]) }
    else notes.newNoOriginal.push(url)
  }
  fs.writeFileSync(path.join(WORK, 'map.json'), JSON.stringify(map, null, 1))
  const sum = (rows, i) => Math.round(rows.reduce((s, r) => s + r[i], 0) / 1024)
  const summary = {
    heroOriginal: probe(HERO), heroOptimised: probe(heroOpt),
    oldMarkup: { fromM1: notes.oldFromM1.length, encodedHere: notes.oldEncodedHere.length, keptOriginal: notes.oldKeptOriginal.length, originalKB: sum(notes.oldFromM1, 1) + sum(notes.oldEncodedHere, 1) + sum(notes.oldKeptOriginal, 1), optimisedKB: sum(notes.oldFromM1, 2) + sum(notes.oldEncodedHere, 2) + sum(notes.oldKeptOriginal, 1) },
    newBuild: { swapped: notes.newFromOriginal.length, matchedByPicture: notes.matchedByPicture, noOriginalKB: Math.round(notes.newNoOriginal.reduce((s, u) => s + size(path.join(NEW_DIR, decodeURIComponent(u))), 0) / 1024),noOriginal: notes.newNoOriginal, originalKB: sum(notes.newFromOriginal, 2), optimisedKB: sum(notes.newFromOriginal, 1) },
    missing: { old: requests.old.filter((x) => x.endsWith('(404)')), new: requests.new.filter((x) => x.endsWith('(404)')) },
  }
  fs.mkdirSync(EVIDENCE, { recursive: true })
  fs.writeFileSync(path.join(EVIDENCE, 'media-map-summary.json'), JSON.stringify(summary, null, 1))
  console.log(JSON.stringify(summary))
}

// ---------- video fix candidates, applied to copies of the built site only ----------
const VIDEO_TAG = /<video class="dd-bg"[^>]*data-src="[^"]+"[^>]*><\/video>/
const GATE = "!matchMedia('(prefers-reduced-motion: reduce)').matches&&navigator.connection?.saveData!==true"
const VARIANTS = {
  // client.ts: observe the video as soon as the module runs instead of after window load.
  'fix-observe-now': { js: (s) => s.replace('document.readyState===`complete`?l():addEventListener(`load`,l,{once:!0})', 'l()') },
  // BgVideo: a tiny script right after the tag sets src while the parser is still above the lazy images.
  'fix-inline-script': { html: (s) => s.replace(VIDEO_TAG, (tag) => `${tag}<script>if(${GATE}){const v=document.currentScript.previousElementSibling;v.src=v.dataset.src;v.preload='auto';v.muted=true;v.play().catch(()=>{})}</script>`) },
  // Astro build.inlineStylesheets: 'always' (first paint no longer waits for a second round trip).
  'fix-inline-css': { html: (s, dir) => s.replace(/<link rel="stylesheet" href="(\/_assets\/[^"]+\.css)">/g, (_, href) => `<style>${fs.readFileSync(path.join(dir, href), 'utf8')}</style>`) },
  // Fallback font with Graphit's width, so text does not re-wrap when the web font arrives. SIZE_ADJUST from `metrics`.
  'fix-font-fallback': {
    html: (s) => s.replaceAll('--f-body:Graphit, ', "--f-body:Graphit, 'Graphit Fallback', "),
    css: (s) => `${s.replace(/--f-body:Graphit,\s*/g, '--f-body:Graphit,"Graphit Fallback",')}@font-face{font-family:"Graphit Fallback";src:local("Arial");size-adjust:${process.env.SIZE_ADJUST || '100%'}}`,
  },
}

// CLS diagnosis: fetch the four fonts earlier, or forbid the swap altogether (diagnostic, not a recommendation).
VARIANTS['fix-font-preload'] = { html: (s) => s.replace('<link rel="stylesheet"', `${['nKdK8EU4', 'uuBr7pFF', 'DITQvF5a', 'BtjrxMpF'].map((f) => `<link rel="preload" as="font" type="font/woff2" href="/_assets/${f}.woff2" crossorigin>`).join('')}<link rel="stylesheet"`) }
VARIANTS['diag-font-optional'] = { css: (s) => s.replaceAll('font-display:swap', 'font-display:optional') }
VARIANTS['fix-css-and-video'] = { html: (s, dir) => VARIANTS['fix-inline-script'].html(VARIANTS['fix-inline-css'].html(s, dir)) }

/** Width of the same Vietnamese paragraph in Graphit and in Arial -> size-adjust for the fallback. */
async function metrics() {
  const server = await serve(4811, NEW_DIR, {})
  const browser = await launch()
  try {
    const page = await browser.newPage()
    await page.goto(`${SCHEME}://127.0.0.1:4811${PAGES.chivalware}`)
    const r = await page.evaluate(async () => {
      await document.fonts.load('400 100px Graphit')
      const text = [...document.querySelectorAll('main p')].map((p) => p.textContent).join(' ')
      const c = document.createElement('canvas').getContext('2d')
      c.font = '400 100px Graphit'; const web = c.measureText(text).width
      c.font = '400 100px Arial'; const arial = c.measureText(text).width
      return { web, arial, ratio: web / arial }
    })
    console.log(JSON.stringify(r), 'SIZE_ADJUST=' + (r.ratio * 100).toFixed(1) + '%')
  } finally {
    await browser.close()
    stop(server)
  }
}
function variants() {
  const out = {}
  Object.entries(VARIANTS).forEach(([name, v], i) => {
    const dir = path.join(WORK, 'variants', name)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.cpSync(NEW_DIR, dir, { recursive: true, mode: fs.constants.COPYFILE_FICLONE })
    let changed = 0
    const patch = (file, fn) => {
      const before = fs.readFileSync(file, 'utf8')
      const after = fn(before, dir)
      if (after !== before) { fs.writeFileSync(file, after); changed++ }
    }
    if (v.html) for (const p of Object.values(PAGES)) patch(locate(dir, p), v.html)
    for (const ext of ['js', 'css']) if (v[ext]) for (const f of fs.readdirSync(path.join(dir, '_assets')).filter((f) => f.endsWith(`.${ext}`))) patch(path.join(dir, '_assets', f), v[ext])
    if (!changed) throw new Error(`${name}: nothing patched`)
    out[name] = { dir, port: 4811 + i }
    console.log(name, changed, 'file(s) patched')
  })
  fs.writeFileSync(path.join(WORK, 'variants.json'), JSON.stringify(out, null, 1))
}

// ---------- measurement ----------
const stat = (values) => {
  const v = values.filter((x) => typeof x === 'number').sort((a, b) => a - b)
  if (!v.length) return null
  const mid = v.length >> 1
  return { median: +(v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2).toFixed(4), min: +v[0].toFixed(4), max: +v.at(-1).toFixed(4), n: v.length }
}

async function run() {
  const map = readJson(path.join(WORK, 'map.json'))
  const cases = (process.env.CASES || Object.keys(CASES).join(',')).split(',')
  const pages = (process.env.PAGES || Object.keys(PAGES).join(',')).split(',')
  const extra = process.env.EXTRA_CASES ? readJson(process.env.EXTRA_CASES) : {} // { name: { dir, port } }
  const defs = {}
  for (const name of cases) {
    const c = CASES[name]
    if (c) defs[name] = { port: c.port, root: roots[c.site], swap: (c.site === 'old') === (c.media === 'opt') ? map[c.site] : {} }
    else defs[name] = { port: extra[name].port, root: extra[name].dir, swap: {} }
  }
  const servers = await Promise.all(Object.values(defs).map((d) => serve(d.port, d.root, d.swap)))
  const browser = await launch()
  const samples = []
  const file = path.join(EVIDENCE, `${process.env.OUT || 'matrix'}.json`)
  const startedAt = new Date().toISOString()
  const write = () => {
    const results = []
    for (const page of pages) for (const name of cases) {
      const list = samples.filter((s) => s.case === name && s.page === page)
      if (!list.length) continue
      const metrics = {}
      for (const key of Object.keys(list[0].r)) if (typeof list[0].r[key] !== 'object' || list[0].r[key] === null) metrics[key] = stat(list.map((s) => s.r[key]))
      results.push({ page, case: name, lcpEl: list[0].r.lcpEl, metrics, videoFrames: list.map((s) => s.r.videoFrame && Math.round(s.r.videoFrame)) })
    }
    fs.mkdirSync(EVIDENCE, { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ startedAt, at: new Date().toISOString(), browser: browser.version(), rounds: ROUNDS, settleMs: SETTLE_MS, protocol: TLS ? 'h2' : 'http/1.1', network: NET, cpu: 4, results }, null, 1))
  }
  try {
    for (let round = 0; round < ROUNDS; round++) {
      for (const page of pages) {
        // Rotate the order every round so no case always runs first or after the same neighbour.
        const order = cases.map((_, i) => cases[(i + round) % cases.length])
        if (round % 2) order.reverse()
        for (const name of order) {
          try {
            const r = await load(browser, `${SCHEME}://127.0.0.1:${defs[name].port}${PAGES[page]}`, { waterfall: true })
            samples.push({ round, page, case: name, r })
            console.log(round, page, name, 'FCP', Math.round(r.fcp), 'LCP', Math.round(r.lcp), 'CLS', r.cls.toFixed(3), 'video', r.videoFrame && Math.round(r.videoFrame), 'KB', Math.round(r.totalKB))
          } catch (e) {
            console.error(round, page, name, e.message.split('\n')[0])
          }
        }
        write()
      }
      fs.writeFileSync(path.join(WORK, `${process.env.OUT || 'matrix'}-samples.json`), JSON.stringify(samples))
    }
  } finally {
    await browser.close()
    servers.forEach(stop)
  }
}

fs.mkdirSync(WORK, { recursive: true })
const mode = process.argv[2]
await ({ discover, prepare, metrics, variants, run }[mode] ?? (() => { throw new Error('mode: discover | prepare | metrics | variants | run') }))()
