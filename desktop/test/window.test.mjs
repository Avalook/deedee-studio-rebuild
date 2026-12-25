// The real app with its window, clicked through like a person would. Pretend GitHub, own data folder.
//   DD_TEST_APP     a packaged app to test instead of the sources, e.g. ".../DeeDee Studio.app"
//   DD_TEST_SHOTS   a folder for screenshots
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { _electron } from 'playwright'

import { launch, listener, online, onlineId, running, sh, sleep, world } from './helpers.mjs'

const w = world()
const shots = process.env.DD_TEST_SHOTS
const title = `Trang app ${Date.now().toString(36)}`
let app
let page
const problems = []

const shot = async (name) => {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: path.join(shots, `${name}.png`) })
}
/** Opens the app and waits for the admin. */
async function open(name, config = w.config, again = false) {
  const data = path.join(w.dir, name)
  mkdirSync(data, { recursive: true })
  const file = path.join(w.dir, `${name}.json`)
  writeFileSync(file, JSON.stringify(config))
  const env = { ...process.env, DD_APP_DATA: data, DD_APP_CONFIG: file }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch(launch(env))
  for (const stream of [app.process().stdout, app.process().stderr]) stream.on('data', (d) => process.stdout.write(`   [app] ${d}`))
  try {
    await prepare()
  } catch (error) {
    // Nobody would close it any more.
    console.log(`   không mở được ${name}: ${error.message}`)
    await sleep(5000)
    const log = readFileSync(path.join(data, 'logs/app.log'), { encoding: 'utf8', flag: 'a+' })
    console.log(`   app.log:\n${log.split('\n').slice(-12).join('\n')}`)
    app.process().kill('SIGKILL')
    await sleep(1000)
    // Playwright on Windows can lose a window that changes its page while it is being attached. The app writes
    // "trang dừng" when a page really dies, and then this is a failure of the app.
    if (again || !/Target crashed/.test(error.message) || /trang dừng/.test(log)) throw error
    await open(name, config, true)
  }
}
async function prepare() {
  // Boxes of the system cannot be clicked from here: remember what they said and answer with the prepared choice.
  await app.evaluate(({ dialog }) => {
    globalThis.said = []
    globalThis.answer = 0
    const reply = (args) => {
      const options = args.at(-1)
      globalThis.said.push(options.message)
      return globalThis.answer
    }
    dialog.showMessageBox = async (...args) => ({ response: reply(args) })
    dialog.showMessageBoxSync = (...args) => reply(args)
    dialog.showErrorBox = (head, text) => globalThis.said.push(`${head}: ${text}`)
  })
  page = await app.firstWindow()
  page.on('pageerror', (e) => problems.push(e.message))
  await page.context().addInitScript(() => {
    window.confirm = () => true
  })
}
const said = () => app.evaluate(() => globalThis.said)
const answer = (n) => app.evaluate((_e, value) => (globalThis.answer = value), n)
async function quit() {
  const ended = new Promise((done) => app.process().once('exit', done))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {})
  await Promise.race([ended, sleep(60_000).then(() => Promise.reject(new Error('app không thoát')))])
}

before(async () => {
  await open('may-1')
})
after(async () => {
  // Normally it has ended by now; this is for a test that failed halfway.
  try {
    app.process().kill('SIGKILL')
    await sleep(500)
  } catch {
    /* already gone */
  }
  w.end()
})

test('mở app: tự tải nội dung, tự đăng nhập, vào thẳng trang quản trị', async () => {
  await page.getByRole('heading', { name: 'DeeDee Studio' }).waitFor()
  await shot('1-dang-mo')
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 90_000 })
  await page.getByRole('link', { name: 'Trang chủ' }).first().waitFor()
  await shot('2-quan-tri')
  const text = await page.locator('body').innerText()
  assert.ok(!text.includes('Khách liên hệ'))
  assert.ok(!text.includes('Người dùng'))
  assert.equal(await page.evaluate(() => typeof window.deedee), 'undefined')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
})

test('hướng dẫn: mở từ menu, đổi được hai chế độ, nhớ chế độ, link nào cũng tới nơi', async () => {
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('guide').click())
  await page.getByRole('heading', { name: 'Hướng dẫn', exact: true }).waitFor()
  assert.equal(await page.locator('.dd-guide section').count(), 5)
  await shot('10-huong-dan-co-ban')
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click()
  await page.getByRole('heading', { name: 'Trình kéo thả' }).waitFor()
  await shot('11-huong-dan-chi-tiet')
  await page.reload()
  await page.getByRole('heading', { name: 'Trình kéo thả' }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Khách liên hệ' }).count(), 0, 'app không có mục này')
  const links = await page.locator('.dd-guide a').evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute('href')))])
  assert.ok(links.length > 15)
  for (const href of links) {
    if (href.startsWith('#')) assert.equal(await page.locator(`[id="${href.slice(1)}"]`).count(), 1, href)
    else assert.equal(await page.evaluate((url) => fetch(url).then((r) => r.status), href), 200, href)
  }
  // The guide names these buttons.
  const id = await page.evaluate(() => fetch('/api/projects?limit=1&depth=0&where[_status][equals]=published').then((r) => r.json()).then((r) => r.docs[0].id))
  await page.evaluate((to) => window.location.assign(`/admin/collections/projects/${to}`), id)
  await page.getByRole('button', { name: 'Duyệt để đăng' }).waitFor()
  await page.locator('.doc-controls__popup button').first().click()
  await page.getByText('Bỏ duyệt', { exact: true }).first().waitFor()
  await shot('12-bai')
  await page.evaluate(() => window.location.assign('/admin'))
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor()
})

test('tạo trang mới: hỏi tên, mở bảng dựng trang, thêm chữ, lưu và duyệt', async () => {
  await page.getByRole('button', { name: 'Tạo trang mới' }).click()
  await page.getByRole('textbox', { name: 'Tên trang mới' }).fill(title)
  await shot('3-hoi-ten')
  await page.getByRole('button', { name: 'Đồng ý' }).click()
  await page.waitForURL(/\/admin\/studio\//, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Lưu nháp' }).waitFor({ timeout: 30_000 })
  await page.frameLocator('iframe.gjs-frame').locator('body').waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.gjs-block').length > 10)
  await page.locator('.gjs-block').first().click()
  await sleep(800)
  await shot('4-dung-trang')
  await page.getByRole('button', { name: 'Lưu & duyệt đăng' }).click()
  await page.getByText(/Đã (lưu|duyệt)/).first().waitFor({ timeout: 20_000 })
})

test('đăng website bằng nút, thấy báo đã gửi', async () => {
  await page.evaluate(() => window.location.assign('/admin'))
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor()
  await page.getByRole('button', { name: /^Đăng website/ }).click()
  const state = page.locator('.dd-home__status')
  await state.getByText('Đang chuẩn bị và gửi lên mạng…').waitFor()
  await state.getByText('Đã gửi lên mạng.').waitFor({ timeout: 180_000 })
  await shot('5-da-dang')
  const slug = title.toLowerCase().replaceAll(' ', '-')
  assert.ok(online(w, `${slug}/index.html`), 'trang mới có trên web')
  assert.ok(onlineId(w))
})

test('mã JavaScript lạ trong trang không ra được khỏi cửa sổ', async () => {
  const before = app.windows().length
  await app.evaluate(({ shell }) => {
    globalThis.outside = []
    shell.openExternal = async (url) => void globalThis.outside.push(url)
  })
  await page.evaluate(() => {
    window.open('https://example.com/a')
    window.open('file:///etc/passwd')
    window.location.href = 'https://example.com/b'
  })
  await sleep(800)
  assert.ok(page.url().includes('/admin'))
  assert.equal(app.windows().length, before)
  assert.deepEqual(await app.evaluate(() => globalThis.outside), ['https://example.com/a', 'https://example.com/b'])
})

test('đăng xuất hay hết phiên: app tự vào lại', async () => {
  await page.evaluate(() => fetch('/api/users/logout', { method: 'POST' }))
  await page.goto(`${new URL(page.url()).origin}/admin/collections/posts`).catch(() => {})
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 15_000 }).catch((e) => Promise.reject(new Error(`đang ở ${page.url()}\n${e.message}`)))
})

test('một phần của app chết: tự mở lại', async () => {
  const data = path.join(w.dir, 'may-1')
  const { cms } = JSON.parse(readFileSync(path.join(data, 'ports.json'), 'utf8'))
  await page.evaluate(() => (window.stillHere = true))
  process.kill(listener(cms), 'SIGKILL')
  await sleep(1000)
  for (let i = 0; i < 100 && (await page.evaluate(() => fetch('/api/releases/status').then((r) => r.status, () => 0))) !== 200; i++) await sleep(200)
  assert.equal(await page.evaluate(() => fetch('/api/releases/status').then((r) => r.status)), 200, 'vẫn đăng nhập')
  assert.equal(await page.evaluate(() => window.stillHere), true, 'trang đang mở phải còn nguyên')
})

test('thoát: cất nội dung, không để lại chương trình chạy ngầm', async () => {
  const data = path.join(w.dir, 'may-1')
  const head = () => sh('git', '-C', path.join(w.dir, 'content.git'), 'rev-parse', 'main')
  const before = head()
  await page.evaluate(async (name) => {
    const list = await fetch('/api/posts?limit=1&locale=vi&depth=0').then((r) => r.json())
    await fetch(`/api/posts/${list.docs[0].id}?locale=vi`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: name }) })
  }, `${title} khi thoát`)
  await quit()
  assert.notEqual(head(), before)
  assert.ok(sh('git', '-C', path.join(w.dir, 'content.git'), 'show', 'main:data/_posts_v_locales.jsonl').includes(`${title} khi thoát`), 'bản nháp vừa viết phải nằm trong kho')
  await sleep(500)
  assert.equal(running(data), '')
})

test('mở lại khi mất mạng: báo rồi vẫn làm việc được, thoát được', async () => {
  await open('may-1', { ...w.config, contentRemote: 'https://127.0.0.1:9/c.git', pagesRemote: 'https://127.0.0.1:9/p.git' })
  const started = Date.now()
  await page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 40_000 })
  console.log(`   mở lại sau ${Date.now() - started} ms`)
  assert.ok((await said()).some((s) => /không có mạng/.test(s)))
  await quit()
})

test('chưa có mã kích hoạt: hỏi mã, mã sai thì nói rõ', async () => {
  await open('may-3', { ...w.config, contentRemote: 'https://github.com/deedee-khong-co-that/x.git', pagesRemote: 'https://github.com/deedee-khong-co-that/y.git' })
  await page.getByRole('heading', { name: 'Nhập mã kích hoạt' }).waitFor()
  await page.getByLabel('Mã kích hoạt').fill('abc')
  await page.getByRole('button', { name: 'Bắt đầu' }).click()
  await page.getByText('Mã này không đúng dạng').waitFor()
  await shot('6-ma-kich-hoat')
  await answer(0)
  await quit()
})

test('không có lỗi JavaScript nào trong lúc dùng', () => assert.deepEqual(problems, []))
