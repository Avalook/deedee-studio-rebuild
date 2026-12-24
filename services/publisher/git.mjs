// Runs Git for the DeeDee Studio app. The app brings its own Git (DD_GIT_DIR) and the activation code (DD_GIT_TOKEN),
// which travels as a header so that it never shows up in an address, an argument or a log.
import { spawn } from 'node:child_process'
import path from 'node:path'

const NETWORK = /Could not resolve host|unable to access|timed out|Connection (?:refused|reset)|Failed to connect|early EOF|remote end hung up|Operation too slow|SSL|RPC failed|does not appear to be a git repository|Could not read from remote/i
const DENIED = /Authentication failed|could not read Username|returned error: (?:401|403)|Permission .* denied|Repository not found|returned error: 404/i
const BEHIND = /\[rejected\]|non-fast-forward|fetch first|cannot lock ref|failed to update ref/i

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
  other: 'Git gặp lỗi.',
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
  if (env.DD_GIT_DIR) {
    // Nothing from the machine's own Git setup may change what the app does.
    out.PATH = `${path.join(env.DD_GIT_DIR, 'bin')}${path.delimiter}${env.PATH ?? ''}`
    out.GIT_EXEC_PATH = path.join(env.DD_GIT_DIR, 'libexec', 'git-core')
    out.GIT_TEMPLATE_DIR = path.join(env.DD_GIT_DIR, 'share', 'git-core', 'templates')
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

/** Resolves with what Git printed. `env` adds to the environment, e.g. GIT_WORK_TREE. */
export function git(args, { cwd, env = {}, timeout = 15 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd, env: { ...gitEnv(), ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    let late = false
    const timer = setTimeout(() => {
      late = true
      child.kill('SIGKILL')
    }, timeout)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err = (err + d).slice(-6000)))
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
  const line = await git(['ls-remote', remote, `refs/heads/${branch}`], { timeout: 60_000 })
  return line ? line.split(/\s/)[0] : null
}
