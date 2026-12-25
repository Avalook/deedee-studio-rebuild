// What people run into with the window: menu items, unsaved work, a second window, another machine that was faster.
//   DD_TEST_APP     a packaged app to test instead of the sources
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { _electron } from 'playwright'

import { launch, listener, sh, sleep, world } from './helpers.mjs'

const w = world()
const store = path.join(w.dir, 'content.git')
const data = path.join(w.dir, 'may')
let app
let page

async function open(extra = {}) {
  mkdirSync(data, { recursive: true })
  // window.test.mjs runs at the same time and has the usual ports.
  if (!existsSync(path.join(data, 'ports.json'))) writeFileSync(path.join(data, 'ports.json'), JSON.stringify({ cms: 47821, site: 47822, preview: 47823, db: 47824 }))
  writeFileSync(path.join(w.dir, 'c.json'), JSON.stringify(w.config))
  const env = { ...process.env, DD_APP_DATA: data, DD_APP_CONFIG: path.join(w.dir, 'c.json'), ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch(launch(env))
  // Each box is answered by the button named in `choose`, else by the way out of it.
  await app.evaluate(({ dialog }) => {
    globalThis.said = []
    globalThis.choose = []
    const reply = (args) => {
      const options = args.at(-1)
      globalThis.said.push(options.message)
      const at = (options.buttons ?? []).findIndex((b) => globalThis.choose.includes(b))
      return at >= 0 ? at : (options.cancelId ?? 0)
    }
    dialog.showMessageBox = async (...args) => ({ response: reply(args) })
    dialog.showMessageBoxSync = (...args) => reply(args)
    dialog.showErrorBox = (head, text) => globalThis.said.push(`${head}: ${text}`)
  })
  page = await app.firstWindow()
  // The app answers "leave this page?" itself; Playwright would try as well and find nothing to answer.
  app.context().on('dialog', (box) => void box.dismiss().catch(() => {}))
  await home()
}
const home = () => page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 90_000 })
const said = () => app.evaluate(() => globalThis.said)
const forget = () => app.evaluate(() => void (globalThis.said = []))
const choose = (...names) => app.evaluate((_e, list) => void (globalThis.choose = list), names)
const menu = (id) => app.evaluate(({ Menu }, item) => Menu.getApplicationMenu().getMenuItemById(item).click(), id)
const until = async (what, check, ms = 40_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await check()) return
  assert.fail(`${what}. App đã nói: ${JSON.stringify(await said().catch(() => []))}`)
}
// Saving waits up to two minutes for a publish that is under way, so nobody can expect the answer sooner.
const heard = (text) => until(`không thấy báo "${text}"`, async () => (await said()).some((s) => s.includes(text)), 125_000)
const saved = (text) => sh('git', '-C', store, 'show', 'main:data/_posts_v_locales.jsonl').includes(text)
const write = (title, target = page) =>
  target.evaluate(async (name) => {
    const list = await fetch('/api/posts?limit=1&sort=slug&locale=vi&depth=0').then((r) => r.json())
    return fetch(`/api/posts/${list.docs[0].id}?locale=vi`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: name }) }).then((r) => r.status)
  }, title)
/** A page that asks before it is left, as the editors do when something is not saved. */
async function unsaved(target) {
  await target.evaluate(() => {
    window.keep = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', window.keep)
    window.marker = true
  })
  // Browsers ask only after the person has touched the page.
  await target.mouse.click(5, 5)
}
/** Another machine saves: a new commit on top of what is there. */
function elsewhere() {
  const env = ['-c', 'user.name=x', '-c', 'user.email=x@x']
  const commit = sh('git', '-C', store, ...env, 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'máy khác')
  sh('git', '-C', store, 'update-ref', 'refs/heads/main', commit)
}

before(() => open())
after(async () => {
  try {
    app.process().kill('SIGKILL')
    await sleep(500)
  } catch {
    /* already gone */
  }
  w.end()
})

test('Quay lại từ trang chính: không rơi về màn hình chờ', async () => {
  const url = page.url()
  await menu('back')
  await page.evaluate(() => history.back()).catch(() => {})
  await sleep(1000)
  assert.equal(page.url(), url)
  await home()
})

test('bấm cất khi đang đăng: chỉ báo đã cất khi thật sự đã cất', async () => {
  await forget()
  await page.evaluate(() => fetch('/api/releases/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }))
  await sleep(2500)
  assert.equal(await write('Viết trong lúc đăng'), 200)
  await menu('save')
  await heard('Đã cất toàn bộ')
  assert.ok(saved('Viết trong lúc đăng'))
})

test('một phần chết khi còn bài chưa lưu: trang còn nguyên, không hỏi gì, cất lại được', async () => {
  await forget()
  await unsaved(page)
  const { cms } = JSON.parse(readFileSync(path.join(data, 'ports.json'), 'utf8'))
  process.kill(listener(cms), 'SIGKILL')
  await sleep(1000)
  await until('không chạy lại', () => page.evaluate(() => fetch('/api/releases/status').then((r) => r.status === 200, () => false)))
  assert.equal(await page.evaluate(() => window.marker), true)
  assert.deepEqual(await said(), [])
  assert.equal(await write('Sau khi chạy lại'), 200)
  await sleep(500)
  await menu('save')
  await heard('Đã cất toàn bộ')
  assert.ok(saved('Sau khi chạy lại'))
  assert.match(readFileSync(path.join(data, 'logs/app.log'), 'utf8'), /admin dừng/)
})

test('thoát khi còn bài chưa lưu mà chọn Ở lại: app dùng tiếp được, kể cả từ cửa sổ thứ hai', async () => {
  await forget()
  await app.evaluate(({ app: a }) => a.quit())
  await heard('Có thay đổi chưa lưu')
  await sleep(1000)
  assert.equal(await page.evaluate(() => window.marker), true)
  await page.evaluate(() => window.removeEventListener('beforeunload', window.keep))
  const opened = app.waitForEvent('window')
  await page.evaluate(() => void window.open('/admin'))
  const second = await opened
  await second.getByRole('heading', { name: 'Đăng website' }).waitFor()
  await unsaved(second)
  await forget()
  await app.evaluate(({ app: a }) => a.quit())
  await heard('Có thay đổi chưa lưu')
  await sleep(1500)
  assert.ok(page.url().includes('/admin'), page.url())
  await second.evaluate(() => window.removeEventListener('beforeunload', window.keep))
  await second.close()
  await forget()
  await write('Vẫn dùng tiếp được')
  await menu('save')
  await heard('Đã cất toàn bộ')
  assert.ok(saved('Vẫn dùng tiếp được'))
})

test('lưu bản sao từ menu: có tệp ở chỗ đã chọn, chỗ không ghi được thì báo', async () => {
  const file = path.join(w.dir, 'bản sao.zip')
  const pick = (to) => app.evaluate(({ dialog }, filePath) => void (dialog.showSaveDialog = async () => ({ canceled: false, filePath })), to)
  await pick(file)
  await forget()
  await menu('copy')
  await heard('Đã lưu bản sao')
  assert.equal(readFileSync(file).subarray(0, 2).toString(), 'PK')
  await pick(path.join(w.dir, 'không có thư mục này', 'x.zip'))
  await menu('copy')
  await heard('Chưa lưu được bản sao')
})

test('lấy nội dung mới nhất từ menu: đóng trang, lấy, mở lại; còn bài chưa lưu thì hỏi', async () => {
  elsewhere()
  await unsaved(page)
  await choose('Lấy về')
  await forget()
  await menu('take')
  await heard('Có thay đổi chưa lưu')
  await sleep(500)
  assert.equal(await page.evaluate(() => window.marker), true)
  await choose('Lấy về', 'Rời trang')
  await menu('take')
  await until('chưa lấy xong', async () => page.url().includes('/admin') && !(await page.evaluate(() => window.marker).catch(() => true)))
  await home()
  assert.equal(sh('git', '-C', path.join(data, 'content'), 'rev-parse', 'HEAD'), sh('git', '-C', store, 'rev-parse', 'main'))
  await choose()
})

test('tự cất mà máy khác đã cất trước: phải báo, không im lặng; chọn xử lý thì xong', async () => {
  const ended = new Promise((done) => app.process().once('exit', done))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {})
  await ended
  await open({ DD_APP_SAVE_EVERY: '2000' })
  await write('Của máy này')
  elsewhere()
  await heard('Máy khác vừa cất nội dung mới hơn')
  const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())
  assert.match(title, /chưa cất/)
  await choose('Lấy về', 'Giữ bản của máy này')
  await menu('take')
  await heard('cùng sửa nội dung')
  await until('chưa cất bản đã chọn', () => saved('Của máy này'))
  await home()
  const end = new Promise((done) => app.process().once('exit', done))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {})
  await end
})
