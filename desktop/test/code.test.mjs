// The activation screen in the real window. GitHub and the Keychain are pretended; nothing leaves this machine.
//   DD_TEST_APP     a packaged app to test instead of the sources
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { _electron } from 'playwright'

import { sh, sleep, world } from './helpers.mjs'

const w = world()
const data = path.join(w.dir, 'may')
const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const packed = process.env.DD_TEST_APP
const FAKE = 'https://github.com/khong-co-that/c.git'
let app
let page

before(async () => {
  mkdirSync(data, { recursive: true })
  writeFileSync(path.join(data, 'ports.json'), JSON.stringify({ cms: 47831, site: 47832, preview: 47833, db: 47834 }))
  writeFileSync(path.join(w.dir, 'c.json'), JSON.stringify({ ...w.config, contentRemote: FAKE, pagesRemote: 'https://github.com/khong-co-that/p.git' }))
  // Git turns the pretended address into the folder next door; the proxy leads nowhere, in case it ever does not.
  writeFileSync(path.join(w.dir, 'map.cfg'), `[url "${w.config.contentRemote}"]\n\tinsteadOf = ${FAKE}\n[http]\n\tproxy = http://127.0.0.1:9\n`)
  const env = { ...process.env, DD_APP_DATA: data, DD_APP_CONFIG: path.join(w.dir, 'c.json'), GIT_CONFIG_PARAMETERS: `'include.path'='${path.join(w.dir, 'map.cfg')}'`, https_proxy: 'http://127.0.0.1:9' }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch(packed ? { executablePath: path.join(packed, 'Contents/MacOS/DeeDee Studio'), args: [], env } : { args: [desktop], env, executablePath: path.join(desktop, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron') })
  await app.evaluate(({ dialog, safeStorage }) => {
    globalThis.said = []
    const reply = (args) => {
      const options = args.at(-1)
      globalThis.said.push(options.message)
      const at = (options.buttons ?? []).indexOf('Đổi mã')
      return at >= 0 ? at : (options.cancelId ?? 0)
    }
    dialog.showMessageBox = async (...args) => ({ response: reply(args) })
    dialog.showMessageBoxSync = (...args) => reply(args)
    dialog.showErrorBox = (head, text) => globalThis.said.push(`${head}: ${text}`)
    safeStorage.isAsyncEncryptionAvailable = async () => true
    safeStorage.encryptStringAsync = async (text) => Buffer.from(`x${text}`)
    safeStorage.decryptStringAsync = async (bytes) => ({ result: String(bytes).slice(1) })
    globalThis.lag = 0
    const real = globalThis.fetch
    globalThis.fetch = async (url, ...rest) => {
      if (!String(url).startsWith('https://github.com/')) return real(url, ...rest)
      await new Promise((done) => setTimeout(done, globalThis.lag))
      return { status: 200, body: null }
    }
  })
  app.context().on('dialog', (box) => void box.dismiss().catch(() => {}))
  page = await app.firstWindow()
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

const home = () => page.getByRole('heading', { name: 'Đăng website' }).waitFor({ timeout: 90_000 })
const said = () => app.evaluate(() => globalThis.said.splice(0))
const menu = (label) =>
  app.evaluate(({ Menu }, text) => {
    for (const top of Menu.getApplicationMenu().items) for (const item of top.submenu.items) if (item.label === text) item.click()
  }, label)
const enter = async (code) => {
  await page.getByLabel('Mã kích hoạt').fill(code)
  await page.getByRole('button', { name: 'Bắt đầu' }).click()
}
const keep = () => page.getByRole('button', { name: 'Giữ mã đang dùng' })
const stored = () => readFileSync(path.join(data, 'activation.bin'), 'utf8').slice(1)
const OLD = `github_pat_${'A'.repeat(24)}`
const NEW = `github_pat_${'B'.repeat(24)}`

test('lần đầu: nhập mã rồi vào thẳng trang quản trị', async () => {
  await enter(OLD)
  await home()
  assert.equal(stored(), OLD)
})

test('đang kiểm mã mới mà chọn giữ mã cũ: app không mở lại giữa chừng, mã cũ còn nguyên', async () => {
  await menu('Đổi mã kích hoạt…')
  await keep().waitFor()
  await app.evaluate(() => void (globalThis.lag = 2000))
  await enter(NEW)
  await sleep(300)
  await keep().click()
  await home()
  await page.evaluate(() => (window.marker = true))
  await said()
  await sleep(7000)
  assert.equal(await page.evaluate(() => window.marker), true)
  assert.equal(stored(), OLD)
  await menu('Cất nội dung ngay')
  for (let i = 0; i < 100 && !(await app.evaluate(() => globalThis.said.length)); i++) await sleep(200)
  assert.deepEqual(await said(), ['Đã cất toàn bộ nội dung lên kho an toàn.'])
})

test('một phần chết khi đang ở màn hình nhập mã: giữ mã cũ thì app tự mở lại', async () => {
  await menu('Đổi mã kích hoạt…')
  await keep().waitFor()
  const { cms } = JSON.parse(readFileSync(path.join(data, 'ports.json'), 'utf8'))
  process.kill(Number(sh('lsof', '-nPt', `-iTCP:${cms}`, '-sTCP:LISTEN')), 'SIGKILL')
  await sleep(1000)
  await keep().click()
  await home()
  assert.deepEqual(await said(), ['Đổi mã kích hoạt?'])
})

test('mã mới được nhận: thay mã cũ, app mở lại với mã mới', async () => {
  await app.evaluate(() => void (globalThis.lag = 0))
  await menu('Đổi mã kích hoạt…')
  await keep().waitFor()
  await enter(NEW)
  await home()
  assert.equal(stored(), NEW)
  const ended = new Promise((done) => app.process().once('exit', done))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {})
  await ended
})
