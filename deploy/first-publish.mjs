// Publishes the website once, on a new machine. Runs inside the cms container; reads ACCOUNTS.local.txt from stdin.
import { text } from 'node:stream/consumers'

const CMS = 'http://127.0.0.1:3000'
const [, email, password] = (await text(process.stdin)).split('\n').find((line) => line.startsWith('admin ')).trim().split(/\s+/)
let token
async function call(url, method = 'GET', body) {
  const res = await fetch(CMS + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `JWT ${token}` } : {}) },
    body: body && JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(json).slice(0, 200)}`)
  return json
}
token = (await call('/api/users/login', 'POST', { email, password })).token
const { releaseId } = await call('/api/releases/publish', 'POST', {})
for (;;) {
  const release = (await call('/api/releases/status')).releases.find((r) => r.id === releaseId)
  if (release?.status === 'live') break
  if (release?.status === 'failed') throw new Error(`Đăng web lỗi: ${release.error}`)
  await new Promise((r) => setTimeout(r, 1500))
}
console.log('Đã đăng web lần đầu.')
