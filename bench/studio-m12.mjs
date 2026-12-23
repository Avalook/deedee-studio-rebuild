// M1.2 journey of a person who does not code: Vietnamese screens, header/footer in the editor, DeeDee blocks,
// one layout with an English translation, templates, linked copies, approve, publish, separate English layout.
//   scripts/dev.sh start qa && CMS_URL=http://localhost:3700 DD_VAR=$PWD/var-qa SITE_URL=http://localhost:4700 node bench/studio-m12.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { accounts, call, CMS, login } from '../scripts/lib/cms.mjs'

const SITE = process.env.SITE_URL
const out = process.argv[2]
mkdirSync(out, { recursive: true })
const results = []
const errors = []
const token = await login('admin')
const slug = `m12-${Date.now().toString(36)}`
const { id } = await call('/api/pages/editor-new', { method: 'POST', token, json: { title: 'Trang thử M1.2', slug, engine: 'grapes' } })

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
page.on('dialog', (d) => void d.accept(d.type() === 'prompt' ? `Mẫu thử ${slug}` : undefined))
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) })
const frame = page.frameLocator('.gjs-frame')
const btn = (name) => page.getByRole('button', { name, exact: true })

async function step(name, fn) {
  try {
    const detail = await fn()
    results.push({ name, ok: true, ...(detail ? { detail } : {}) })
    console.log(`OK   ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (e) {
    results.push({ name, ok: false, detail: e.message.split('\n')[0].slice(0, 300) })
    console.log(`FAIL ${name} — ${e.message.split('\n')[0].slice(0, 300)}`)
    await shot(`fail-${results.length}`)
  }
}
const expect = (value, message) => {
  if (!value) throw new Error(message)
}

async function drag(label) {
  if (!(await page.locator('.gjs-block').first().isVisible())) await page.locator('.gjs-pn-btn.fa-th-large').click()
  const block = page.locator('.gjs-block').filter({ has: page.getByText(label, { exact: true }) })
  await block.scrollIntoViewIfNeeded()
  const from = await block.boundingBox()
  const to = await page.locator('.gjs-frame').boundingBox()
  // Drop just above the footer picture, after whatever is already there.
  const end = await frame.locator('body').evaluate(() => {
    const footer = document.querySelectorAll('[data-dd-chrome]')[1]
    return footer ? footer.getBoundingClientRect().top : document.body.scrollHeight
  })
  const y = to.y + Math.max(60, Math.min(end - 12, to.height - 40))
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x - 80, from.y + 20, { steps: 10 })
  await page.mouse.move(to.x + to.width / 2, y, { steps: 25 })
  await page.mouse.move(to.x + to.width / 2 + 3, y + 2, { steps: 3 })
  await page.waitForTimeout(300)
  await page.mouse.up()
  await page.waitForTimeout(1200)
}

const account = accounts().admin
await page.goto(`${CMS}/admin/login`)
await page.fill('#field-email', account.email)
await page.fill('#field-password', account.password)
await page.click('button[type=submit]')
await page.waitForURL(/\/admin$/)

await step('Quản trị bằng tiếng Việt', async () => {
  await page.waitForTimeout(1500)
  await shot('admin')
  const text = await page.locator('body').innerText()
  expect(/Đăng website/.test(text), 'không thấy bảng điều khiển')
  const english = text.match(/\b(Dashboard|Collections|Create new|Log out|Settings)\b/g)
  expect(!english, `còn chữ Anh: ${english}`)
})

await step('Tạo trang mới từ bảng điều khiển, mở thẳng trình soạn', async () => {
  const name = `Trang tự tạo ${slug}`
  page.removeAllListeners('dialog')
  page.once('dialog', (d) => void d.accept(name))
  await page.getByRole('button', { name: 'Tạo trang mới bằng kéo thả' }).click()
  await page.waitForURL(/\/admin\/studio\//, { timeout: 20000 })
  page.on('dialog', (d) => void d.accept(d.type() === 'prompt' ? `Mẫu thử ${slug}` : undefined))
  await call(`/api/pages/${page.url().split('/').pop()}`, { method: 'DELETE', token })
})

await page.goto(`${CMS}/admin/studio/${id}`)
await btn('Lưu nháp').and(page.locator(':enabled')).waitFor({ timeout: 30000 })
await page.waitForTimeout(2000)

await step('Đầu trang và chân trang hiện trong khung soạn, không bị lưu vào bài', async () => {
  expect((await frame.locator('[data-dd-chrome] header.hdr').count()) === 1, 'không có đầu trang')
  expect((await frame.locator('[data-dd-chrome] footer.ft').count()) === 1, 'không có chân trang')
  await shot('studio-empty')
})

await step('Kéo tiêu đề và ba khối DeeDee vào trang', async () => {
  await drag('Tiêu đề')
  await drag('Video mở đầu')
  await drag('Lưới dự án')
  await drag('Form liên hệ')
  const types = await frame.locator('[data-dd]').evaluateAll((els) => els.map((e) => e.getAttribute('data-dd')))
  expect(['Hero', 'ProjectGrid', 'ContactForm'].every((t) => types.includes(t)), `chỉ thấy ${types}`)
  await shot('studio-blocks')
  return types.join(', ')
})

await step('Thêm nút bấm cho khối video mở đầu', async () => {
  await frame.locator('[data-dd="Hero"]').click({ position: { x: 20, y: 20 } })
  await page.locator('.gjs-pn-btn.fa-cog').click()
  await page.getByRole('button', { name: 'Thêm nút' }).click()
  // As a person does it: type the words, click straight into the link box, type.
  await page.getByLabel('Chữ 1', { exact: true }).click()
  await page.keyboard.type('Đăng ký ngay')
  await page.getByLabel('Link 1', { exact: true }).click()
  await page.waitForTimeout(600)
  await page.keyboard.type('/contact-us')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(800)
  expect((await frame.locator('[data-dd="Hero"]').innerText()).toLowerCase().includes('đăng ký ngay'), 'nút không hiện')
  const labels = await page.locator('.gjs-trt-trait .gjs-label').allInnerTexts()
  expect(labels.includes('Tiêu đề'), `nhãn ô: ${labels}`)
  await shot('studio-hero')
})

await step('Thả đoạn chữ vào trong cột', async () => {
  await drag('2 cột')
  await page.waitForTimeout(500)
  const column = frame.locator('.dd-cols > div').first()
  await column.scrollIntoViewIfNeeded()
  const to = await column.boundingBox()
  expect(to.height >= 60, `cột cao ${to.height}px`)
  if (!(await page.locator('.gjs-block').first().isVisible())) await page.locator('.gjs-pn-btn.fa-th-large').click()
  const block = page.locator('.gjs-block').filter({ has: page.getByText('Đoạn chữ', { exact: true }) })
  await block.scrollIntoViewIfNeeded()
  const from = await block.boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x - 80, from.y + 20, { steps: 10 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 25 })
  await page.mouse.move(to.x + to.width / 2 + 3, to.y + to.height / 2 + 2, { steps: 3 })
  await page.waitForTimeout(300)
  await page.mouse.up()
  await page.waitForTimeout(1000)
  expect((await column.locator('p').count()) === 1, 'đoạn chữ không nằm trong cột')
  await btn('Hoàn tác').click()
  await btn('Hoàn tác').click()
})

await step('Bản dịch EN: nhập một lần, bố cục vẫn là một', async () => {
  await btn('Bản dịch EN').click()
  const dialog = page.getByRole('dialog', { name: 'Bản dịch tiếng Anh' })
  await dialog.getByLabel('EN: Tiêu đề', { exact: true }).fill('Spring offer')
  await dialog.getByLabel('EN: Đăng ký ngay', { exact: true }).fill('Sign up now')
  await shot('translations')
  const rows = await dialog.locator('textarea').count()
  await btn('Ghi bản dịch').click()
  return `${rows} dòng cần dịch`
})

await step('Xem thử VI và EN, ba bề rộng', async () => {
  await btn('Xem thử').click()
  const view = page.frameLocator('iframe[title="Xem thử"]')
  expect((await view.locator('h2.dd-title').innerText()).toLowerCase().includes('tiêu đề'), 'VI sai')
  const overflow = []
  for (const [lang, width] of [['VI', 'Máy tính'], ['EN', 'Máy tính bảng'], ['EN', 'Điện thoại']]) {
    await btn(lang).click()
    await btn(width).click()
    await page.waitForTimeout(1200)
    overflow.push(await view.locator('html').evaluate((e) => e.scrollWidth - e.clientWidth))
    await shot(`preview-${lang}-${overflow.length}`)
  }
  expect((await view.locator('h2.dd-title').innerText()).toLowerCase().includes('spring offer'), 'EN chưa dịch')
  expect((await view.locator('body').innerText()).includes('Sign up now') || (await view.locator('body').innerText()).includes('SIGN UP NOW'), 'nút EN chưa dịch')
  await btn('Đóng').click()
  expect(overflow.every((n) => n <= 0), `tràn ngang ${overflow}`)
  return 'không tràn ngang'
})

await step('Lưu làm mẫu, rồi mẫu xuất hiện trong bảng khối', async () => {
  await frame.locator('h2.dd-title').click()
  await btn('Lưu làm mẫu').click()
  await page.waitForTimeout(2000)
  await page.locator('.gjs-pn-btn.fa-th-large').click()
  await page.locator('.gjs-block').filter({ hasText: `Mẫu thử ${slug}` }).waitFor({ state: 'attached', timeout: 8000 })
  const before = await frame.locator('h2.dd-title').count()
  await drag(`Mẫu thử ${slug}`)
  const after = await frame.locator('h2.dd-title').count()
  expect(after === before + 1, `${before} -> ${after}`)
})

await step('Bản liên kết: sửa một, bản kia đổi theo', async () => {
  const before = await frame.locator('h2.dd-title').count()
  await frame.locator('h2.dd-title').first().click()
  await btn('Bản liên kết').click()
  await page.waitForTimeout(1000)
  expect((await frame.locator('h2.dd-title').count()) === before + 1, 'không thêm được bản sao')
  await frame.locator('h2.dd-title').first().dblclick()
  await page.waitForTimeout(500)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Ưu đãi mùa xuân')
  await frame.locator('[data-dd-chrome]').first().click({ position: { x: 5, y: 5 }, force: true })
  await btn('Lưu nháp').click()
  await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
  const same = await frame.locator('h2', { hasText: 'Ưu đãi mùa xuân' }).count()
  expect(same >= 2, `chỉ ${same} bản đổi`)
})

await step('Mở lại trang: còn đủ khối, bản dịch và liên kết', async () => {
  await page.reload()
  await btn('Lưu nháp').and(page.locator(':enabled')).waitFor({ timeout: 30000 })
  await page.waitForTimeout(2500)
  const saved = (await call(`/api/pages/${id}?draft=true&depth=0`, { token })).design
  expect(!saved.en, 'tự sinh bố cục EN riêng')
  expect(/data-en="Spring offer"/.test(saved.vi.html), 'mất bản dịch')
  expect(!/data-dd-chrome|class="hdr/.test(saved.vi.html), 'đầu/chân trang bị lưu vào bài')
  expect((await frame.locator('[data-dd="Hero"]').count()) === 1, 'mất khối video')
})

await step('Duyệt, đăng website, VI và EN đúng', async () => {
  await btn('Lưu & duyệt đăng').click()
  await page.getByRole('status').filter({ hasText: /duyệt đăng/ }).waitFor({ timeout: 30000 })
  const { releaseId } = await call('/api/releases/publish', { method: 'POST', token, json: {} })
  for (let i = 0; i < 120; i++) {
    const release = (await call('/api/releases/status', { token })).releases.find((r) => r.id === releaseId)
    if (release?.status === 'live') break
    expect(release?.status !== 'failed', `đăng lỗi: ${release?.error?.slice(0, 300)}`)
    await page.waitForTimeout(1000)
  }
  const site = await browser.newPage({ viewport: { width: 390, height: 844 } })
  site.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
  const seen = []
  for (const [url, words] of [[`${SITE}/${slug}/`, ['ưu đãi mùa xuân', 'đăng ký ngay']], [`${SITE}/en/${slug}/`, ['spring offer', 'sign up now']]]) {
    const res = await site.goto(url)
    expect(res.status() === 200, `${url} -> ${res.status()}`)
    const text = (await site.locator('body').innerText()).toLowerCase()
    for (const w of words) expect(text.includes(w), `${url}: thiếu "${w}"`)
    const html = await res.text()
    expect(!/grapesjs|gjs-|data-en=|data-dd-props/.test(html), `${url}: lẫn mã trình soạn`)
    expect((await site.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${url}: tràn ngang`)
    await site.screenshot({ path: path.join(out, `live-${seen.push(url)}.png`), fullPage: true })
  }
  await site.close()
})

await step('Cảnh báo khi tiếng Việt đã sửa sau khi dịch', async () => {
  await frame.locator('[data-dd="Hero"]').click({ position: { x: 20, y: 20 } })
  await page.locator('.gjs-pn-btn.fa-cog').click()
  await page.getByLabel('Chữ 1', { exact: true }).fill('Đăng ký hôm nay')
  await page.getByLabel('Chữ 1', { exact: true }).press('Tab')
  await page.waitForTimeout(800)
  await btn('Bản dịch EN').click()
  const dialog = page.getByRole('dialog', { name: 'Bản dịch tiếng Anh' })
  // The button just edited, and the two linked headings reworded in an earlier step.
  const flagged = await dialog.locator('small', { hasText: 'tiếng Việt đã sửa sau khi dịch' }).allInnerTexts()
  await btn('Huỷ').click()
  expect(flagged.some((t) => t.includes('Nút 1')) && flagged.length === 3, `đánh dấu: ${flagged}`)
  return `${flagged.length} dòng được đánh dấu`
})

await step('Cảnh báo link không dẫn tới trang nào, ngay khi lưu', async () => {
  await page.getByLabel('Link 1', { exact: true }).fill('/lien-he-khong-co')
  await page.getByLabel('Link 1', { exact: true }).press('Tab')
  await page.waitForTimeout(800)
  await btn('Lưu nháp').click()
  await page.getByText('có link không dẫn tới trang nào: /lien-he-khong-co').waitFor({ timeout: 30000 })
})

await step('Tìm dự án bằng cách gõ tên', async () => {
  await frame.locator('[data-dd="ProjectGrid"]').click({ position: { x: 20, y: 20 } })
  await page.locator('.gjs-pn-btn.fa-cog').click()
  const search = page.getByLabel('Tìm trong danh sách').first()
  const list = search.locator('xpath=..')
  const all = await list.locator('label:visible').count()
  await search.fill('jelly')
  const some = await list.locator('label:visible').count()
  expect(some > 0 && some < all, `${all} -> ${some}`)
  return `${all} còn ${some}`
})

await step('Tách bố cục EN riêng, rồi gộp lại', async () => {
  await btn('Tách bố cục EN').click()
  await page.waitForTimeout(2000)
  expect((await frame.locator('h2', { hasText: 'Spring offer' }).count()) >= 1, 'bản tách chưa có chữ Anh')
  await btn('Lưu nháp').click()
  await page.getByRole('status').filter({ hasText: /Đã lưu/ }).waitFor({ timeout: 30000 })
  const split = (await call(`/api/pages/${id}?draft=true&depth=0`, { token })).design
  expect(split.en?.html && !/data-en=/.test(split.en.html), 'chưa lưu bố cục EN riêng')
  await btn('Dùng chung bố cục').click()
  await page.waitForTimeout(2500)
  const merged = (await call(`/api/pages/${id}?draft=true&depth=0`, { token })).design
  expect(!merged.en, 'chưa gộp lại')
  expect(/data-en="Spring offer"/.test(merged.vi.html), 'mất bản dịch sau khi gộp')
})

writeFileSync(path.join(out, 'studio-m12.json'), JSON.stringify({ results, errors }, null, 1))
console.log(`${results.filter((r) => r.ok).length}/${results.length} đạt; lỗi JavaScript: ${errors.length}${errors.length ? ` ${errors.slice(0, 3).join(' | ')}` : ''}`)
await call(`/api/pages/${id}`, { method: 'DELETE', token })
for (const doc of (await call('/api/templates?limit=100&depth=0', { token })).docs) if (doc.name === `Mẫu thử ${slug}`) await call(`/api/templates/${doc.id}`, { method: 'DELETE', token })
await browser.close()
