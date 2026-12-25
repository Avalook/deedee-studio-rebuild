// Runs Git for the DeeDee Studio app. The app brings its own Git (DD_GIT_DIR) and the activation code (DD_GIT_TOKEN),
// which travels as a header so that it never shows up in an address, an argument or a log.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'

const NETWORK = /Could not resolve host|unable to access|timed out|Connection (?:refused|reset)|Failed to connect|early EOF|remote end hung up|Operation too slow|SSL|RPC failed|does not appear to be a git repository|Could not read from remote/i
const DENIED = /Authentication failed|could not read Username|returned error: (?:401|403)|Permission .* denied|Repository not found|returned error: 404/i
const BEHIND = /\[rejected\]|non-fast-forward|fetch first|cannot lock ref|failed to update ref/i

const WIN = process.platform === 'win32'
/** Where the app's own Git keeps its programs. */
const home = (dir) => (WIN ? path.join(dir, 'ucrt64') : dir)
const gitProgram = () => (WIN && process.env.DD_GIT_DIR ? path.join(home(process.env.DD_GIT_DIR), 'bin', 'git.exe') : 'git')

export class GitError extends Error {
  constructor(kind, message, detail) {
    super(message)
    this.kind = kind
    this.detail = detail
  }
}

const MESSAGES = {
  denied: 'Mã kích hoạt sai, đã hết hạn hoặc không có quyền gửi lên GitHub. Vào menu DeeDee Studio → Đổi mã kích hoạt.',
  network: 'Không kết nối được Internet hoặc GitHub. Kiểm tra mạng rồi thử lại.',
  behind: 'Máy khác vừa cất nội dung mới hơn.',
  disk: 'Ổ đĩa đã đầy. Xoá bớt tệp trên máy rồi thử lại.',
  other: 'Kho nội dung gặp lỗi lạ. Thử lại; vẫn lỗi thì gửi thư mục nhật ký cho người quản lý website.',
}

export function gitEnv(env = process.env) {
  const out = { ...env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', GIT_ADVICE: '0' }
  const config = [
    ['core.quotepath', 'false'],
    ['core.autocrlf', 'false'],
    ['core.precomposeunicode', 'false'],
    ['commit.gpgsign', 'false'],
    ['gc.auto', '0'],
    ['http.postBuffer', '524288000'],
    ['http.lowSpeedLimit', '500'],
    ['http.lowSpeedTime', '45'],
    ['user.name', 'DeeDee Studio'],
    ['user.email', 'app@deedee.local'],
  ]
  if (WIN) {
    // The certificates of Windows itself, and names longer than 260 letters.
    config.push(['http.sslBackend', 'schannel'], ['core.longpaths', 'true'])
    // A copied environment has "Path" and "PATH" side by side, and only one of them counts.
    for (const key of Object.keys(out)) if (key !== 'PATH' && key.toUpperCase() === 'PATH') delete out[key]
    out.PATH = process.env.PATH ?? ''
  }
  if (env.DD_GIT_DIR) {
    const dir = home(env.DD_GIT_DIR)
    // Nothing from the machine's own Git setup may change what the app does.
    out.PATH = `${path.join(dir, 'bin')}${path.delimiter}${out.PATH ?? ''}`
    out.GIT_EXEC_PATH = path.join(dir, 'libexec', 'git-core')
    out.GIT_TEMPLATE_DIR = path.join(dir, 'share', 'git-core', 'templates')
    out.GIT_CONFIG_NOSYSTEM = '1'
    if (!env.DD_GIT_SYSTEM_LOGIN) out.GIT_CONFIG_GLOBAL = '/dev/null'
  }
  if (env.DD_GIT_TOKEN) {
    config.push(['http.https://github.com/.extraheader', `Authorization: Basic ${Buffer.from(`x-access-token:${env.DD_GIT_TOKEN}`).toString('base64')}`])
  }
  out.GIT_CONFIG_COUNT = String(config.length)
  config.forEach(([key, value], i) => {
    out[`GIT_CONFIG_KEY_${i}`] = key
    out[`GIT_CONFIG_VALUE_${i}`] = value
  })
  delete out.DD_GIT_TOKEN
  return out
}

const running = new Set()
/** Git starts helpers of its own for the network; they all belong to one group and end together. */
function end(child) {
  try {
    if (WIN) execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else process.kill(-child.pid, 'SIGKILL')
  } catch {
    /* already gone */
  }
}
/** Ends every Git that this process has started. A job cut off like this leaves the repository as it was. */
export function stopGit() {
  for (const child of running) end(child)
}
process.on('exit', stopGit)

/** Name of the file inside .git that says which process is doing a long job, in case ours dies without a word. */
export const PID = 'deedee-git.pid'

/** Before the first job of a run: ends what an earlier run left behind, and removes the locks it held. */
export async function clearLocks(gitDir) {
  const file = path.join(gitDir, PID)
  const pid = Number(await readFile(file, 'utf8').catch(() => 0))
  if (pid > 1) {
    // The number may belong to some other program by now.
    const [program, args, git] = WIN
      ? ['tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], /^"git\.exe"/im]
      : ['/bin/ps', ['-o', 'command=', '-p', String(pid)], /git\S* (fetch|push|checkout) /]
    const command = await new Promise((done) => execFile(program, args, { windowsHide: true }, (_error, text) => done(text ?? '')))
    if (git.test(command)) {
      end({ pid })
      await new Promise((done) => setTimeout(done, 300))
    }
  }
  await rm(file, { force: true })
  const names = await readdir(gitDir).catch(() => [])
  const refs = await readdir(path.join(gitDir, 'refs'), { recursive: true }).catch(() => [])
  for (const name of [...names, ...refs.map((n) => path.join('refs', n))]) if (name.endsWith('.lock')) await rm(path.join(gitDir, name), { force: true })
  // Halves of a download that never finished: they can be as large as the whole.
  const pack = path.join(gitDir, 'objects', 'pack')
  for (const name of await readdir(pack).catch(() => [])) if (name.startsWith('tmp_')) await rm(path.join(pack, name), { force: true })
}

/**
 * Resolves with what Git printed. `env` adds to the environment, e.g. GIT_WORK_TREE. `onProgress(percent)` follows a
 * fetch with --progress. `pidFile` is for long jobs, see clearLocks().
 */
export function git(args, { cwd, env = {}, timeout = 15 * 60 * 1000, onProgress, pidFile } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(gitProgram(), args, { cwd, env: { ...gitEnv(), ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !WIN, windowsHide: true })
    running.add(child)
    child.on('close', () => running.delete(child))
    if (pidFile && child.pid) {
      writeFileSync(pidFile, String(child.pid))
      child.on('close', () => rmSync(pidFile, { force: true }))
    }
    // A letter can arrive in two pieces.
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    let out = ''
    let err = ''
    let late = false
    const timer = setTimeout(() => {
      late = true
      end(child)
    }, timeout)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => {
      err = (err + d).slice(-6000)
      const percent = onProgress && /.*Receiving objects:\s+(\d+)%/s.exec(d)?.[1]
      if (percent) onProgress(Number(percent))
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new GitError('other', `${MESSAGES.other} ${error.message}`, error.message))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) return resolve(out.trim())
      const kind = late
        ? 'network'
        : /No space left on device/i.test(err)
          ? 'disk'
          : BEHIND.test(err)
            ? 'behind'
            : DENIED.test(err)
              ? 'denied'
              : NETWORK.test(err)
                ? 'network'
                : 'other'
      const detail = `git ${args[0]}: ${err.trim().slice(-600)}`
      reject(new GitError(kind, kind === 'other' ? `${MESSAGES.other}\n${detail}` : MESSAGES[kind], detail))
    })
  })
}

/** The newest commit of a branch on the other side, or null when the branch does not exist yet. */
export async function remoteHead(remote, branch) {
  const line = await git(['ls-remote', remote, `refs/heads/${branch}`], { timeout: 20_000 })
  return line ? line.split(/\s/)[0] : null
}
