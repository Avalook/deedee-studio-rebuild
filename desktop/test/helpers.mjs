// Shared by the tests: throwaway "GitHub" repositories on this disk, throwaway data folders, and a signed-in client.
//   DD_TEST_SEED   a Git repository with the starting content (bare), e.g. a clone of the content repository
//   DD_TEST_BUILD  the prepared parts, default desktop/build
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { Engine } from '../src/engine.mjs'

export const SEED = process.env.DD_TEST_SEED
export const BUILD = process.env.DD_TEST_BUILD || path.join(path.dirname(fileURLToPath(import.meta.url)), '../build')
export const SITE_URL = 'https://example.github.io/deedee'
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
export const sh = (command, ...args) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
export const WIN = process.platform === 'win32'
const powershell = (text) => sh('powershell', '-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${text}`)

/** How to start the app for Playwright: the packaged one (DD_TEST_APP: the .app, on Windows its folder), or the sources. */
export function launch(env) {
  const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
  const packed = process.env.DD_TEST_APP
  if (packed) return { executablePath: path.join(packed, WIN ? 'DeeDee Studio.exe' : 'Contents/MacOS/DeeDee Studio'), args: [], env }
  return { executablePath: path.join(desktop, 'node_modules/electron/dist', WIN ? 'electron.exe' : 'Electron.app/Contents/MacOS/Electron'), args: [desktop], env }
}
/** The program that answers on this port. */
export const listener = (port) =>
  Number(WIN ? powershell(`(Get-NetTCPConnection -State Listen -LocalPort ${port}).OwningProcess | Select-Object -First 1`) : sh('lsof', '-nPt', `-iTCP:${port}`, '-sTCP:LISTEN'))
/** Programs that still have to do with this folder, one per line. */
export function running(folder) {
  if (!WIN) return sh('sh', '-c', `ps ax -o command | grep -F "${folder}" | grep -v grep || true`)
  // Postgres knows the folder by another name; its program file is the app's own.
  const parts = [folder, BUILD].map((p) => `$_.CommandLine -like '*${p.replaceAll('/', '\\')}*'`).join(' -or ')
  return powershell(`Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (${parts}) } | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`)
}

/** A folder with content.git and pages.git, standing in for the two repositories on GitHub. */
export function world() {
  if (!SEED || !existsSync(SEED)) throw new Error('Đặt DD_TEST_SEED = kho nội dung (bare) để kiểm thử.')
  // A space and Vietnamese letters, as in "Application Support" or a person's name.
  const dir = mkdtempSync(path.join(tmpdir(), 'deedee-test máy của Đức-'))
  // Copy-on-write, so that every test can have its own.
  if (WIN) cpSync(SEED, path.join(dir, 'content.git'), { recursive: true })
  else sh('cp', '-Rc', SEED, path.join(dir, 'content.git'))
  sh('git', 'init', '-q', '--bare', '-b', 'gh-pages', path.join(dir, 'pages.git'))
  for (const name of ['content.git', 'pages.git']) sh('git', '-C', path.join(dir, name), 'config', 'uploadpack.allowFilter', 'true')
  const remote = (name) => pathToFileURL(path.join(dir, name)).href
  const config = { contentRemote: remote('content.git'), pagesRemote: remote('pages.git'),pagesBranch: 'gh-pages', siteUrl: SITE_URL }
  const end = () => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: WIN ? 10 : 0, retryDelay: 300 })
    } catch (error) {
      // Windows keeps files that a program still has open, e.g. the database of an app that a test has cut off.
      if (!WIN) throw error
    }
  }
  return { dir, config, machine: (name) => path.join(dir, name), end }
}

/** What visitors would get: a file on the Pages branch. */
export const online = (w, file) => {
  try {
    return execFileSync('git', ['-C', path.join(w.dir, 'pages.git'), 'show', `gh-pages:${file}`], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}
export const onlineId = (w) => JSON.parse(online(w, 'release.json') ?? '{}').id

let machines = 0
export function makeEngine(w, name, options = {}) {
  const data = options.data ?? w.machine(name)
  if (!existsSync(path.join(data, 'ports.json'))) {
    // Test files run side by side: each machine gets ports of its own.
    const first = 20000 + (process.pid % 1500) * 20 + machines++ * 4
    mkdirSync(data, { recursive: true })
    writeFileSync(path.join(data, 'ports.json'), JSON.stringify({ cms: first, site: first + 1, preview: first + 2, db: first + 3 }))
  }
  return new Engine({ resources: BUILD, data: w.machine(name), config: w.config, ...options })
}

/** Talks to the admin the way its pages do. */
export async function client(engine) {
  const res = await fetch(`${engine.origin}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'app@deedee.local', password: engine.password }),
  })
  if (!res.ok) throw new Error(`login ${res.status}`)
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const call = async (method, url, body) => {
    const form = body instanceof FormData
    const r = await fetch(`${engine.origin}${url}`, {
      method,
      headers: { Cookie: cookie, Origin: engine.origin, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: body && !form ? JSON.stringify(body) : body,
    })
    const text = await r.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    return { status: r.status, json, text }
  }
  const status = () => call('GET', '/api/releases/status').then((r) => r.json)
  /** Runs publish / preview / rollback to the end and returns its release row. */
  const job = async (action, body = {}) => {
    const started = await call('POST', `/api/releases/${action}`, body)
    if (started.status >= 300) throw new Error(`${action}: ${started.status} ${started.text.slice(0, 300)}`)
    for (;;) {
      await sleep(300)
      const s = await status()
      if (!s.busy) return s.releases[0]
    }
  }
  return { call, status, job, cookie }
}

export const logOf = (engine, name) => readFileSync(path.join(engine.data, 'logs', `${name}.log`), 'utf8')
