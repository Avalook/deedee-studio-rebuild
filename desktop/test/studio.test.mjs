// The page builder and the entry editor, the way people use them: undo, paste, languages, pictures.
//   DD_TEST_APP     a packaged app to test instead of the sources
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { _electron } from 'playwright'

import { launch, sleep, world } from './helpers.mjs'

const w = world()
const data = path.join(w.dir, 'may')
let app
let page
let ids

const go = (to) => page.evaluate((url) => window.location.assign(url), to)
const frame = () => page.frameLocator('iframe.gjs-frame')
const until = async (what, check, ms = 10_000) => {
  let last
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if ((last = await check())) return last
  assert.fail(what)
}
/** Would leaving now ask about unsaved work? */
const unsaved = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
const undo = () => page.locator('[title*="Hoàn tác"]').first().click()
async function studio(id) {
  await go(`/admin/studio/${id}`)
  await page.waitForURL((url) => url.pathname.endsWith(`/studio/${id}`))
  await frame().locator('[data-dd]').first().waitFor({ timeout: 40_000 })
  await page.getByRole('button', { name: 'Lưu nháp' }).waitFor()
  await sleep(800)
}
const more = async (name) => {
  await page.locator('summary', { hasText: 'Thêm' }).click()
  if (name) await page.getByRole('button', { name, exact: true }).click()
}
const headerBox = () => page.locator('details select').first()

before(async () => {
  mkdirSync(data, { recursive: true })
  writeFileSync(path.join(data, 'ports.json'), JSON.stringify({ cms: 47831, site: 47832, preview: 47833, db: 47834 }))
  writeFileSync(path.join(w.dir, 'c.json'), JSON.stringify(w.config))
  const env = { ...process.env, DD_APP_DATA: data, DD_APP_CONFIG: path.join(w.dir, 'c.json') }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch(launch(env))
  await app.evaluate(({ dialog, BrowserWindow }) => {
    const leave = (args) => Math.max(0, (args.at(-1).buttons ?? []).findIndex((b) => /Rời/.test(b)))
    dialog.showMessageBox = async (...args) => ({ response: leave(args) })
    dialog.showMessageBoxSync = (...args) => leave(args)
    BrowserWindow.getAllWindows()[0].setSize(1440, 900)
  })
  page = await app.firstWindow()
  app.context().on('dialog', (box) => void box.accept().catch(() => {}))
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 90_000 })
  ids = await page.evaluate(async () => {
    const { docs } = await fetch('/api/pages?limit=100&depth=0&locale=vi').then((r) => r.json())
    return { home: docs.find((p) => p.kind === 'home').id, contact: docs.find((p) => p.slug === 'contact-long-form').id }
  })
})
after(async () => {
  try {
    app.process().kill('SIGKILL')
    await sleep(500)
  } catch {
    /* already gone */
  }
  w.end()
})

test('mở trang rồi đi: không hỏi chưa lưu; nền khung giống web', async () => {
  await studio(ids.home)
  assert.equal(await frame().locator('body').evaluate((b) => getComputedStyle(b).backgroundColor), 'rgba(0, 0, 0, 0)')
  assert.equal(await unsaved(), false)
})

test('đổi đầu trang rồi hoàn tác: ô chọn và khung cùng quay lại', async () => {
  await more()
  const old = await headerBox().inputValue()
  const other = await headerBox().locator('option').evaluateAll((all, now) => all.map((o) => o.value).find((v) => v !== now), old)
  const top = () => frame().locator('[data-dd-chrome]').first().evaluate((el) => el.outerHTML)
  const before = await top()
  await headerBox().selectOption(other)
  await until('khung chưa đổi đầu trang', async () => (await top()) !== before)
  await undo()
  await until('ô chọn chưa quay lại', async () => (await headerBox().inputValue()) === old)
  assert.equal(await top(), before)
})

test('hoàn tác hai lần liền: ô bên phải đúng với khung', async () => {
  await frame().locator('[data-dd] h1').first().click({ force: true })
  const title = page.locator('.gjs-trt-trait textarea').first()
  const item = page.getByLabel(/1$/).first()
  await item.waitFor()
  const [oldTitle, oldItem] = [await title.inputValue(), await item.inputValue()]
  await title.fill('Tiêu đề thử')
  await title.blur()
  await sleep(300)
  await item.fill('Mục thử')
  await item.blur()
  await sleep(300)
  await undo()
  await until('mục chưa quay lại', async () => (await item.inputValue()) === oldItem)
  await undo()
  await until('tiêu đề chưa quay lại', async () => (await title.inputValue()) === oldTitle)
  const words = await frame().locator('body').innerText()
  assert.ok(!words.includes('Mục thử') && !words.toLowerCase().includes('tiêu đề thử'))
})

test('dán từ Word: chỉ lấy chữ, đậm, nghiêng, link và xuống dòng', async () => {
  const id = await page.evaluate(async () => {
    const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
    const made = await post('/api/pages/editor-new', { title: 'Dán chữ', slug: 'dan-chu', engine: 'grapes' })
    const doc = await fetch(`/api/pages/${made.id}?depth=0&draft=true`).then((r) => r.json())
    await post(`/api/pages/${made.id}/design-save`, { locale: 'vi', project: {}, html: '<div class="dd-design"><p>Đoạn văn bản</p></div>', css: '', baseUpdatedAt: doc.updatedAt })
    return made.id
  })
  await go(`/admin/studio/${id}`)
  const box = frame().locator('p', { hasText: 'Đoạn văn bản' }).first()
  await box.waitFor({ timeout: 20_000 })
  await sleep(800)
  await box.scrollIntoViewIfNeeded()
  await box.dblclick()
  await frame().locator('[contenteditable=true]').waitFor()
  const html = await frame()
    .locator('[contenteditable=true]')
    .evaluate((el) => {
      const doc = el.ownerDocument
      doc.getSelection().selectAllChildren(el)
      const transfer = new DataTransfer()
      transfer.setData('text/html', '<html><head><style>p{color:red}</style></head><body><p class="MsoNormal" style="font-family:Times;color:red">Một <b>đậm</b></p><p><i>Hai</i> <a href="https://example.com/a">link</a> <a href="javascript:alert(1)">xấu</a></p></body></html>')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
      return el.innerHTML
    })
  assert.match(html, /Một/)
  assert.match(html, /<(strong|b)>đậm/)
  assert.match(html, /<(em|i)>Hai/)
  assert.match(html, /href="https:\/\/example\.com\/a"/)
  assert.ok(!/Times|red|Mso|javascript|<p|<style/.test(html), html)
})

test('phím lưu, rồi tách và gộp bố cục tiếng Anh: không mất phần tiếng Việt chưa lưu', async () => {
  await studio(ids.contact)
  await more('Tách bố cục EN')
  await page.getByText('Đang soạn bố cục riêng').waitFor()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s')
  await page.getByText('Đã lưu nháp.').waitFor()
  await page.getByRole('button', { name: 'VI', exact: true }).click()
  await sleep(1000)
  assert.equal(await unsaved(), false, 'đổi ngôn ngữ không phải là sửa')
  const count = () => frame().locator('[data-dd]').count()
  const all = await count()
  await frame().locator('[data-dd]').last().click({ force: true })
  await frame().locator('body').press('Backspace')
  await until('chưa xoá khối', async () => (await count()) === all - 1)
  await more('Dùng chung bố cục')
  await page.getByText('rồi mới dùng chung bố cục').waitFor()
  assert.equal(await count(), all - 1)
})

test('bài mới: không có ô đổi ngôn ngữ để lỡ xoá phần đang gõ', async () => {
  await go('/admin/collections/posts/create?locale=en')
  await page.waitForURL(/create\?locale=vi/)
  await page.locator('#field-title').fill('Đang gõ')
  await sleep(500)
  assert.equal(await page.locator('.app-header__localizer').isVisible(), false)
  assert.equal(await page.locator('#field-title').inputValue(), 'Đang gõ')
  await go('/admin/collections/posts')
  await page.locator('.app-header__localizer').waitFor()
})

test('video không vào được ô ảnh', async () => {
  const answer = await page.evaluate(async () => {
    const form = new FormData()
    const head = [0, 0, 0, 24, ...'ftypisom'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c))
    form.append('file', new Blob([new Uint8Array([...head, 0, 0, 2, 0, ...'isommp42'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c))), new Uint8Array(2000)], { type: 'video/mp4' }), 'thu.mp4')
    form.append('_payload', '{}')
    const video = (await fetch('/api/media', { method: 'POST', body: form }).then((r) => r.json())).doc
    const res = await fetch('/api/posts?locale=vi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Bìa là video', cover: video.id, _status: 'published' }) })
    return { kind: video.kind, status: res.status }
  })
  assert.deepEqual(answer, { kind: 'video', status: 400 })
})
