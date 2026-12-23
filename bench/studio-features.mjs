// The criteria of docs/EDITING-CAPABILITIES.md that studio-ui.mjs does not cover, tried in the GrapesJS studio.
//   CMS_URL=http://localhost:3600 DD_VAR=$PWD/var-grapes node bench/studio-features.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, CMS, login } from '../scripts/lib/cms.mjs'

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const token = await login('admin')
const results = []
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
const frame = page.frameLocator('.gjs-frame')
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
const pause = (ms = 600) => page.waitForTimeout(ms)

const account = accounts().admin
await page.goto(`${CMS}/admin/login`)
await page.fill('#field-email', account.email)
await page.fill('#field-password', account.password)
await page.click('button[type=submit]')
await page.waitForURL(/\/admin$/)

const HTML = '<section id="s1"><h2 id="h1" class="dd-title">Một</h2></section><section id="s2"><p id="p2">Hai</p></section>'
const CSS = '#s1{padding:40px;}#s2{padding:40px;}'
let id
const doc = () => call(`/api/pages/${id}?draft=true&depth=0`, { token })
const saved = async () => (await doc()).design.vi

/** Every step starts from the same small page. */
async function fresh(html = HTML, css = CSS) {
  ;({ id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title: 'Thử tính năng', slug: `thu-tinh-nang-${Date.now().toString(36)}`, engine: 'grapes' } }))
  await call(`/api/pages/${id}/design-save`, { method: 'POST', token, json: { locale: 'vi', project: { pages: [{ component: html, styles: css }] }, html, css, baseUpdatedAt: (await doc()).updatedAt } })
  await open()
}
async function open() {
  await page.goto(`${CMS}/admin/studio/${id}`)
  await page.getByRole('button', { name: 'Lưu nháp' }).and(page.locator(':enabled')).waitFor({ timeout: 30000 })
  await frame.locator('section').first().waitFor()
  await pause(1200)
}
async function save() {
  await page.getByRole('button', { name: 'Lưu nháp' }).click()
  await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
}
async function select(locator) {
  await locator.click({ position: { x: 4, y: 4 } })
  await pause()
  if (!(await page.locator('.gjs-toolbar:visible').count())) await locator.click({ position: { x: 4, y: 4 } })
  await pause()
}
/** Toolbar of the selected element: parent, move, clone, delete. */
const tool = (index) => page.locator('.gjs-toolbar:visible .gjs-toolbar-item').nth(index)
async function sector(name) {
  await page.locator('.gjs-pn-btn.fa-paint-brush').click()
  const box = page.locator('.gjs-sm-sector', { hasText: name }).first()
  // Padding and margin nest their own property lists, so take the sector's outer one.
  if (!(await box.locator('.gjs-sm-properties').first().isVisible())) await box.locator('.gjs-sm-sector-title').click()
  return box
}
async function setValue(sectorName, property, value) {
  const input = (await sector(sectorName)).locator(`.gjs-sm-property__${property} input`).first()
  await input.fill(value)
  await input.press('Enter')
  await pause()
}
async function drag(from, dx, dy) {
  const b = await from.boundingBox()
  expect(b, 'không thấy tay nắm')
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 25 })
  await page.mouse.up()
  await pause()
}

async function step(code, name, fn) {
  try {
    await fresh()
    results.push({ code, name, pass: true, evidence: await fn() })
  } catch (e) {
    results.push({ code, name, pass: false, evidence: e.message.split('\n').slice(0, 4).join(' ').slice(0, 500) })
    await page.screenshot({ path: path.join(out, `fail-${code}.png`) }).catch(() => {})
  }
  const r = results.at(-1)
  console.log(r.pass ? 'PASS' : 'FAIL', code, name, JSON.stringify(r.evidence ?? '').slice(0, 200))
  writeFileSync(path.join(out, 'studio-features.json'), JSON.stringify({ results, errors }, null, 1))
}

await step('B3', 'Nhân đôi rồi xoá', async () => {
  await select(frame.locator('#s2'))
  await tool(2).click()
  await save()
  const two = (await saved()).html.match(/>Hai</g).length
  await select(frame.locator('section').last())
  await tool(3).click()
  await save()
  const one = (await saved()).html.match(/>Hai</g).length
  expect(two === 2 && one === 1, JSON.stringify({ two, one }))
  return { two, one }
})

await step('B2', 'Kéo đổi thứ tự khối', async () => {
  await select(frame.locator('#s2'))
  const target = await frame.locator('#s1').boundingBox()
  const handle = await tool(1).boundingBox()
  await drag(tool(1), target.x + 40 - handle.x, target.y + 3 - handle.y)
  await save()
  const { html } = await saved()
  expect(html.indexOf('>Hai<') < html.indexOf('>Một<'), html)
  return true
})

await step('B4', 'Ẩn khối chỉ trên điện thoại', async () => {
  await page.locator('.gjs-devices-c select').selectOption('mobile')
  await pause(1000)
  await select(frame.locator('#s2'))
  const box = await sector('Sắp xếp')
  const field = box.locator('.gjs-sm-property__display')
  if (await field.locator('select').count()) await field.locator('select').selectOption('none')
  else await field.locator('label', { hasText: /none/i }).click()
  await pause()
  await save()
  const { css } = await saved()
  expect(/@media[^{]*767\.98px\)\{[^@]*#s2\{[^}]*display:none/.test(css), css)
  return true
})

await step('B5', 'Ảnh nền chọn từ thư viện', async () => {
  await select(frame.locator('#s2'))
  await page.locator('.gjs-pn-btn.fa-cog').click()
  await page.getByRole('button', { name: 'Chọn ảnh / video nền' }).click()
  const drawer = page.locator('.list-drawer').last()
  await drawer.locator('input.search-filter__input').fill('posts-e730')
  await pause(1500)
  await drawer.locator('tbody tr').first().locator('button, a').first().click()
  await pause(1200)
  const shown = await frame.locator('#s2 img.dd-bg').count()
  await save()
  const { html } = await saved()
  expect(shown === 1 && /<section[^>]*data-media="m-posts-e730/.test(html), `${shown} ${html}`)
  return true
})

await step('B7', 'Padding và margin', async () => {
  await select(frame.locator('#s2'))
  const box = await sector('Kích thước')
  await box.locator('.gjs-sm-property__padding input').first().fill('64')
  await box.locator('.gjs-sm-property__padding input').first().press('Enter')
  await box.locator('.gjs-sm-property__margin input').first().fill('12')
  await box.locator('.gjs-sm-property__margin input').first().press('Enter')
  await pause()
  await save()
  const { css } = await saved()
  expect(/#s2\{[^}]*padding[^}]*64px/.test(css) && /#s2\{[^}]*margin[^}]*12px/.test(css), css)
  return css.match(/#s2\{[^}]*\}/)[0]
})

await step('V5', 'Nhập chiều rộng / cao', async () => {
  await select(frame.locator('#s2'))
  await setValue('Kích thước', 'width', '600')
  await setValue('Kích thước', 'min-height', '250')
  await save()
  const { css } = await saved()
  const size = await frame.locator('#s2').boundingBox()
  expect(/width:600px/.test(css) && /min-height:250px/.test(css) && size.height >= 249, `${css} ${JSON.stringify(size)}`)
  return size
})

await step('V4b', 'Kéo tay nắm để đổi chiều cao', async () => {
  await select(frame.locator('#s1'))
  const before = (await frame.locator('#s1').boundingBox()).height
  const handle = page.locator('.gjs-resizer-h-bc:visible').first()
  await drag(handle, 0, 120)
  const after = (await frame.locator('#s1').boundingBox()).height
  await save()
  expect(after - before > 80 && /#s1\{[^}]*height/.test((await saved()).css), JSON.stringify({ before, after }))
  return { before, after }
})

await step('V7', 'Đổi thứ tự lớp (z-index)', async () => {
  await select(frame.locator('#s2'))
  await setValue('Vị trí', 'z-index', '5')
  await save()
  const { css } = await saved()
  expect(/#s2\{[^}]*z-index:5/.test(css), css)
  return true
})

await step('V12', 'Khôi phục phiên bản cũ từ màn hình soạn', async () => {
  await frame.locator('#h1').dblclick()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Đã sửa')
  await save()
  expect((await saved()).html.includes('Đã sửa'), 'chưa lưu được bản sửa')
  await page.getByRole('button', { name: 'Phiên bản' }).click()
  // Restoring asks first.
  page.once('dialog', (d) => void d.accept())
  // Newest first: the second row is the version before this edit.
  await page.locator('.dd-studio__versions li').nth(1).getByRole('button', { name: 'Khôi phục' }).click()
  await pause(4000)
  const { html } = await saved()
  expect(html.includes('>Một<') && !html.includes('Đã sửa'), html)
  return true
})

console.log(`${results.filter((r) => r.pass).length}/${results.length} đạt; lỗi JavaScript: ${errors.length}`)
await browser.close()
