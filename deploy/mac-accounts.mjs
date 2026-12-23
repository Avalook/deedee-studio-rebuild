// Run at every start; each half does nothing once done:
//   1. replace every imported test password with a new random one (until <new> exists);
//   2. publish the site if it has never been published.
//   node deploy/mac-accounts.mjs <old-ACCOUNTS.local.txt> <new-ACCOUNTS.local.txt>
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

const [from, to] = process.argv.slice(2)
const CMS = 'http://localhost:8082'
const read = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.trim().split(/\s+/))
    .map(([role, email, password]) => ({ role, email, password }))

async function call(url, { token, method = 'GET', json } = {}) {
  const res = await fetch(CMS + url, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: CMS, ...(token ? { Authorization: `JWT ${token}` } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(body).slice(0, 200)}`)
  return body
}
const login = (a) => call('/api/users/login', { method: 'POST', json: { email: a.email, password: a.password } }).then((r) => r.token)

if (!existsSync(to)) {
  const accounts = read(from)
  const admin = accounts.find((a) => a.role === 'admin')
  // A run that stopped halfway has already written these; the admin is changed last.
  const pending = `${to}.pending`
  const fresh = existsSync(pending) ? read(pending) : accounts.map((a) => ({ ...a, password: randomBytes(15).toString('base64url') }))
  writeFileSync(pending, `# role email password\n${fresh.map((a) => `${a.role} ${a.email} ${a.password}`).join('\n')}\n`, { mode: 0o600 })
  const token = await login(admin).catch(() => login(fresh.find((a) => a.role === 'admin')))
  const { docs } = await call('/api/users?limit=100&depth=0', { token })
  for (const user of [...docs].sort((a, b) => Number(a.email === admin.email) - Number(b.email === admin.email))) {
    const next = fresh.find((a) => a.email === user.email)
    // An account nobody has a note of gets a password nobody knows.
    await call(`/api/users/${user.id}`, { token, method: 'PATCH', json: { password: next?.password ?? randomBytes(30).toString('base64url') } })
  }
  renameSync(pending, to)
  console.log('Đã đổi mật khẩu các tài khoản.')
}

const home = await fetch(`${process.env.SITE_CHECK || 'http://localhost:8081'}/`, {
  headers: { Authorization: `Basic ${Buffer.from(`deedee:${process.env.SITE_PASS}`).toString('base64')}` },
})
if (home.status !== 200 && home.status !== 404) throw new Error(`Web trả ${home.status}, chưa đăng gì.`)
if (home.status === 404) {
  const token = await login(read(to).find((a) => a.role === 'admin'))
  const { releaseId } = await call('/api/releases/publish', { token, method: 'POST', json: {} })
  for (;;) {
    const release = (await call('/api/releases/status', { token })).releases.find((r) => r.id === releaseId)
    if (release.status === 'live') break
    if (release.status === 'failed') throw new Error(`Đăng web lỗi: ${release.error}`)
    await new Promise((r) => setTimeout(r, 2000))
  }
  console.log('Đã đăng web lần đầu.')
}
