// Real mouse-and-keyboard trial of the GrapesJS studio. Each step is verified against what was saved or
// published, not against what the screen seems to show. Run against the `grapes` instance:
//   CMS_URL=http://localhost:3600 DD_VAR=$PWD/var-grapes SITE_URL=http://localhost:4600 node bench/studio-ui.mjs <outDir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, login } from '../scripts/lib/cms.mjs'

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const CMS = process.env.CMS_URL
const SITE = process.env.SITE_URL || 'http://localhost:4600'
const token = await login('admin')
const results = []
const stamp = Date.now().toString(36)
const slug = `thu-studio-${stamp}`
const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title: 'Thử studio', slug, engine: 'grapes' } })

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)))
const frame = page.frameLocator('.gjs-frame')
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }

async function step(name, fn) {
  try {
    results.push({ name, pass: true, evidence: await fn() })
  } catch (e) {
    results.push({ name, pass: false, evidence: e.message.split('\n').slice(0, 6).join(' ').slice(0, 1400) })
    await page.screenshot({ path: path.join(out, `fail-${results.length}.png`) }).catch(() => {})
  }
  const r = results.at(-1)
  console.log(r.pass ? 'PASS' : 'FAIL', name, JSON.stringify(r.evidence ?? '').slice(0, 300))
  writeFileSync(path.join(out, 'studio-ui.json'), JSON.stringify(results, null, 1))
}

const doc = () => call(`/api/pages/${id}?draft=true&depth=0`, { token })
const design = async (locale = 'vi') => (await doc()).design?.[locale]

async function signIn(role = 'admin') {
  const account = accounts()[role]
  await context.clearCookies()
  await page.goto(`${CMS}/admin/login`)
  await page.fill('#field-email', account.email)
  await page.fill('#field-password', account.password)
  await page.click('button[type=submit]')
  await page.waitForURL(/\/admin$/)
}

async function open() {
  await page.goto(`${CMS}/admin/studio/${id}`)
  await page.waitForSelector('.gjs-frame', { timeout: 30000 })
  await page.getByRole('button', { name: 'Lưu nháp' }).and(page.locator(':enabled')).waitFor({ timeout: 30000 })
  await showBlocks()
}

async function showBlocks() {
  await page.waitForTimeout(300)
  if (!(await page.locator('.gjs-block').first().isVisible())) await page.locator('.gjs-pn-btn.fa-th-large').click()
}

async function save(name = 'Lưu nháp') {
  await page.getByRole('button', { name }).click()
  await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
}

/** Drag a block from the panel to a point of the canvas, with the mouse. */
async function drag(label, target, at = { x: 0.5, y: 0.5 }) {
  await showBlocks()
  const block = page.locator('.gjs-block').filter({ has: page.getByText(label, { exact: true }) })
  await block.scrollIntoViewIfNeeded()
  const from = await block.boundingBox()
  const to = await (target ?? page.locator('.gjs-frame')).boundingBox()
  expect(from && to, `không thấy ${label}`)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x - 80, from.y + 20, { steps: 10 })
  await page.mouse.move(to.x + to.width * at.x, to.y + Math.min(to.height * at.y, 980 - to.y), { steps: 25 })
  await page.mouse.move(to.x + to.width * at.x + 3, to.y + Math.min(to.height * at.y, 980 - to.y) + 3, { steps: 3 })
  await page.waitForTimeout(300)
  await page.mouse.up()
  await page.waitForTimeout(500)
}

const drawer = () => page.locator('.list-drawer').last()
async function chooseFromDrawer(search) {
  await drawer().waitFor({ timeout: 15000 })
  await drawer().locator('input.search-filter__input').fill(search)
  await page.waitForTimeout(1500)
  await drawer().locator('tbody tr').first().locator('button, a').first().click()
  await page.waitForTimeout(800)
}

await signIn()
await open()

await step('Trang trắng mở trong trang quản trị, có đủ khối', async () => {
  const blocks = await page.locator('.gjs-block').allInnerTexts()
  expect(blocks.length >= 14, `chỉ có ${blocks.length} khối`)
  return { blocks: blocks.length }
})

await step('Kéo khối, tiêu đề, 2 cột vào trang', async () => {
  // Below the header: the top of the canvas now shows the site header, which is not part of the page.
  await drag('Khối (section)', null, { x: 0.5, y: 0.4 })
  await drag('Tiêu đề', frame.locator('section').first())
  await drag('2 cột', null, { x: 0.5, y: 0.9 })
  const html = await page.evaluate(() => 0).then(async () => (await save(), (await design()).html))
  expect(/<section[^>]*>.*dd-title.*<\/section>/s.test(html), `tiêu đề không nằm trong khối: ${html.slice(0, 300)}`)
  expect(html.includes('dd-cols'), 'thiếu 2 cột')
  return { bytes: html.length }
})

await step('Gõ chữ rồi bấm lưu ngay (không bấm ra ngoài): chữ được lưu', async () => {
  await frame.locator('h2.dd-title').dblclick()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(`Khuyến mãi Tết ${stamp}`)
  await save()
  expect((await design()).html.includes(`Khuyến mãi Tết ${stamp}`), 'chữ vừa gõ không được lưu')
  return true
})

await step('Ảnh chọn từ thư viện Payload, thiết kế lưu mã ảnh', async () => {
  await drag('Ảnh', frame.locator('.dd-cols > div').first())
  await chooseFromDrawer('chivalware')
  await save()
  const { html } = await design()
  const mediaId = html.match(/<img[^>]*data-media="([^"]+)"/)?.[1]
  expect(mediaId, `ảnh không có data-media: ${html.match(/<img[^>]*>/)?.[0]}`)
  return { mediaId }
})

await step('Khối dự án: chọn 2 dự án theo ID, canvas hiện đúng tên', async () => {
  await drag('Lưới dự án', null, { x: 0.5, y: 0.97 })
  await page.locator('.gjs-pn-btn.fa-cog').click()
  await frame.locator('[data-dd="ProjectGrid"]').click({ position: { x: 30, y: 30 } })
  await page.locator('.gjs-trt-trait select').first().selectOption('ids')
  const boxes = page.locator('.gjs-trt-trait input[type=checkbox]')
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  await page.waitForTimeout(500)
  const names = await frame.locator('[data-dd="ProjectGrid"] .prj__name').allInnerTexts()
  expect(names.length === 2, `canvas hiện ${names.length} dự án`)
  await save()
  const { html } = await design()
  expect(html.includes('data-dd="ProjectGrid"') && !html.includes('prj__name'), 'bản lưu phải chỉ giữ ID, không chép nội dung dự án')
  return { names }
})

await step('Vùng tự do: kéo chữ tới vị trí bất kỳ', async () => {
  await page.locator('.gjs-pn-btn.fa-th-large').click()
  await frame.locator('body').evaluate((b) => b.ownerDocument.defaultView.scrollTo(0, 0))
  await drag('Vùng tự do', frame.locator('section').first(), { x: 0.5, y: 0.02 })
  const free = frame.locator('[data-dd-free]')
  await free.scrollIntoViewIfNeeded()
  await drag('Đoạn chữ', free, { x: 0.3, y: 0.3 })
  const text = frame.locator('[data-dd-free] p').first()
  await page.waitForTimeout(800)
  await text.click()
  await page.waitForTimeout(800)
  const before = await text.boundingBox()
  // The toolbar must belong to the text: it sits just above the selected element.
  const bar = await page.locator('.gjs-toolbar:visible').boundingBox()
  expect(bar && Math.abs(bar.y + bar.height - before.y) < 60, `thanh công cụ không nằm trên đoạn chữ: ${JSON.stringify({ bar, before })}`)
  const handle = page.locator('.gjs-toolbar:visible .gjs-toolbar-item').filter({ has: page.locator('svg') }).nth(1)
  const h = await handle.boundingBox()
  expect(h, 'không thấy nút kéo trên thanh công cụ')
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + 260, h.y + 140, { steps: 20 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  const after = await text.boundingBox()
  await page.screenshot({ path: path.join(out, 'free-drag.png') })
  await save()
  const { css } = await design()
  expect(/position:absolute/.test(css), 'không có toạ độ tuyệt đối trong CSS')
  const moved = { dx: Math.round(after.x - before.x), dy: Math.round(after.y - before.y) }
  expect(Math.abs(moved.dx) > 100 && Math.abs(moved.dy) > 60, `chỉ dịch ${JSON.stringify(moved)}`)
  return moved
})

await step('Chỉnh riêng cho điện thoại chỉ đổi điện thoại', async () => {
  await page.locator('.gjs-devices-c select').selectOption('mobile')
  await page.waitForTimeout(1000)
  const h2 = frame.locator('h2.dd-title')
  await h2.scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  // Count the clicks it takes: right after a free drag the first click has been seen to do nothing.
  let clicks = 0
  let selected = false
  while (!selected && clicks < 3) {
    await h2.click()
    clicks++
    await page.waitForTimeout(800)
    const bar = await page.locator('.gjs-toolbar:visible').boundingBox()
    const box = await h2.boundingBox()
    selected = Boolean(bar && Math.abs(bar.y + bar.height - box.y) < 60)
  }
  expect(selected, 'bấm 3 lần vẫn không chọn được tiêu đề')
  await page.locator('.gjs-pn-btn.fa-paint-brush').click()
  const sector = page.locator('.gjs-sm-sector', { hasText: 'Chữ' }).first()
  await sector.locator('.gjs-sm-sector-title').click()
  const size = sector.locator('.gjs-sm-property__font-size input').first()
  await size.fill('22')
  await size.press('Enter')
  await save()
  const { css, html } = await design()
  const h2Id = html.match(/<h2[^>]*id="([^"]+)"/)?.[1] ?? html.match(/<h2[^>]*>/)?.[0]
  expect(new RegExp(`@media[^{]*max-width:\\s*767\\.98px\\)\\{[^@]*#${h2Id}\\{[^}]*font-size:22px`).test(css), `luật điện thoại không gắn vào tiêu đề #${h2Id}: ${css.slice(-300)}`)
  await page.locator('.gjs-devices-c select').selectOption('desktop')
  return { clicksToSelect: clicks }
})

await step('Hoàn tác / làm lại', async () => {
  const count = () => frame.locator('section, .dd-cols, [data-dd]').count()
  const start = await count()
  await page.locator('.gjs-pn-btn.fa-th-large').click()
  await drag('3 cột', null, { x: 0.5, y: 0.98 })
  const added = await count()
  await page.getByRole('button', { name: 'Hoàn tác' }).click()
  await page.waitForTimeout(400)
  const undone = await count()
  await page.getByRole('button', { name: 'Làm lại' }).click()
  await page.waitForTimeout(400)
  const redone = await count()
  expect(added > start && undone === start && redone === added, JSON.stringify({ start, added, undone, redone }))
  return { start, added, undone, redone }
})

await step('Đóng rồi mở lại: nội dung còn nguyên, không lỗi giữ ảnh cũ', async () => {
  await save()
  const first = await design()
  // The first reopen may reorder attributes and add ids; from then on the design must not drift.
  await open()
  await save()
  const before = await design()
  // Declaration order may change (seen: position moves to the end); the rules themselves must not.
  const rules = (css) => css.split('}').map((r) => r.replace(/\{(.*)$/s, (_, body) => `{${body.split(';').filter(Boolean).sort().join(';')}`)).join('}')
  expect(rules(before.css) === rules(first.css), `CSS đổi sau lần mở lại đầu: ${first.css.slice(-200)} / ${before.css.slice(-200)}`)
  const media = (d) => [...d.html.matchAll(/data-media="([^"]+)"|src="([^"]+)"/g)].map((m) => m[0]).sort().join()
  expect(media(before) === media(first), 'ảnh hoặc đường dẫn ảnh đổi sau lần mở lại đầu')
  await open()
  await save()
  const after = await design()
  const at = [...before.html].findIndex((c, i) => after.html[i] !== c)
  expect(after.html === before.html, `HTML đổi sau khi mở lại, từ ký tự ${at}: trước «${before.html.slice(at - 40, at + 300)}» sau «${after.html.slice(at - 40, at + 300)}»`)
  expect(after.css === before.css, 'CSS đổi sau khi mở lại')
  return { bytes: after.html.length }
})

await step('Đổi tên dự án trong CMS: canvas và trang đăng tự cập nhật', async () => {
  const projectId = JSON.parse((await design()).html.match(/data-dd-props="([^"]+)"/)[1].replace(/&quot;/g, '"')).projects[0].ref
  const project = await call(`/api/projects/${projectId}?depth=0&locale=vi`, { token })
  const renamed = `${project.title} (đổi ${stamp})`
  await call(`/api/projects/${projectId}?locale=vi`, { method: 'PATCH', token, json: { title: renamed, _status: 'published' } })
  try {
    await open()
    // textContent, not innerText: the site's CSS upper-cases these titles.
    const names = await frame.locator('[data-dd="ProjectGrid"] .prj__name').allTextContents()
    expect(names.includes(renamed), `canvas: ${names}`)
    return { renamed }
  } finally {
    globalThis.renamed = { projectId, original: project.title, renamed }
  }
})

await step('Người soạn không có quyền duyệt: không thấy nút, API cũng chặn', async () => {
  const designer = await login('designer')
  const current = await doc()
  const res = await call(`/api/pages/${id}/design-save`, { method: 'POST', token: designer, ok: false, json: { locale: 'vi', project: {}, html: '<p>x</p>', css: '', baseUpdatedAt: current.updatedAt, approve: true } })
  expect(res.status === 403, `API trả ${res.status}`)
  await signIn('designer')
  await open()
  expect((await page.getByRole('button', { name: 'Lưu & duyệt đăng' }).count()) === 0, 'vẫn thấy nút duyệt')
  await signIn()
  return true
})

await step('Hai người sửa cùng lúc: bản lưu sau bị từ chối', async () => {
  await open()
  const current = await doc()
  await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale: 'vi', ...current.design.vi, baseUpdatedAt: current.updatedAt } })
  await page.getByRole('button', { name: 'Lưu nháp' }).click()
  await page.getByRole('status').filter({ hasText: 'người khác' }).waitFor({ timeout: 15000 })
  return true
})

let live
await step('Duyệt và đăng: trang công khai đúng nội dung, không kèm trình soạn', async () => {
  await open()
  // With a shared layout, approving asks first: it releases Vietnamese and English together.
  page.once('dialog', (d) => void d.accept())
  await save('Lưu & duyệt đăng')
  const { releaseId } = await call('/api/releases/publish', { method: 'POST', token, json: {} })
  for (let i = 0; i < 120; i++) {
    const status = await call('/api/releases/status', { token })
    const release = status.releases.find((r) => r.id === releaseId)
    if (release.status === 'failed') throw new Error(release.error)
    if (release.status === 'live') break
    await new Promise((r) => setTimeout(r, 2000))
  }
  // A staging site asks for the shared password.
  const httpCredentials = process.env.SITE_PASS ? { username: 'deedee', password: process.env.SITE_PASS } : undefined
  const visitor = await browser.newPage({ viewport: { width: 1280, height: 900 }, httpCredentials })
  const requests = []
  visitor.on('request', (r) => requests.push(r.url()))
  await visitor.goto(`${SITE}/${slug}/`, { waitUntil: 'networkidle' })
  const html = await visitor.content()
  expect(html.includes(`Khuyến mãi Tết ${stamp}`), 'thiếu tiêu đề')
  expect(html.includes(globalThis.renamed.renamed), 'tên dự án chưa cập nhật')
  expect(!/grapesjs|gjs-|data-gjs/i.test(html), 'còn dấu vết trình soạn trong HTML')
  const img = await visitor.locator('.dd-cols img').first().evaluate((i) => ({ src: i.getAttribute('src'), srcset: i.getAttribute('srcset'), natural: i.naturalWidth }))
  // No srcset is right for a picture narrower than the smallest rendition (480px).
  expect(img.natural > 0 && (img.srcset || img.natural <= 480), `ảnh: ${JSON.stringify(img)}`)
  const widths = {}
  for (const [name, width] of [['desktop', 1280], ['tablet', 820], ['mobile', 390]]) {
    await visitor.setViewportSize({ width, height: 900 })
    await visitor.waitForTimeout(400)
    widths[name] = await visitor.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth, h2: getComputedStyle(document.querySelector('h2.dd-title')).fontSize, cols: getComputedStyle(document.querySelector('.dd-cols')).gridTemplateColumns.split(' ').length }))
    await visitor.screenshot({ path: path.join(out, `public-${name}.png`), fullPage: true })
  }
  expect(widths.mobile.h2 === '22px' && widths.desktop.h2 !== '22px' && widths.mobile.cols === 1 && widths.desktop.cols === 2, JSON.stringify(widths))
  const scripts = requests.filter((u) => u.endsWith('.js'))
  await visitor.close()
  live = html
  return { img: img.src, widths, js: scripts.length }
})

await step('Bản EN riêng, không làm đổi bản VI', async () => {
  const vi = (await design()).html
  await open()
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Tách bố cục EN' }).click()
  await page.waitForTimeout(2000)
  await frame.locator('h2.dd-title').dblclick()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(`Tet offer ${stamp}`)
  await save()
  expect((await design('en')).html.includes(`Tet offer ${stamp}`), 'EN không lưu')
  expect((await design('vi')).html === vi, 'VI bị đổi')
  return true
})

await step('Mã độc gửi thẳng qua API bị gỡ', async () => {
  const current = await doc()
  const bad = '<div onclick="steal()"><script>steal()</script><a href="javascript:steal()">x</a><img src="x" onerror="steal()"><iframe src="//evil"></iframe></div>'
  await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale: 'vi', project: { pages: [{ frames: [{ component: { tagName: 'script', components: 'steal()' } }] }] }, html: bad, css: '</style><script>steal()</script>@import "//evil";a{background:url(//evil/x)}', baseUpdatedAt: current.updatedAt } })
  const saved = await design()
  const all = JSON.stringify(saved)
  expect(!/<script|onerror|onclick|javascript:|<iframe|@import|url\(\/\/|<\/style/i.test(all), all)
  return saved
})

// Take the trial page away (the next publish removes it from the site) and put the shared project name back.
await call(`/api/pages/${id}`, { method: 'DELETE', token })
if (globalThis.renamed) {
  const { projectId, original } = globalThis.renamed
  await call(`/api/projects/${projectId}?locale=vi`, { method: 'PATCH', token, json: { title: original, _status: 'published' } })
}
writeFileSync(path.join(out, 'studio-ui.json'), JSON.stringify({ results, pageErrors: errors, slug, id }, null, 1))
console.log(`${results.filter((r) => r.pass).length}/${results.length} đạt; lỗi JavaScript trên trang: ${errors.length}`)
await browser.close()
