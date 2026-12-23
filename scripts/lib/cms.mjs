// Small REST client for the local CMS, plus the local accounts file.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const VAR = process.env.DD_VAR || path.join(ROOT, 'var')
export const CMS = process.env.CMS_URL || 'http://localhost:3500'
const ACCOUNTS = path.join(VAR, 'ACCOUNTS.local.txt')

const password = () => randomBytes(18).toString('base64url')

export function accounts({ create = false } = {}) {
  if (!existsSync(ACCOUNTS)) {
    if (!create) throw new Error(`Chưa có ${ACCOUNTS}. Chạy: node scripts/seed.mjs`)
    mkdirSync(VAR, { recursive: true })
    const lines = ['admin', 'editor', 'designer'].map((role) => `${role} ${role}@deedee.test ${password()}`)
    writeFileSync(ACCOUNTS, `# Local CMS accounts (role email password). Never commit.\n${lines.join('\n')}\n`, {
      mode: 0o600,
    })
  }
  return Object.fromEntries(
    readFileSync(ACCOUNTS, 'utf8')
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const [role, email, pass] = l.split(' ')
        return [role, { email, password: pass }]
      }),
  )
}

export async function call(url, { method = 'GET', token, json, form, ok } = {}) {
  const headers = {}
  if (token) headers.Authorization = `JWT ${token}`
  if (json) headers['Content-Type'] = 'application/json'
  const res = await fetch(CMS + url, { method, headers, body: json ? JSON.stringify(json) : form })
  const text = await res.text()
  let body = null
  try {
    body = JSON.parse(text)
  } catch {}
  if (ok !== false && !res.ok) {
    const detail = body?.errors?.map((e) => `${e.message} ${JSON.stringify(e.data?.errors ?? '')}`).join('; ')
    throw new Error(`${method} ${url} -> ${res.status} ${detail ?? body?.message ?? text.slice(0, 300)}`)
  }
  return ok === false ? { status: res.status, body } : body
}

export async function login(role = 'admin') {
  const account = accounts()[role]
  const res = await call('/api/users/login', {
    method: 'POST',
    json: { email: account.email, password: account.password },
  })
  return res.token
}

/** Creates the admin (first user), editor and designer if they do not exist yet. */
export async function ensureAccounts() {
  const list = accounts({ create: true })
  const { initialized } = await call('/api/users/init')
  if (!initialized) {
    await call('/api/users/first-register', {
      method: 'POST',
      json: { ...list.admin, 'confirm-password': list.admin.password, role: 'admin' },
    })
  }
  const token = await login('admin')
  for (const role of ['editor', 'designer']) {
    const found = await call(
      `/api/users?where[email][equals]=${encodeURIComponent(list[role].email)}&limit=1`,
      { token },
    )
    if (!found.totalDocs) {
      await call('/api/users', {
        method: 'POST',
        token,
        json: { ...list[role], role, canPublish: role === 'editor' },
      })
    }
  }
  return token
}
