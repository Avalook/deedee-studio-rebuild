// DeeDee Studio: one window around the website's admin. It starts everything the admin needs, signs in by itself,
// keeps a safe copy of the content online, and puts the site online when "Đăng website" is pressed.
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, safeStorage, session, shell } from 'electron'

import { checkToken, needsToken, tokenStore } from './access.mjs'
import { Engine } from './engine.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const ui = path.join(here, '../ui/index.html')

const MAC = process.platform === 'darwin'

app.setName('DeeDee Studio')
// Without it Windows shows no notifications. The same as in the shortcut that the installer makes.
if (process.platform === 'win32') app.setAppUserModelId('net.deedeestudio.studio')
// Tests run a second, separate copy: own data folder, own pretend GitHub, less patience.
if (process.env.DD_APP_DATA) app.setPath('userData', process.env.DD_APP_DATA)
const SAVE_EVERY = Number(process.env.DD_APP_SAVE_EVERY) || 10 * 60 * 1000
const config = JSON.parse(readFileSync(process.env.DD_APP_CONFIG || path.join(here, '../config.json'), 'utf8'))
const data = app.getPath('userData')
const logs = path.join(data, 'logs')
const resources = app.isPackaged ? path.join(process.resourcesPath, 'parts') : path.join(here, '../build')
const tokens = tokenStore(data, safeStorage)

let win
let engine
let phase = 'opening' // opening | asking | working | taking | problem | done
let ready = false // the content is on this Mac and the engine has run
let leaving = false
let opening = null // the start that is going on
let screen = { step: 'loading', text: 'Đang mở…' }
let asking = 0 // counts the questions for a code: an answer to an earlier one no longer matters
let broken = false // a part stopped while the app was waiting for a code
let restarts = []
let timer

/** What went wrong inside the app itself goes into logs/app.log, next to the logs of its parts. */
function note(...parts) {
  const text = parts.map((p) => (p instanceof Error ? [p.stack, p.detail].filter(Boolean).join('\n') : String(p))).join(' ')
  console.error(text)
  try {
    mkdirSync(logs, { recursive: true })
    const file = path.join(logs, 'app.log')
    appendFileSync(file, `${new Date().toISOString()} ${text}\n`)
    if (statSync(file).size > 2_000_000) renameSync(file, `${file}.old`)
  } catch {
    /* a full disk must not take the app down */
  }
}

if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

// ---- window --------------------------------------------------------------------------------------------------

const web = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
const isUi = (url) => url.startsWith(pathToFileURL(ui).href)
const originOf = (url) => (URL.canParse(url) ? new URL(url).origin : '')
const isAdmin = (url) => Boolean(engine?.ports) && originOf(url) === engine.origin
const isPreview = (url) => Boolean(engine?.ports) && originOf(url) === engine.previewOrigin

function openOutside(url) {
  if (/^(https?|mailto|tel):/i.test(url)) void shell.openExternal(url)
}

let preview
function openPreview(url) {
  // One window for every preview: a new one each time leaves a pile of old copies on the screen.
  if (preview && !preview.isDestroyed()) {
    if (preview.isMinimized()) preview.restore()
    preview.focus()
    return void preview.loadURL(url).catch(note)
  }
  // Its own storage: a page under construction cannot reach the admin's sign-in.
  preview = new BrowserWindow({ width: 1280, height: 860, title: 'Xem trước', webPreferences: { ...web, partition: 'preview' } })
  guard(preview)
  void preview.loadURL(url).catch(note)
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
    else window.emit('stay')
  })
  // Signed out, or the session ended: the app signs in again by itself. The admin changes pages with and without loading.
  let again = false
  const signIn = (url) => {
    if (again || !isAdmin(url) || !/^\/admin\/(login|logout|unauthorized)/.test(new URL(url).pathname)) return
    again = true
    openAdmin(window)
      .catch(note)
      .finally(() => {
        again = false
      })
  }
  webContents.on('did-navigate', (_event, url) => signIn(url))
  webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => isMainFrame && signIn(url))
  webContents.on('render-process-gone', (_event, details) => {
    note('trang dừng', details.reason)
    if (details.reason !== 'clean-exit') webContents.reload()
  })
}

function show(step, text, extra = {}) {
  screen = { step, text, ...extra }
  if (!win || win.isDestroyed()) return
  if (isUi(win.webContents.getURL())) win.webContents.send('screen', screen)
  else void win.loadFile(ui).catch(() => {})
}

/** Shown in the window's title, so that it stays visible without being in the way. */
function setNotice(text) {
  if (win && !win.isDestroyed()) win.setTitle(text ? `DeeDee Studio: ${text}` : 'DeeDee Studio')
}

function createWindow() {
  win = new BrowserWindow({ width: 1440, height: 920, minWidth: 900, minHeight: 600, title: 'DeeDee Studio', backgroundColor: '#1b1333', webPreferences: { ...web, preload: path.join(here, 'preload.cjs') } })
  guard(win)
  win.on('page-title-updated', (event) => event.preventDefault())
  win.on('close', (event) => {
    if (phase === 'done') return
    event.preventDefault()
    app.quit()
  })
  void win.loadFile(ui)
}

/** Resolves with false when the person chose to stay because of unsaved work. */
function agrees(window, go) {
  return new Promise((done) => {
    const stay = () => done(false)
    window.once('stay', stay)
    Promise.resolve()
      .then(go)
      .catch(() => {})
      .then(() => {
        window.removeListener('stay', stay)
        done(true)
      })
  })
}

/** Leaves every page the normal way, so that unsaved work is asked about, and ends on the app's own screen. */
async function leavePages(text) {
  for (const other of BrowserWindow.getAllWindows()) {
    if (other === win) continue
    const closed = await agrees(other, () => new Promise((done) => {
      other.once('closed', done)
      other.close()
    }))
    if (!closed) return false
  }
  screen = { step: 'loading', text }
  if (!isUi(win.webContents.getURL()) && !(await agrees(win, () => win.loadFile(ui)))) return false
  show('loading', text)
  return true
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
handle('logs', () => void shell.openPath(logs))
handle('newcode', () => askToken())
handle('cancel', () => {
  if (phase === 'asking' && ready) void backToWork()
})
handle('activate', async (raw) => {
  const token = String(raw).trim()
  const mine = ++asking
  const problem = await checkToken(token, config)
  // Meanwhile the person went back to work with the old code, or is leaving.
  if (mine !== asking || phase !== 'asking' || leaving) return null
  if (problem) return problem
  phase = 'opening'
  try {
    await tokens.write(token)
  } catch (error) {
    note(error)
    phase = 'asking'
    return error.message
  }
  void start()
  return null
})

// ---- work ----------------------------------------------------------------------------------------------------

function explain(error) {
  const text = error?.message || String(error?.code ?? error)
  if (/ENOSPC|No space left/.test(text)) return 'Ổ đĩa đã đầy. Xoá bớt tệp trên máy rồi thử lại.'
  // What the database, the browser or Node say when a part is gone.
  if (/database system|terminating connection|Connection terminated|ECONNRE|EPIPE|net::ERR|fetch failed|socket hang up/i.test(text)) return 'Một phần của app vừa dừng. Đợi vài giây cho app mở lại rồi thử lại.'
  return text.split('\n')[0]
}

async function signIn() {
  const res = await session.defaultSession.fetch(`${engine.origin}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'app@deedee.local', password: engine.password }),
    credentials: 'include',
  })
  if (!res.ok) throw new Error('Không tự đăng nhập được vào trang quản trị.')
}

async function openAdmin(window = win) {
  await signIn()
  await window.loadURL(`${engine.origin}/admin`)
}

async function backToWork() {
  // A part may have crashed in the meantime.
  if (opening) await opening
  if (phase === 'problem') return show('problem', 'Một phần của app chưa chạy lại được.')
  if (broken) return start()
  phase = 'working'
  try {
    await openAdmin()
  } catch (error) {
    fail(error)
  }
}

function fail(error) {
  note(error)
  phase = 'problem'
  show('problem', explain(error), { denied: error?.kind === 'denied' })
}

/** `background`: a part has crashed. The open page stays, with whatever is not saved in it. */
function start({ background = false } = {}) {
  if (leaving) return Promise.resolve()
  opening ??= run(background).finally(() => {
    opening = null
  })
  return opening
}

async function run(background) {
  const tell = (text) => {
    if (background) setNotice('đang mở lại một phần, đợi vài giây…')
    else if (!leaving) show('loading', text)
  }
  phase = 'opening'
  try {
    tell('Đang mở…')
    const token = needsToken(config) ? await tokens.read() : undefined
    if (needsToken(config) && !token) return askToken()
    const before = engine
    broken = false
    await before?.stop()
    engine = new Engine({ resources, data, config, token, keys: before?.keys, onStatus: tell })
    engine.onCrash = onCrash
    await engine.start()
    if (!background || !ready) await getContent()
    ready = true
    if (leaving) return
    phase = 'working'
    if (background && before?.origin === engine.origin && isAdmin(win.webContents.getURL())) {
      await signIn()
      // The page was being loaded while there was nobody to answer.
      if (pageMissing) await win.loadURL(win.webContents.getURL())
    } else await openAdmin()
    setNotice('')
    clearInterval(timer)
    timer = setInterval(() => void saveByItself(), SAVE_EVERY)
  } catch (error) {
    if (leaving) return note(error)
    if (!background) return fail(error)
    note(error)
    phase = 'problem'
    const { response } = await dialog.showMessageBox(win, { type: 'warning', message: 'Một phần của app chưa mở lại được.', detail: `${explain(error)}\n\nNội dung đã lưu vẫn còn trên máy. Trang đang mở chưa lưu được cho tới khi app chạy lại.`, buttons: ['Mở lại app', 'Để sau'], defaultId: 0, cancelId: 1 })
    if (response === 0) setTimeout(() => void start(), 0)
  }
}

let pageMissing = false
const watchPage = () => {
  // "Back" must not lead to the opening screen.
  win.webContents.on('did-navigate', (_event, url) => {
    const history = win.webContents.navigationHistory
    const at = history.getActiveIndex()
    if (isAdmin(url) && at > 0 && isUi(history.getEntryAtIndex(at - 1).url)) history.clear()
  })
  win.webContents.on('did-fail-load', (_event, code, _text, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) pageMissing = true
  })
  win.webContents.on('did-finish-load', () => {
    if (win.webContents.getURL().startsWith('http') || isUi(win.webContents.getURL())) pageMissing = false
  })
}

/** Newest content first. Without a network, or with a code that has run out, people still work; only a machine with nothing on it cannot. */
async function getContent() {
  show('loading', 'Đang xem có nội dung mới không…')
  const empty = await engine.isEmpty()
  let state
  try {
    if (empty) show('loading', 'Đang tải nội dung về máy. Lần đầu mất vài phút…')
    state = await engine.compare()
  } catch (error) {
    if (empty || leaving) throw error
    note(error)
    const denied = error?.kind === 'denied'
    void dialog.showMessageBox(win, {
      type: 'info',
      message: denied ? 'Mã kích hoạt không dùng được nữa.' : 'Đang làm việc không có mạng.',
      detail: denied
        ? 'Bạn vẫn viết và sửa bình thường trên máy này. Để cất nội dung và đăng website, xin mã mới rồi vào menu DeeDee Studio → Đổi mã kích hoạt.'
        : `${explain(error)}\n\nBạn vẫn viết và sửa bình thường. Khi có mạng lại, app tự cất nội dung và bạn đăng website được.`,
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
    detail: 'Chọn bản muốn dùng tiếp. Bản còn lại được cất riêng trong kho; cần lấy lại thì nhờ người quản lý website.',
    buttons: ['Dùng bản của máy khác', 'Giữ bản của máy này', 'Để sau'],
    defaultId: 2,
    cancelId: 2,
  })
  if (response === 0) await engine.take()
  if (response === 1) await engine.keepMine()
}

/**
 * Keeps a safe copy of everything online. Resolves with null, or with what went wrong.
 * `wait`: how long to stand in line behind a publish.
 */
async function save({ quiet = false, wait = 0 } = {}) {
  try {
    await engine.save(undefined, { wait })
  } catch (error) {
    // By itself the app simply tries again later. Somebody who asked for it has to know.
    if (error.code === 'LOCKED' && quiet && !wait) return null
    note(error)
    setNotice(`chưa cất được nội dung lên mạng (từ ${new Date().toLocaleTimeString('vi', { hour: '2-digit', minute: '2-digit' })})`)
    if (!quiet) dialog.showErrorBox('Chưa cất được nội dung', `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này.`)
    return error
  }
  setNotice('')
  if (!quiet) void dialog.showMessageBox(win, { type: 'info', message: 'Đã cất toàn bộ nội dung lên kho an toàn.' })
  return null
}

// ---- the bell ------------------------------------------------------------------------------------------------
// The admin's pages show the message. This part is for somebody who is looking at another program by then.

let heard // the publish that has been announced
let listening = false
let quietUntil = 0
let banner // kept, or a click on it would find nobody

function ring(title, body) {
  note('chuông:', title)
  // macOS shows banners only for apps signed with an Apple developer account, so the sound and the Dock do the work.
  if (Notification.isSupported()) {
    banner = new Notification({ title, body, silent: true })
    banner.on('failed', () => {})
    banner.on('click', () => {
      win.show()
      win.focus()
    })
    banner.show()
  }
  if (MAC) execFile('/usr/bin/afplay', ['/System/Library/Sounds/Glass.aiff'], () => {})
  else shell.beep()
  if (!BrowserWindow.getFocusedWindow()) {
    if (!MAC) win.flashFrame(true)
    app.dock?.bounce('informational')
    app.dock?.setBadge('1')
  }
}

async function listen() {
  if (listening || phase !== 'working' || leaving || Date.now() < quietUntil) return
  listening = true
  try {
    const res = await session.defaultSession.fetch(`${engine.origin}/api/releases/status`, { credentials: 'include', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return
    const { busy, online, releases } = await res.json()
    const last = releases.find((r) => r.action !== 'preview')
    const settled = last && !busy && last.status !== 'building' && (last.status === 'failed' || online !== false)
    // What was online before the app was opened is no news.
    heard ??= settled ? last.id : ''
    if (settled && last.id !== heard) {
      heard = last.id
      if (last.status === 'failed') ring('Chưa đăng được website', 'Khách vẫn xem bản cũ. Mở app để xem lý do.')
      else ring(last.action === 'rollback' ? 'Web đã quay lại bản cũ' : 'Web đã hiện bản mới', 'Khách đã thấy nội dung vừa đăng.')
    }
    // Another machine has published since: no use in asking the website all day.
    if (last && !busy && online === false && Date.now() - new Date(last.createdAt) > 30 * 60_000) quietUntil = Date.now() + 60_000
  } catch {
    /* a part is starting again, or signed out for a moment */
  } finally {
    listening = false
  }
}
setInterval(() => void listen(), 5000)
app.on('browser-window-focus', () => app.dock?.setBadge(''))

let asked = 0
async function saveByItself() {
  if (phase !== 'working') return
  const error = await save({ quiet: true })
  // No network passes by itself. These two do not, and the longer people write on, the more there is to sort out.
  if (!['behind', 'denied'].includes(error?.kind) || Date.now() - asked < 60 * 60 * 1000 || phase !== 'working') return
  asked = Date.now()
  if (error.kind === 'denied') {
    void dialog.showMessageBox(win, { type: 'warning', message: 'Chưa cất được nội dung lên mạng.', detail: explain(error) })
    return
  }
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: 'Máy khác vừa cất nội dung mới hơn.',
    detail: 'Nên xử lý ngay: càng viết tiếp trên hai máy thì càng khó gộp. App sẽ hỏi bạn muốn dùng bản nào.',
    buttons: ['Xử lý ngay', 'Để sau'],
    defaultId: 0,
    cancelId: 1,
  })
  if (response === 0) await takeNewest(false)
}

async function takeNewest(ask = true) {
  if (phase !== 'working') return
  if (ask) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: 'Lấy nội dung mới nhất về máy này?',
      detail: 'App sẽ đóng trang đang sửa, rồi mở lại trang quản trị sau khi lấy xong.',
      buttons: ['Lấy về', 'Bỏ qua'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response || phase !== 'working') return
  }
  // Nobody writes while the content changes underneath.
  if (!(await leavePages('Đang lấy nội dung mới nhất…'))) return
  phase = 'taking'
  try {
    const state = await engine.compare()
    if (state === 'behind') await engine.take()
    else if (state === 'conflict') await askConflict()
    else void dialog.showMessageBox(win, { type: 'info', message: 'Máy này đã có nội dung mới nhất.' })
    setNotice('')
  } catch (error) {
    note(error)
    if (!leaving) dialog.showErrorBox('Chưa lấy được nội dung', error.code === 'LOCKED' ? error.message : `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này.`)
  }
  if (!leaving) await backToWork()
}

/** A copy outside GitHub, on a drive that the person chooses. */
async function copyOut() {
  const day = new Date().toLocaleDateString('sv')
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Lưu bản sao toàn bộ nội dung',
    message: 'Gồm mọi bài, bản nháp, ảnh và video. Nên để ở ổ cứng ngoài.',
    defaultPath: path.join(app.getPath('documents'), `DeeDee-noi-dung-${day}.zip`),
    filters: [{ name: 'Tệp nén', extensions: ['zip'] }],
  })
  if (canceled || !filePath) return
  win.setProgressBar(2)
  try {
    await engine.copyTo(filePath)
    const size = Math.round(statSync(filePath).size / 1024 / 1024)
    const { response } = await dialog.showMessageBox(win, { type: 'info', message: 'Đã lưu bản sao.', detail: `${path.basename(filePath)} (${size} MB). Ảnh và video nằm trong thư mục "media".`, buttons: ['Xong', 'Mở thư mục'], defaultId: 0 })
    if (response === 1) shell.showItemInFolder(filePath)
  } catch (error) {
    note(error)
    dialog.showErrorBox('Chưa lưu được bản sao', error.code === 'LOCKED' ? error.message : `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này.`)
  } finally {
    win.setProgressBar(-1)
  }
}

/** The code in use stays until a new one has been checked. */
function askToken() {
  asking++
  phase = 'asking'
  show('activate', '', { cancel: ready })
}
async function changeToken() {
  if (!needsToken(config) || !['working', 'problem'].includes(phase)) return
  const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'Đổi mã kích hoạt?', detail: 'App sẽ hỏi mã mới. Mã đang dùng và nội dung trên máy giữ nguyên cho tới khi mã mới được nhận.', buttons: ['Đổi mã', 'Bỏ qua'], cancelId: 1 })
  if (response || !(await leavePages('Đang mở…'))) return
  askToken()
}

/** A part stopped by itself: start again, but not for ever. */
function onCrash(name, code) {
  note(`${name} dừng (${code})`)
  if (phase === 'asking') broken = true
  if (leaving || opening || !['working', 'taking'].includes(phase)) return
  restarts = [...restarts.filter((t) => Date.now() - t < 5 * 60 * 1000), Date.now()]
  if (restarts.length > 3) {
    phase = 'problem'
    void dialog.showMessageBox(win, { type: 'warning', message: 'Một phần của app dừng nhiều lần.', detail: 'Nội dung đã lưu vẫn còn trên máy. Thoát app rồi mở lại; vẫn lỗi thì gửi thư mục nhật ký cho người quản lý website.' })
    return
  }
  void start({ background: true })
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
const within = (work, ms, message) => {
  let late
  return Promise.race([work, new Promise((_done, reject) => (late = setTimeout(reject, ms, new Error(message))))]).finally(() => clearTimeout(late))
}

async function leave() {
  if (leaving || phase === 'done') return
  leaving = true
  let cutOff = false
  if (phase === 'working' && (await publishing())) {
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'Website đang được đăng.', detail: 'Đợi vài giây cho xong rồi hãy thoát. Thoát ngay thì website giữ bản cũ.', buttons: ['Đợi', 'Thoát ngay'], defaultId: 0, cancelId: 0 })
    if (response === 0) {
      leaving = false
      return
    }
    cutOff = true
  }
  if (!(await leavePages(ready ? 'Đang cất nội dung trước khi thoát…' : 'Đang thoát…'))) {
    leaving = false
    return
  }
  clearInterval(timer)
  if (ready) {
    try {
      // A part may just be starting again.
      if (opening) await within(opening, 60_000, 'App mở lại quá lâu.')
      if (cutOff) await engine.stopAdmin()
      const error = await within(save({ quiet: true, wait: 60_000 }), 90_000, 'Mạng quá chậm.')
      if (error) throw error
    } catch (error) {
      await dialog.showMessageBox(win, { type: 'info', message: 'Chưa cất được nội dung lên mạng.', detail: `${explain(error)}\n\nNội dung vẫn còn nguyên trên máy này. Lần mở app tới sẽ cất tiếp.`, buttons: ['Thoát'] })
    }
  }
  await engine?.stop().catch(note)
  phase = 'done'
  app.exit(0)
}
app.on('before-quit', (event) => {
  if (phase === 'done') return
  event.preventDefault()
  leave().catch((error) => {
    note(error)
    leaving = false
  })
})
app.on('window-all-closed', () => app.quit())

// ---- menu ----------------------------------------------------------------------------------------------------

const working = (work) => () => {
  if (phase === 'working' && !leaving) void work()
  else if (!leaving) void dialog.showMessageBox(win, { type: 'info', message: 'App chưa sẵn sàng.', detail: 'Đợi trang quản trị mở xong rồi thử lại.' })
}
function goBack() {
  const contents = BrowserWindow.getFocusedWindow()?.webContents
  const history = contents?.navigationHistory
  if (history?.canGoBack() && !isUi(history.getEntryAtIndex(history.getActiveIndex() - 1).url)) history.goBack()
}
const menu = () =>
  Menu.buildFromTemplate([
    {
      label: 'DeeDee Studio',
      submenu: [
        { role: 'about', label: 'Về DeeDee Studio' },
        { type: 'separator' },
        { id: 'save', label: 'Cất nội dung ngay', click: working(() => save({ wait: 120_000 })) },
        { id: 'take', label: 'Lấy nội dung mới nhất…', click: working(takeNewest) },
        { id: 'copy', label: 'Lưu bản sao toàn bộ nội dung…', click: working(copyOut) },
        { type: 'separator' },
        { label: 'Đổi mã kích hoạt…', click: () => void changeToken() },
        { label: 'Mở thư mục nhật ký', click: () => void shell.openPath(logs) },
        { type: 'separator' },
        ...(MAC ? [{ role: 'hide', label: 'Ẩn DeeDee Studio' }] : []),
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
        { label: 'Trang chính của quản trị', accelerator: 'CmdOrCtrl+Shift+H', click: working(() => win.loadURL(`${engine.origin}/admin`).catch(() => {})) },
        { id: 'back', label: 'Quay lại', accelerator: 'CmdOrCtrl+[', click: goBack },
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
    { label: 'Trợ giúp', submenu: [{ id: 'guide', label: 'Hướng dẫn sử dụng', click: working(() => win.loadURL(`${engine.origin}/admin/huong-dan`).catch(() => {})) }] },
  ])

process.on('uncaughtException', note)
process.on('unhandledRejection', note)

void app.whenReady().then(() => {
  // Text can be copied and videos can fill the screen; camera, microphone, location and the rest stay off.
  for (const s of [session.defaultSession, session.fromPartition('preview')]) {
    s.setPermissionRequestHandler((_contents, permission, answer) => answer(['clipboard-sanitized-write', 'fullscreen'].includes(permission)))
  }
  Menu.setApplicationMenu(menu())
  createWindow()
  watchPage()
  void start()
})
