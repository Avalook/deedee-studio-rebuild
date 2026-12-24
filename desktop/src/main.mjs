// DeeDee Studio: one window around the website's admin. It starts everything the admin needs, signs in by itself,
// keeps a safe copy of the content online, and puts the site online when "Đăng website" is pressed.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, session, shell } from 'electron'

import { checkToken, needsToken, tokenStore } from './access.mjs'
import { Engine } from './engine.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const ui = path.join(here, '../ui/index.html')
const SAVE_EVERY = 10 * 60 * 1000

app.setName('DeeDee Studio')
// Tests run a second, separate copy: own data folder, own pretend GitHub.
if (process.env.DD_APP_DATA) app.setPath('userData', process.env.DD_APP_DATA)
const config = JSON.parse(readFileSync(process.env.DD_APP_CONFIG || path.join(here, '../config.json'), 'utf8'))
const data = app.getPath('userData')
const resources = app.isPackaged ? path.join(process.resourcesPath, 'parts') : path.join(here, '../build')
const tokens = tokenStore(data, safeStorage)

let win
let engine
let phase = 'opening' // opening | asking | working | closing
let screen = { step: 'loading', text: 'Đang mở…' }
let restarts = []
let timer

if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

// ---- window --------------------------------------------------------------------------------------------------

const web = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
const isUi = (url) => url.startsWith(pathToFileURL(ui).href)
const isAdmin = (url) => Boolean(engine?.ports) && new URL(url).origin === engine.origin
const isPreview = (url) => Boolean(engine?.ports) && new URL(url).origin === engine.previewOrigin

function openOutside(url) {
  if (/^(https?|mailto|tel):/i.test(url)) void shell.openExternal(url)
}

function openPreview(url) {
  // Its own storage: a page under construction cannot reach the admin's sign-in.
  const preview = new BrowserWindow({ width: 1280, height: 860, title: 'Xem trước', webPreferences: { ...web, partition: 'preview' } })
  guard(preview)
  void preview.loadURL(url)
}

/** The admin stays in the app, the preview gets its own window, everything else opens in the person's browser. */
function guard(window) {
  const { webContents } = window
  webContents.setWindowOpenHandler(({ url }) => {
    if (isPreview(url)) openPreview(url)
    else if (isAdmin(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 1280, height: 860, webPreferences: web } }
    else openOutside(url)
    return { action: 'deny' }
  })
  webContents.on('did-create-window', guard)
  webContents.on('will-navigate', (event, url) => {
    if (isUi(url) || isAdmin(url)) return
    if (isPreview(url) && webContents.session !== session.defaultSession) return
    event.preventDefault()
    if (isPreview(url)) openPreview(url)
    else openOutside(url)
  })
  webContents.on('will-prevent-unload', (event) => {
    const leave = dialog.showMessageBoxSync(window, {
      type: 'question',
      message: 'Có thay đổi chưa lưu.',
      detail: 'Rời trang này bây giờ thì phần chưa lưu có thể mất.',
      buttons: ['Ở lại', 'Rời trang'],
      defaultId: 0,
      cancelId: 0,
    })
    if (leave === 1) event.preventDefault()
    else if (phase === 'closing') phase = 'working'
  })
  // Signed out, or the session ended: the app signs in again by itself. The admin changes pages with and without loading.
  let again = false
  const signIn = (url) => {
    if (again || !isAdmin(url) || !/^\/admin\/(login|logout|unauthorized)/.test(new URL(url).pathname)) return
    again = true
    openAdmin(window)
      .catch((error) => console.error(error))
      .finally(() => {
        again = false
      })
  }
  webContents.on('did-navigate', (_event, url) => signIn(url))
  webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => isMainFrame && signIn(url))
  webContents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') webContents.reload()
  })
}

function show(step, text, extra = {}) {
  screen = { step, text, ...extra }
  if (!win || win.isDestroyed()) return
  if (isUi(win.webContents.getURL())) win.webContents.send('screen', screen)
  else void win.loadFile(ui)
}

function createWindow() {
  win = new BrowserWindow({ width: 1440, height: 920, minWidth: 900, minHeight: 600, title: 'DeeDee Studio', backgroundColor: '#1b1333', webPreferences: { ...web, preload: path.join(here, 'preload.cjs') } })
  guard(win)
  win.on('close', (event) => {
    if (phase === 'done') return
    event.preventDefault()
    app.quit()
  })
  void win.loadFile(ui)
}

/** Only our own local page may talk to this process; the admin's pages may not. */
function handle(channel, work) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isUi(event.senderFrame?.url ?? '')) throw new Error('not allowed')
    return work(...args)
  })
}
handle('screen', () => screen)
handle('retry', () => void start())
handle('logs', () => void shell.openPath(path.join(data, 'logs')))
handle('activate', async (raw) => {
  const token = String(raw).trim()
  const problem = await checkToken(token, config)
  if (problem) return problem
  try {
    await tokens.write(token)
  } catch (error) {
    return error.message
  }
  void start()
  return null
})

// ---- work ----------------------------------------------------------------------------------------------------

const explain = (error) => (error?.message ?? String(error)).split('\n')[0]

async function openAdmin(window = win, page = '/admin') {
  const res = await session.defaultSession.fetch(`${engine.origin}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'app@deedee.local', password: engine.password }),
    credentials: 'include',
  })
  if (!res.ok) throw new Error('Không tự đăng nhập được vào trang quản trị.')
  await window.loadURL(engine.origin + page)
}

let starting = false
async function start() {
  if (starting || phase === 'closing') return
  starting = true
  phase = 'opening'
  try {
    show('loading', 'Đang mở…')
    const token = needsToken(config) ? await tokens.read() : undefined
    if (needsToken(config) && !token) {
      phase = 'asking'
      show('activate', '')
      return
    }
    await engine?.stop()
    engine = new Engine({ resources, data, config, token, onStatus: (text) => show('loading', text) })
    engine.onCrash = onCrash
    await engine.start()
    await getContent()
    phase = 'working'
    await openAdmin()
    clearInterval(timer)
    timer = setInterval(() => void save({ quiet: true }), SAVE_EVERY)
  } catch (error) {
    console.error(error)
    phase = 'opening'
    show('problem', explain(error), { denied: error?.kind === 'denied' })
  } finally {
    starting = false
  }
}

/** Newest content first. Offline is fine, except on a Mac that has nothing yet. */
async function getContent() {
  show('loading', 'Đang xem có nội dung mới không…')
  const empty = await engine.isEmpty()
  let state
  try {
    if (empty) show('loading', 'Đang tải nội dung về máy. Lần đầu mất vài phút…')
    state = await engine.compare()
  } catch (error) {
    if (empty || error?.kind === 'denied') throw error
    void dialog.showMessageBox(win, {
      type: 'info',
      message: 'Đang làm việc không có mạng.',
      detail: `${explain(error)}\n\nBạn vẫn viết và sửa bình thường. Khi có mạng lại, app tự cất nội dung và bạn đăng website được.`,
    })
    return
  }
  if (state === 'nothing') throw new Error('Kho nội dung trên mạng đang trống. Báo người quản lý website.')
  if (state === 'first' || state === 'behind') {
    show('loading', state === 'first' ? 'Đang xếp nội dung vào máy…' : 'Đang lấy nội dung mới từ máy khác…')
    await engine.take()
  } else if (state === 'conflict') await askConflict()
}

async function askConflict() {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: 'Máy này và một máy khác cùng sửa nội dung.',
    detail: 'Chọn bản muốn dùng tiếp. Bản còn lại vẫn được giữ trong kho để lấy lại khi cần.',
    buttons: ['Dùng bản của máy khác', 'Giữ bản của máy này', 'Để sau'],
    defaultId: 0,
    cancelId: 2,
  })
  if (response === 0) await engine.take()
  if (response === 1) await engine.keepMine()
  return response !== 2
}

let saving = null
/** Keeps a safe copy of everything online. Resolves with null, or with what went wrong. */
function save({ quiet = false } = {}) {
  saving ??= engine
    .save()
    .then(
      () => null,
      (error) => (error.code === 'LOCKED' ? null : error),
    )
    .finally(() => {
      saving = null
    })
  return saving.then((error) => {
    if (!quiet && !error) void dialog.showMessageBox(win, { type: 'info', message: 'Đã cất toàn bộ nội dung lên kho an toàn.' })
    if (!quiet && error) dialog.showErrorBox('Chưa cất được nội dung', `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này.`)
    return error
  })
}

async function takeNewest() {
  if (phase !== 'working') return
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    message: 'Lấy nội dung mới nhất về máy này?',
    detail: 'Hãy lưu trang đang sửa trước. App sẽ mở lại trang quản trị sau khi lấy xong.',
    buttons: ['Lấy về', 'Bỏ qua'],
    defaultId: 0,
    cancelId: 1,
  })
  if (response) return
  try {
    const state = await engine.compare()
    if (state === 'behind') await engine.take()
    else if (state === 'conflict') {
      if (!(await askConflict())) return
    } else {
      void dialog.showMessageBox(win, { type: 'info', message: 'Máy này đã có nội dung mới nhất.' })
      return
    }
    await openAdmin()
  } catch (error) {
    dialog.showErrorBox('Chưa lấy được nội dung', error.code === 'LOCKED' ? 'Đang đăng website. Đợi xong rồi thử lại.' : `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này.`)
  }
}

async function changeToken() {
  if (!needsToken(config)) return
  const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'Đổi mã kích hoạt?', detail: 'App sẽ hỏi mã mới. Nội dung trên máy giữ nguyên.', buttons: ['Đổi mã', 'Bỏ qua'], cancelId: 1 })
  if (response) return
  await tokens.clear()
  await start()
}

/** A part stopped by itself: start again, but not for ever. */
function onCrash(name, code) {
  console.error(`${name} dừng (${code})`)
  if (phase !== 'working') return
  restarts = [...restarts.filter((t) => Date.now() - t < 5 * 60 * 1000), Date.now()]
  if (restarts.length > 3) {
    phase = 'opening'
    show('problem', 'Một phần của app dừng nhiều lần. Nội dung đã lưu vẫn còn trên máy.')
    return
  }
  void start()
}

// ---- leaving -------------------------------------------------------------------------------------------------

const publishing = async () => {
  try {
    const res = await session.defaultSession.fetch(`${engine.origin}/api/releases/status`, { credentials: 'include', signal: AbortSignal.timeout(5000) })
    return Boolean((await res.json()).busy)
  } catch {
    return false
  }
}

async function leave() {
  if (phase === 'closing' || phase === 'done') return
  const wasWorking = phase === 'working'
  if (wasWorking && (await publishing())) {
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'Website đang được đăng.', detail: 'Đợi vài giây cho xong rồi hãy thoát. Thoát ngay thì website giữ bản cũ.', buttons: ['Đợi', 'Thoát ngay'], defaultId: 0, cancelId: 0 })
    if (response === 0) return
  }
  phase = 'closing'
  for (const other of BrowserWindow.getAllWindows()) if (other !== win) other.close()
  if (wasWorking) {
    // Leaves the page the normal way, so that unsaved work is asked about.
    await win.loadFile(ui).catch(() => {})
    if (phase !== 'closing') return
    show('loading', 'Đang cất nội dung trước khi thoát…')
    let late
    const error = await Promise.race([save({ quiet: true }), new Promise((done) => (late = setTimeout(done, 90_000, new Error('Mạng quá chậm.'))))])
    clearTimeout(late)
    if (error) {
      await dialog.showMessageBox(win, { type: 'info', message: 'Chưa cất được nội dung lên mạng.', detail: `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này. Lần mở app tới sẽ cất tiếp.`, buttons: ['Thoát'] })
    }
  }
  await engine?.stop().catch(() => {})
  phase = 'done'
  app.exit(0)
}
app.on('before-quit', (event) => {
  if (phase === 'done') return
  event.preventDefault()
  void leave()
})
app.on('window-all-closed', () => app.quit())

// ---- menu ----------------------------------------------------------------------------------------------------

const working = (work) => () => {
  if (phase === 'working') void work()
}
const menu = () =>
  Menu.buildFromTemplate([
    {
      label: 'DeeDee Studio',
      submenu: [
        { role: 'about', label: 'Về DeeDee Studio' },
        { type: 'separator' },
        { id: 'save', label: 'Cất nội dung ngay', click: working(() => save()) },
        { id: 'take', label: 'Lấy nội dung mới nhất…', click: working(takeNewest) },
        { type: 'separator' },
        { label: 'Đổi mã kích hoạt…', click: () => void changeToken() },
        { label: 'Mở thư mục nhật ký', click: () => void shell.openPath(path.join(data, 'logs')) },
        { type: 'separator' },
        { role: 'hide', label: 'Ẩn DeeDee Studio' },
        { role: 'quit', label: 'Thoát DeeDee Studio' },
      ],
    },
    {
      label: 'Sửa',
      submenu: [
        { role: 'undo', label: 'Hoàn tác' },
        { role: 'redo', label: 'Làm lại' },
        { type: 'separator' },
        { role: 'cut', label: 'Cắt' },
        { role: 'copy', label: 'Chép' },
        { role: 'paste', label: 'Dán' },
        { role: 'pasteAndMatchStyle', label: 'Dán chữ thường' },
        { role: 'selectAll', label: 'Chọn tất cả' },
      ],
    },
    {
      label: 'Xem',
      submenu: [
        { label: 'Trang chính của quản trị', accelerator: 'CmdOrCtrl+Shift+H', click: working(() => win.loadURL(`${engine.origin}/admin`)) },
        { label: 'Quay lại', accelerator: 'CmdOrCtrl+[', click: () => BrowserWindow.getFocusedWindow()?.webContents.navigationHistory.goBack() },
        { role: 'reload', label: 'Tải lại' },
        { type: 'separator' },
        { role: 'zoomIn', label: 'Phóng to' },
        { role: 'zoomOut', label: 'Thu nhỏ' },
        { role: 'resetZoom', label: 'Cỡ gốc' },
        { role: 'togglefullscreen', label: 'Toàn màn hình' },
        { type: 'separator' },
        { label: 'Mở website trong trình duyệt', click: () => openOutside(`${config.siteUrl}/`) },
      ],
    },
    { label: 'Cửa sổ', submenu: [{ role: 'minimize', label: 'Thu xuống' }, { role: 'close', label: 'Đóng cửa sổ' }] },
  ])

process.on('uncaughtException', (error) => console.error(error))
process.on('unhandledRejection', (error) => console.error(error))

void app.whenReady().then(() => {
  // Text can be copied and videos can fill the screen; camera, microphone, location and the rest stay off.
  for (const s of [session.defaultSession, session.fromPartition('preview')]) {
    s.setPermissionRequestHandler((_contents, permission, answer) => answer(['clipboard-sanitized-write', 'fullscreen'].includes(permission)))
  }
  Menu.setApplicationMenu(menu())
  createWindow()
  void start()
})
