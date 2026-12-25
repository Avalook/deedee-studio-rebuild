// Everything behind the window: Postgres, the admin, the local copy of the site, and the content store.
// Plain Node, no Electron, so that the tests can run it by itself.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createWriteStream, existsSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const HOST = '127.0.0.1'
const WIN = process.platform === 'win32'
const EXE = WIN ? '.exe' : ''
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** What programs need to know about the machine; nothing else of this process's environment is handed on. */
const SYSTEM = {}
for (const name of WIN
  ? ['SystemRoot', 'SystemDrive', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ComSpec', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']
  : ['HOME', 'TMPDIR']) {
  if (process.env[name]) SYSTEM[name] = process.env[name]
}
const SYSTEM_PATH = WIN ? `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}` : '/usr/bin:/bin'

/**
 * Postgres on Windows cannot handle folders with letters outside the machine's old code page, such as C:\Users\Tuyền.
 * It gets a plain second name for them, a junction in ProgramData; the files stay where they are.
 */
function plainName(folder) {
  if (!WIN || /^[\x20-\x7e]*$/.test(folder)) return folder
  const parent = path.join(process.env.ProgramData || 'C:\\ProgramData', 'DeeDee Studio')
  const link = path.join(parent, createHash('sha1').update(folder).digest('hex').slice(0, 12))
  let now = null
  try {
    now = readlinkSync(link)
  } catch {
    /* not there yet */
  }
  if (now === null || path.resolve(now) !== path.resolve(folder)) {
    mkdirSync(parent, { recursive: true })
    rmSync(link, { force: true })
    symlinkSync(folder, link, 'junction')
  }
  return link
}

/** Virus scanners hold on to files that have just been written. */
async function patiently(work) {
  for (let i = 0; ; i++) {
    try {
      return await work()
    } catch (error) {
      if (!WIN || i >= 40 || !['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error
      await sleep(250)
    }
  }
}

/** A program that is not our child but is watched like one. */
class Watched extends EventEmitter {
  exitCode = null
  signalCode = null
  constructor(pid) {
    super()
    this.pid = pid
    const timer = setInterval(() => {
      try {
        process.kill(pid, 0)
      } catch (error) {
        if (error.code !== 'ESRCH') return
        clearInterval(timer)
        this.exitCode = 0
        this.emit('exit', 0, null)
      }
    }, 250)
    timer.unref()
  }
  kill() {
    try {
      return process.kill(this.pid, 'SIGKILL')
    } catch {
      return false
    }
  }
}

function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer()
    probe.once('error', () => resolve(0))
    probe.listen(port, HOST, () => {
      const got = probe.address().port
      probe.close(() => resolve(got))
    })
  })
}

export class Engine {
  /**
   * @param {{ resources: string, data: string, config: object, token?: string, onStatus?: (text: string) => void }} options
   *   resources: node/, postgres/, git/, cms/ and builder/ as made by scripts/prepare.mjs; data: a folder of this app only
   */
  constructor({ resources, data, config, token, keys, onStatus = () => {} }) {
    Object.assign(this, { resources, data, config, token, onStatus })
    // Handed on when a part has crashed, so that the open page stays signed in.
    this.keys = keys ?? { password: randomBytes(24).toString('base64url'), secret: randomBytes(32).toString('hex') }
    this.var = path.join(data, 'var')
    this.contentDir = path.join(data, 'content')
    this.children = new Set()
    this.stopping = false
  }
  get password() {
    return this.keys.password
  }

  bin = (name) => path.join(plainName(this.resources), 'postgres', 'bin', `${name}${EXE}`)
  node = () => path.join(this.resources, 'node', 'bin', `node${EXE}`)
  get pgData() {
    return path.join(plainName(this.data), 'postgres')
  }
  get origin() {
    return `http://${HOST}:${this.ports.cms}`
  }
  get previewOrigin() {
    return `http://${HOST}:${this.ports.preview}`
  }
  get databaseUrl() {
    return `postgres://deedee:${this.dbPassword}@${HOST}:${this.ports.db}/deedee`
  }

  async start() {
    await mkdir(path.join(this.data, 'logs'), { recursive: true })
    await mkdir(this.var, { recursive: true })
    await this.#trimLogs()
    this.onStatus('Đang chuẩn bị ứng dụng…')
    // The builder first: it holds the code that everything else imports.
    await this.#installBuilder()
    await this.#stopLeftovers()
    await this.#choosePorts()
    await this.#linkMedia()
    this.onStatus('Đang mở kho nội dung…')
    await this.#startDatabase()
    this.onStatus('Đang mở trang quản trị…')
    await Promise.all([this.#startAdmin(), this.#startSite()])
    await this.#searchAnyCase()
    await this.#openContent()
  }

  // ---- parts -------------------------------------------------------------------------------------------------

  /** Building the site writes next to its sources, and an app folder is read-only, so the sources live in our data. */
  async #installBuilder() {
    const version = (await readFile(path.join(this.resources, 'builder', 'BUILD'), 'utf8')).trim()
    this.root = path.join(this.data, 'builder', version)
    const parent = path.dirname(this.root)
    if (!existsSync(path.join(this.root, 'BUILD'))) {
      const half = `${this.root}.half`
      await rm(half, { recursive: true, force: true })
      await mkdir(parent, { recursive: true })
      // On the same disk a Mac shares the blocks: quick, and no second copy.
      const { cloneTree } = await import(pathToFileURL(path.join(this.resources, 'builder/services/publisher/clone.mjs')).href)
      await cloneTree(path.join(this.resources, 'builder'), half)
      // Files from a downloaded app carry a mark that would stop macOS from loading libraries outside the app.
      if (process.platform === 'darwin') await this.#run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', half]).catch(() => {})
      // Windows has no links with relative targets, so they are made here, where the final place is known.
      const links = await readFile(path.join(half, 'LINKS.json'), 'utf8').then(JSON.parse, () => [])
      for (const [link, target] of links) await symlink(path.join(this.root, target), path.join(half, link), 'junction')
      await patiently(() => rename(half, this.root))
    }
    for (const old of await readdir(parent)) if (old !== version) await patiently(() => rm(path.join(parent, old), { recursive: true, force: true }))
    // Half-made sites of a build that was cut off.
    const web = path.join(this.root, 'apps/web')
    for (const name of await readdir(web)) if (name.startsWith('.out-')) await rm(path.join(web, name), { recursive: true, force: true })
  }

  /** After a crash the database can still be running without us. Only our own data folder is touched. */
  async #stopLeftovers() {
    const pidFile = path.join(this.pgData, 'postmaster.pid')
    if (!existsSync(pidFile)) return
    this.oldDatabase = Number((await readFile(pidFile, 'utf8').catch(() => '')).split('\n')[0]) || 0
    await this.#run(this.bin('pg_ctl'), ['stop', '-D', this.pgData, '-m', 'fast', '-w', '-t', '20']).catch(() => {})
    await this.#endOrphans()
  }

  /**
   * When the main program of the database is cut off on Windows, its helpers can stay behind for good and keep the
   * files locked, so that no new database can open. Only the helpers of our own last one are ended, and only when it is
   * gone itself. (The database repairs itself from its journal when it opens, as after a power cut.)
   */
  async #endOrphans() {
    if (!WIN || !this.oldDatabase) return
    try {
      process.kill(this.oldDatabase, 0)
      return
    } catch (error) {
      if (error.code !== 'ESRCH') return
    }
    const shell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const text = `Get-CimInstance Win32_Process -Filter "ParentProcessId = ${this.oldDatabase} AND Name = 'postgres.exe'" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
    await this.#run(shell, ['-NoProfile', '-NonInteractive', '-Command', text]).catch(() => {})
  }

  /** The same ports every time: the browser keeps unsaved page designs per address. */
  async #choosePorts() {
    const file = path.join(this.data, 'ports.json')
    const saved = await readFile(file, 'utf8').then(JSON.parse, () => ({}))
    const ports = {}
    const wanted = { cms: 47811, site: 47812, preview: 47813, db: 47814 }
    for (const name of Object.keys(wanted)) {
      const first = saved[name] || wanted[name]
      let got = 0
      // The previous run may still be letting go of its port.
      for (let i = 0; i < 10 && !(got = await portFree(first)); i++) await sleep(200)
      while (!got || Object.values(ports).includes(got)) got = await portFree(0)
      ports[name] = got
    }
    this.ports = ports
    await writeFile(file, JSON.stringify(ports))
  }

  /** Uploads go straight into the content folder; the rest of the code looks for them in var/media. */
  async #linkMedia() {
    await mkdir(path.join(this.contentDir, 'media'), { recursive: true })
    const link = path.join(this.var, 'media')
    await unlink(link).catch(() => {})
    await symlink(path.join(this.contentDir, 'media'), link, process.platform === 'win32' ? 'junction' : 'dir')
  }

  async #startDatabase() {
    const passwordFile = path.join(this.data, 'database-password')
    if (!existsSync(path.join(this.pgData, 'PG_VERSION')) || !existsSync(path.join(this.data, 'database-ready'))) {
      // Never finished making it: nothing of value inside.
      await rm(this.pgData, { recursive: true, force: true })
      this.dbPassword = randomBytes(24).toString('hex')
      await writeFile(passwordFile, this.dbPassword, { mode: 0o600 })
      await this.#run(this.bin('initdb'), ['-D', this.pgData, '-U', 'deedee', `--pwfile=${path.join(plainName(this.data), 'database-password')}`, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C'])
      await writeFile(path.join(this.data, 'database-ready'), '')
    }
    this.dbPassword = (await readFile(passwordFile, 'utf8')).trim()
    const options = [
      '-p', String(this.ports.db), '-c', `listen_addresses=${HOST}`, '-c', 'unix_socket_directories=',
      '-c', 'max_connections=40', '-c', 'shared_buffers=64MB', '-c', 'log_timezone=UTC', '-c', 'timezone=UTC',
    ]
    const until = Date.now() + 60_000
    const open = () => {
      this.db = this.#spawn('database', this.bin('postgres'), ['-D', this.pgData, ...options])
    }
    if (WIN) await this.#startWindowsDatabase(options, until)
    else open()
    const pg = await this.pg()
    const url = (name) => `postgres://deedee:${this.dbPassword}@${HOST}:${this.ports.db}/${name}`
    for (;;) {
      if (this.db.exitCode !== null || this.db.signalCode !== null) {
        // After a crash, a part of the old database can still be finishing its work, and holds on to the files until then.
        if (this.stopping || Date.now() > until) throw new Error('Kho nội dung trên máy không mở được. Xem nhật ký database.log.')
        this.onStatus('Đang đợi kho nội dung đóng hẳn lần trước…')
        await sleep(500)
        if (WIN) await this.#startWindowsDatabase(options, until)
        else open()
      }
      const client = new pg.Client({ connectionString: url('postgres'), connectionTimeoutMillis: 2000 })
      client.on('error', () => {})
      try {
        await client.connect()
        const { rowCount } = await client.query("select 1 from pg_database where datname = 'deedee'")
        if (!rowCount) await client.query('create database deedee')
        await client.end()
        return
      } catch (error) {
        await client.end().catch(() => {})
        if (Date.now() > until) throw error
        await sleep(150)
      }
    }
  }

  /**
   * Postgres refuses to run with administrator rights, which many people have on their own Windows machine. Its helper
   * pg_ctl starts it without them, and is also the only way there to have it close its files properly.
   */
  async #startWindowsDatabase(options, until) {
    const log = path.join(plainName(this.data), 'logs', 'database.log')
    for (;;) {
      try {
        await this.#run(this.bin('pg_ctl'), ['start', '-D', this.pgData, '-w', '-t', '60', '-l', log, '-o', options.map((o) => `"${o}"`).join(' ')])
        break
      } catch (error) {
        // Parts of a database that was cut off hold on to its files for a moment.
        if (this.stopping || Date.now() > until) throw new Error('Kho nội dung trên máy không mở được. Xem nhật ký database.log.', { cause: error })
        await this.#endOrphans()
        await sleep(500)
      }
    }
    const pid = Number((await readFile(path.join(this.pgData, 'postmaster.pid'), 'utf8')).split('\n')[0])
    this.db = new Watched(pid)
    this.#keep('database', this.db)
  }

  async pg() {
    const file = createRequire(path.join(this.root, 'services/publisher/package.json')).resolve('pg')
    return (await import(pathToFileURL(file).href)).default
  }

  /** For a part that needs no secrets. */
  plainEnv() {
    return {
      ...SYSTEM,
      PATH: `${path.dirname(this.node())}${path.delimiter}${SYSTEM_PATH}`,
      LANG: 'en_US.UTF-8',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      ASTRO_TELEMETRY_DISABLED: '1',
      DD_DESKTOP: '1',
      DD_ROOT: this.root,
      DD_VAR: this.var,
    }
  }

  env() {
    const { config } = this
    return {
      ...this.plainEnv(),
      DD_APP_PASSWORD: this.password,
      DD_CONTENT_DIR: this.contentDir,
      DD_CONTENT_REMOTE: config.contentRemote ?? '',
      DD_PAGES_REMOTE: config.pagesRemote ?? '',
      DD_PAGES_BRANCH: config.pagesBranch ?? 'gh-pages',
      DD_PAGES_PUBLIC: config.searchable ? '1' : '',
      DD_GIT_DIR: path.join(this.resources, 'git'),
      ...(this.token ? { DD_GIT_TOKEN: this.token } : {}),
      ...(config.systemGitLogin ? { DD_GIT_SYSTEM_LOGIN: '1' } : {}),
      DATABASE_URL: this.databaseUrl,
      PAYLOAD_SECRET: this.keys.secret,
      COOKIE_PREFIX: 'deedee-app',
      PUBLIC_CMS_URL: this.origin,
      PREVIEW_URL: this.previewOrigin,
      SITE_URL: config.pagesRemote ? config.siteUrl : `http://${HOST}:${this.ports.site}`,
      FORM_ENDPOINT: '/contact',
      KEEP_RELEASES: '10',
    }
  }

  async #startAdmin() {
    this.admin = this.#spawn('admin', this.node(), ['--import', this.#watch(), 'server.js'], {
      cwd: path.join(this.resources, 'cms', 'apps', 'cms'),
      env: { ...this.env(), PORT: String(this.ports.cms), HOSTNAME: HOST },
    })
    const until = Date.now() + 120_000
    for (;;) {
      if (this.admin.exitCode !== null) throw new Error('Trang quản trị không mở được. Xem nhật ký admin.log.')
      // Any answer from the API means that the database is up to date and the app's account is ready.
      const up = await fetch(`${this.origin}/api/users/me`, { signal: AbortSignal.timeout(30_000) }).then((r) => r.ok, () => false)
      if (up) return
      if (Date.now() > until) throw new Error('Trang quản trị mở quá lâu.')
      await sleep(200)
    }
  }

  async #startSite() {
    this.site = this.#spawn('site', this.node(), ['--import', this.#watch(), path.join(this.root, 'services/static/server.mjs')], {
      cwd: this.root,
      env: { ...this.plainEnv(), SITE_URL: `http://${HOST}:${this.ports.site}`, STATIC_PORT: String(this.ports.site), PREVIEW_PORT: String(this.ports.preview), STATIC_HOST: HOST },
    })
  }

  // ---- content -----------------------------------------------------------------------------------------------

  async #openContent() {
    const { ContentStore } = await this.#load('services/publisher/content.mjs')
    this.lockfile = await this.#load('services/publisher/lock.mjs')
    this.gitTools = await this.#load('services/publisher/git.mjs')
    // A publish of an earlier run ended together with it, whatever its process number is used for now.
    await this.lockfile.unlock(this.var)
    this.store = new ContentStore({
      dir: this.contentDir,
      databaseUrl: this.databaseUrl,
      remote: this.config.contentRemote,
      onProgress: (percent) => this.onStatus(`Đang tải nội dung về máy: ${percent}%`),
    })
    await this.#withGit(() => this.store.prepare())
    await this.#withGit(() => this.store.settle())
  }

  /** content.mjs runs in this process and reads its Git setup from the environment, so only for the time it needs it. */
  async #withGit(work) {
    const { DD_GIT_DIR, DD_GIT_TOKEN, DD_GIT_SYSTEM_LOGIN } = this.env()
    const wanted = { DD_GIT_DIR, DD_GIT_TOKEN, DD_GIT_SYSTEM_LOGIN }
    for (const [key, value] of Object.entries(wanted)) if (value) process.env[key] = value
    try {
      return await work()
    } finally {
      for (const key of Object.keys(wanted)) delete process.env[key]
    }
  }

  /**
   * The database compares bytes, so "HOẠT" would not find "hoạt". The columns that the lists search in get a rule that
   * knows every alphabet. Done here and not in the admin's own setup: it changes no content and no saved version.
   */
  async #searchAnyCase() {
    const pg = await this.pg()
    const client = new pg.Client({ connectionString: this.databaseUrl })
    client.on('error', () => {})
    await client.connect()
    try {
      const { rows } = await client.query(
        `select table_name as t, column_name as c, format_type(a.atttypid, a.atttypmod) as type
         from information_schema.columns
         join pg_attribute a on a.attrelid = format('public.%I', table_name)::regclass and a.attname = column_name
         join pg_class r on r.oid = a.attrelid and r.relkind = 'r'
         where table_schema = 'public' and collation_name is null and data_type in ('character varying', 'text')
           and column_name ~ '^(version_)?(title|filename|alt|author|name)$'`,
      )
      for (const { t, c, type } of rows) await client.query(`alter table public."${t}" alter column "${c}" type ${type} collate pg_catalog.pg_c_utf8`)
    } finally {
      await client.end()
    }
  }

  async isEmpty() {
    const pg = await this.pg()
    const client = new pg.Client({ connectionString: this.databaseUrl })
    client.on('error', () => {})
    await client.connect()
    try {
      return !(await client.query('select 1 from pages limit 1')).rowCount
    } finally {
      await client.end()
    }
  }

  /** One content job at a time, and never during a publish. `wait`: how long to stand in line. */
  async #exclusive(work, wait = 0) {
    await this.lockfile.lock(this.var, wait)
    try {
      return await this.#withGit(work)
    } finally {
      await this.lockfile.unlock(this.var)
    }
  }

  /** 'first' | 'nothing' | 'same' | 'ahead' | 'behind' | 'conflict' */
  async compare() {
    const emptyHere = await this.isEmpty()
    return this.#exclusive(() => this.store.compare({ emptyHere }))
  }
  async take() {
    const emptyHere = await this.isEmpty()
    return this.#exclusive(() => this.store.take({ emptyHere }))
  }
  async save(message, { wait = 0 } = {}) {
    return this.#exclusive(async () => {
      const result = await this.store.save(message)
      await this.store.tidy().catch(() => {})
      return result
    }, wait)
  }
  keepMine = () => this.#exclusive(() => this.store.keepMine())
  copyTo = (file) => this.#exclusive(() => this.store.copyTo(file), 120_000)

  // ---- processes ---------------------------------------------------------------------------------------------

  #load = (file) => import(pathToFileURL(path.join(this.root, file)).href)
  #watch = () => pathToFileURL(path.join(this.root, 'services/desktop-child.mjs')).href

  #spawn(name, command, args, { cwd = this.data, env = this.pgEnv() } = {}) {
    const log = createWriteStream(path.join(this.data, 'logs', `${name}.log`), { flags: 'a' })
    // A log that cannot be written (full disk) must not take the app down.
    log.on('error', () => {})
    log.write(`\n--- ${new Date().toISOString()}\n`)
    // stdin stays open as a lifeline: when this process dies, however it dies, the Node children notice and stop.
    const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    child.stdin.on('error', () => {})
    child.stdout.pipe(log, { end: false })
    child.stderr.pipe(log, { end: false })
    child.on('error', (error) => log.write(`${error.stack}\n`))
    // Output can still arrive after 'exit'; only 'close' is the end of it.
    child.on('close', (code, signal) => log.end(`--- kết thúc ${code ?? signal}\n`))
    this.#keep(name, child)
    return child
  }

  #keep(name, child) {
    this.children.add(child)
    child.on('exit', (code, signal) => {
      this.children.delete(child)
      if (!this.stopping) this.onCrash?.(name, code ?? signal)
    })
  }

  pgEnv = () => ({ ...SYSTEM, PATH: SYSTEM_PATH, LC_ALL: 'C', TZ: 'UTC' })

  #run(command, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { env: this.pgEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      let text = ''
      child.stdout.on('data', (d) => (text += d))
      child.stderr.on('data', (d) => (text += d))
      child.on('error', reject)
      // 'exit', not 'close': pg_ctl hands its output on to the server it starts or stops.
      child.on('exit', (code) => (code === 0 ? resolve(text) : reject(new Error(`${path.basename(command)}: ${text.trim().slice(-800)}`))))
    })
  }

  async #trimLogs() {
    for (const name of ['database', 'admin', 'site']) {
      const file = path.join(this.data, 'logs', `${name}.log`)
      const size = await stat(file).then((s) => s.size, () => 0)
      if (size > 5 * 1024 * 1024) await rename(file, `${file}.old`)
    }
  }

  async #end(child, ms) {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const ended = new Promise((done) => child.once('exit', done))
    const timer = setTimeout(() => child.kill('SIGKILL'), ms)
    await ended
    clearTimeout(timer)
  }

  /** Ends the admin, and a publish with it. The content can still be saved afterwards. */
  async stopAdmin() {
    this.stopping = true
    this.admin?.kill('SIGTERM')
    await this.#end(this.admin, 4000)
  }

  async stop() {
    this.stopping = true
    // A download that is still going would hold on to the content folder.
    this.gitTools?.stopGit()
    this.site?.kill('SIGTERM')
    await Promise.all([this.stopAdmin(), this.#end(this.site, 2000)])
    // SIGINT: the database throws out open connections and closes its files properly. Windows has no such signal.
    if (WIN && this.db?.exitCode === null) await this.#run(this.bin('pg_ctl'), ['stop', '-D', this.pgData, '-m', 'fast', '-w', '-t', '15']).catch(() => {})
    else this.db?.kill('SIGINT')
    await this.#end(this.db, 15_000)
  }
}
