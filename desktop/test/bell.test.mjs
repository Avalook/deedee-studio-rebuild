// The bell: rings once when visitors really get the new copy, not before, and also when a publish went wrong.
//   DD_TEST_APP     a packaged app to test instead of the sources
//   DD_TEST_SHOTS   a folder for screenshots
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { _electron } from 'playwright'

import { onlineId, sleep, world } from './helpers.mjs'

const w = world()
const data = path.join(w.dir, 'may')
const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const packed = process.env.DD_TEST_APP
const shots = process.env.DD_TEST_SHOTS
// Stands in for GitHub Pages, which goes on showing the old copy for a while after a push.
let shown = null
const site = http.createServer((_req, res) => res.end(JSON.stringify({ id: shown })))
let app
let page

const rings = () => (readFileSync(path.join(data, 'logs/app.log'), { encoding: 'utf8', flag: 'a+' }).match(/chuông: .*/g) ?? []).map((l) => l.slice(8))
const until = async (what, check, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await check()) return
  assert.fail(`${what}. Chuông đã kêu: ${JSON.stringify(rings())}`)
}
const publish = () => page.evaluate(() => fetch('/api/releases/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status))
const idle = () => until('đăng mãi không xong', () => page.evaluate(() => fetch('/api/releases/status').then((r) => r.json()).then((s) => !s.busy)))
const shot = async (name) => {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: path.join(shots, `${name}.png`) })
}

before(async () => {
  await new Promise((done) => site.listen(0, '127.0.0.1', done))
  mkdirSync(data, { recursive: true })
  writeFileSync(path.join(data, 'ports.json'), JSON.stringify({ cms: 47841, site: 47842, preview: 47843, db: 47844 }))
  writeFileSync(path.join(w.dir, 'c.json'), JSON.stringify({ ...w.config, siteUrl: `http://127.0.0.1:${site.address().port}/deedee` }))
  const env = { ...process.env, DD_APP_DATA: data, DD_APP_CONFIG: path.join(w.dir, 'c.json') }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch(packed ? { executablePath: path.join(packed, 'Contents/MacOS/DeeDee Studio'), args: [], env } : { args: [desktop], env, executablePath: path.join(desktop, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron') })
  page = await app.firstWindow()
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 90_000 })
})
after(async () => {
  try {
    app.process().kill('SIGKILL')
    await sleep(500)
  } catch {
    /* already gone */
  }
  site.close()
  w.end()
})

test('đã gửi mà web chưa hiện: chuông chưa kêu', async () => {
  await page.getByRole('button', { name: 'Thông báo' }).waitFor()
  await sleep(6000)
  assert.equal(await publish(), 202)
  await idle()
  await sleep(12_000)
  assert.deepEqual(rings(), [])
  await page.getByText('Chuông sẽ báo khi web hiện bản mới').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Thông báo, có tin mới' }).count(), 0)
})

test('web hiện bản mới: chuông kêu một lần, báo ngay cả khi đang ở trang khác', async () => {
  await page.evaluate(() => window.location.assign('/admin/collections/posts'))
  await page.getByRole('button', { name: 'Thông báo' }).waitFor()
  shown = onlineId(w)
  await page.locator('[data-sonner-toast]', { hasText: 'Web đã hiện bản mới' }).waitFor({ timeout: 40_000 })
  await until('chuông không kêu', () => rings().length > 0)
  await page.getByRole('button', { name: 'Thông báo, có tin mới' }).click()
  await page.locator('#dd-bell-list').getByText('Web đã hiện bản mới').waitFor()
  await shot('7-chuong')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('button', { name: 'Thông báo, có tin mới' }).count(), 0)
  await page.reload()
  await page.getByRole('button', { name: 'Thông báo' }).waitFor()
  await sleep(11_000)
  assert.deepEqual(rings(), ['Web đã hiện bản mới'], 'không được kêu lại')
  assert.equal(await page.locator('[data-sonner-toast]').count(), 0)
})

test('trang chính chỉ rõ bài vừa sửa đang ở đâu: chờ đăng, nháp, trên web kèm link', async () => {
  const add = (name, state) =>
    page.evaluate(
      ([t, s]) =>
        fetch('/api/projects?locale=vi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: t, slug: t.toLowerCase().replaceAll(' ', '-'), category: 'game', _status: s }),
        }).then((r) => r.status),
      [name, state],
    )
  assert.equal(await add('Du an cho dang', 'published'), 201)
  assert.equal(await add('Du an nhap', 'draft'), 201)
  await page.evaluate(() => window.location.assign('/admin'))
  const row = (name) => page.locator('.dd-home__rows li', { hasText: name })
  await row('Du an cho dang').getByText('Chờ đăng').waitFor()
  await row('Du an cho dang').getByText('thẻ Game').waitFor()
  await row('Du an nhap').getByText('Nháp', { exact: true }).waitFor()
  await page.getByText('Có nội dung đã duyệt đang chờ đăng.').waitFor()
  assert.equal(await page.locator('.modular-dashboard').isVisible(), false)
  await shot('8-cho-dang')
  assert.equal(await publish(), 202)
  await idle()
  await row('Du an cho dang').getByText('Đang lên web').waitFor()
  shown = onlineId(w)
  const link = row('Du an cho dang').getByRole('link', { name: /Xem trên web/ })
  await link.waitFor({ timeout: 40_000 })
  assert.equal(await link.getAttribute('href'), `http://127.0.0.1:${site.address().port}/deedee/all-project/du-an-cho-dang`)
  await row('Du an nhap').getByText('Nháp', { exact: true }).waitFor()
  await until('chuông không kêu', () => rings().length > 1)
  await shot('9-tren-web')
})

test('đăng hỏng: cũng báo', async () => {
  const pages = path.join(w.dir, 'pages.git')
  renameSync(pages, `${pages}.away`)
  try {
    assert.equal(await publish(), 202)
    await page.locator('[data-sonner-toast]', { hasText: 'Chưa đăng được website' }).waitFor({ timeout: 90_000 })
    await until('chuông không kêu', () => rings().length > 2)
    assert.deepEqual(rings(), ['Web đã hiện bản mới', 'Web đã hiện bản mới', 'Chưa đăng được website'])
  } finally {
    renameSync(`${pages}.away`, pages)
  }
})
