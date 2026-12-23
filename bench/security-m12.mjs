// Hostile designs pushed straight at the API (no editor), then checked in what gets stored and published.
//   CMS_URL=http://localhost:8082 SITE_URL=http://localhost:8081 SITE_PASS=… DD_VAR=$PWD/deploy node bench/security-m12.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { call, login } from '../scripts/lib/cms.mjs'

const SITE = process.env.SITE_URL
const out = process.argv[2]
mkdirSync(out, { recursive: true })
const token = await login('admin')
const slug = `tan-cong-${Date.now().toString(36)}`
const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title: 'Thử tấn công', slug, engine: 'grapes' } })

const props = (value) => JSON.stringify(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const html = `<body>
<script>window.__x=1</script><img onerror="window.__x=2"><svg onload="window.__x=3"></svg>
<a href="javascript:window.__x=4" id="l1">js</a><a href="//evil.example/a" id="l2">proto</a><a href="https://ok.example" target="_blank" id="l3">ok</a>
<iframe src="https://evil.example"></iframe><form action="https://evil.example"><input name="p"></form>
<meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example/">
<p data-en="<img src=x onerror=window.__x=5>" id="t1">chữ</p>
<div data-dd="ProjectGrid" data-dd-props="${props({ titleBig: '<img src=x onerror=window.__x=6>', moreHref: 'javascript:window.__x=7', moreLabel: 'xem', style: 'x', puck: 1, id: '"><script>window.__x=8</script>' })}"></div>
<div data-dd="Hero" data-dd-props="${props({ buttons: [{ label: 'bấm', href: 'javascript:window.__x=9' }], stripes: '</style><script>window.__x=10</script>' })}"></div>
<div data-dd="__proto__"></div></body>`
// An inline picture: a made-up /media file would be stopped by the publish check for broken links.
const css = `#ok{color:red;background:url(data:image/png;base64,iVBORw0KGgo=)} @media (max-width: 767.98px){#ok{color:blue}}
@import url(https://evil.example/a.css); @font-face{font-family:x;src:url(https://evil.example/f)}
#a{background:url("https://evil.example/b")} #b{background:url(//evil.example/c)} #c{width:expression(alert(1))}
#d{background:url("/\t/evil.example/d")} #e{background:u\\72l(https://evil.example/e)} #f{background:image-set("https://evil.example/f" 1x)}
</style><script>window.__x=11</script>{}`
const project = { pages: [{ component: { type: 'wrapper', components: [{ tagName: 'script', components: 'window.__x=12' }, { type: 'image', attributes: { onerror: 'window.__x=13' }, script: 'window.__x=14' }] } }] }

const current = await call(`/api/pages/${id}?draft=true&depth=0`, { token })
await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale: 'vi', project, html, css, baseUpdatedAt: current.updatedAt, approve: true } })
const stored = (await call(`/api/pages/${id}?draft=true&depth=0`, { token })).design.vi

const { releaseId } = await call('/api/releases/publish', { method: 'POST', token, json: {} })
for (let i = 0; i < 120; i++) {
  const release = (await call('/api/releases/status', { token })).releases.find((r) => r.id === releaseId)
  if (release?.status === 'live') break
  if (release?.status === 'failed') {
    // Leave nothing behind: a page that fails the publish check would block every later publish.
    await call(`/api/pages/${id}`, { method: 'DELETE', token })
    throw new Error(`Đăng lỗi: ${release.error?.slice(0, 400)}`)
  }
  await new Promise((r) => setTimeout(r, 1000))
}

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ httpCredentials: process.env.SITE_PASS ? { username: 'deedee', password: process.env.SITE_PASS } : undefined })
// Whatever happens, the hostile page must not stay behind.
process.on('uncaughtException', async (error) => {
  console.error(error)
  await call(`/api/pages/${id}`, { method: 'DELETE', token }).catch(() => {})
  await call('/api/releases/publish', { method: 'POST', token, json: {} }).catch(() => {})
  process.exit(1)
})
const outside = []
page.on('request', (r) => { if (/evil\.example/.test(r.url())) outside.push(r.url()) })
page.on('dialog', (d) => void d.dismiss())
const checks = []
const check = (name, ok, detail) => { checks.push({ name, ok, ...(detail ? { detail } : {}) }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }
for (const url of [`${SITE}/${slug}/`, `${SITE}/en/${slug}/`]) {
  const res = await page.goto(url)
  await page.waitForTimeout(1500)
  const ran = await page.evaluate(() => window.__x ?? null)
  check(`${url.replace(SITE, '')}: không mã lạ nào chạy`, res.status() === 200 && ran === null, `status ${res.status()}, __x=${ran}`)
  const dom = await page.evaluate(() => ({
    bad: document.querySelectorAll('main iframe, main form[action^="http"], main svg[onload], main [onerror], main meta, main base').length,
    links: [...document.querySelectorAll('main a[href]')].map((a) => a.getAttribute('href')).filter((h) => /^(javascript:|\/\/)/i.test(h)),
    blank: [...document.querySelectorAll('main a[target="_blank"]')].every((a) => /noopener/.test(a.rel)),
  }))
  check(`${url.replace(SITE, '')}: không thẻ hay link nguy hiểm`, dom.bad === 0 && !dom.links.length && dom.blank, JSON.stringify(dom))
}
check('Không gọi ra máy chủ ngoài', outside.length === 0, outside.slice(0, 3).join(' '))
check('CSS đã lưu không còn đường dẫn ngoài, @import, </style>', !/evil\.example|@import|@font-face|<|expression/i.test(stored.css), stored.css.slice(0, 200))
check('CSS hợp lệ vẫn còn', /color:\s*red/.test(stored.css) && /@media/.test(stored.css) && /data:image\/png/.test(stored.css), stored.css.slice(0, 200))
check('Dự án trình soạn đã lưu không còn mã', !/window\.__x|onerror/.test(JSON.stringify(stored.project)))
writeFileSync(path.join(out, 'security-m12.json'), JSON.stringify(checks, null, 1))
console.log(`${checks.filter((c) => c.ok).length}/${checks.length} đạt`)
await browser.close()
await call(`/api/pages/${id}`, { method: 'DELETE', token })
await call('/api/releases/publish', { method: 'POST', token, json: {} })
