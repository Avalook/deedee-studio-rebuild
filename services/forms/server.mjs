// Contact form backend. Own database (deedee_forms), independent of the CMS.
// POST /submit (or /contact), JSON. 2xx only after the row is committed.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { validate } from './validate.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.env.DD_ROOT || path.resolve(here, '../..')

// `pg` is not a dependency of this folder; borrow the copy installed with the CMS database adapter.
const fromCms = createRequire(path.join(ROOT, 'apps/cms/package.json'))
const pg = createRequire(fromCms.resolve('@payloadcms/db-postgres'))('pg')

function databaseUrl() {
  if (process.env.FORMS_DATABASE_URL) return process.env.FORMS_DATABASE_URL
  const envFile = path.join(ROOT, 'apps/cms/.env')
  const line = existsSync(envFile) && /^DATABASE_URL=(.*)$/m.exec(readFileSync(envFile, 'utf8'))
  if (!line) throw new Error('Set FORMS_DATABASE_URL')
  const url = new URL(line[1].trim().replace(/^["']|["']$/g, ''))
  url.pathname = '/deedee_forms'
  return url.toString()
}

const PORT = Number(process.env.FORMS_PORT || 4410)
const ORIGINS = new Set(
  (process.env.FORMS_ORIGINS || 'http://localhost:4400,http://127.0.0.1:4400').split(','),
)
const LIMIT = Number(process.env.FORMS_RATE_LIMIT || 5)
const WINDOW_MS = 10 * 60 * 1000
const HONEYPOT = 'company_site'

const pool = new pg.Pool({ connectionString: databaseUrl(), max: 5 })
pool.on('error', (error) => console.error('database:', error.message))

await pool.query(`
  CREATE TABLE IF NOT EXISTS form_submissions (
    id          bigserial PRIMARY KEY,
    dedupe_key  text NOT NULL UNIQUE,
    form        text NOT NULL,
    fields      jsonb NOT NULL,
    locale      text,
    page        text,
    created_at  timestamptz NOT NULL DEFAULT now()
  )`)

const hits = new Map()
function limited(ip) {
  const now = Date.now()
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS)
  const over = recent.length >= LIMIT
  if (!over) recent.push(now)
  hits.set(ip, recent)
  return over
}
setInterval(() => {
  for (const [ip, times] of hits) if (times.every((t) => Date.now() - t >= WINDOW_MS)) hits.delete(ip)
}, WINDOW_MS).unref()

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 32 * 1024) {
        reject(Object.assign(new Error('too large'), { status: 413 }))
        req.pause()
      } else chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function handle(req, res) {
  const origin = req.headers.origin
  const allowed = origin ? ORIGINS.has(origin) : true
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' }
  if (origin && allowed) headers['Access-Control-Allow-Origin'] = origin
  const reply = (status, body) => {
    res.writeHead(status, headers)
    res.end(body ? JSON.stringify(body) : undefined)
  }

  const pathname = req.url.split('?')[0]
  if (pathname === '/health' && req.method === 'GET') {
    await pool.query('SELECT 1')
    return reply(200, { ok: true })
  }
  if (pathname !== '/submit' && pathname !== '/contact') return reply(404, { ok: false, error: 'not_found' })
  if (!allowed) return reply(403, { ok: false, error: 'origin' })
  if (req.method === 'OPTIONS') {
    headers['Access-Control-Allow-Methods'] = 'POST'
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Idempotency-Key'
    headers['Access-Control-Max-Age'] = '600'
    return reply(204)
  }
  if (req.method !== 'POST') return reply(405, { ok: false, error: 'method' })
  // JSON only: a plain cross-site HTML form cannot send it without a preflight.
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json'))
    return reply(415, { ok: false, error: 'content_type' })

  // The socket address only: forwarded headers are client-controlled without a trusted proxy.
  // Behind our own proxy (TRUST_PROXY=1) the last forwarded address is the visitor; the proxy appends it.
  const forwarded = process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim()
  if (limited(forwarded || req.socket.remoteAddress)) {
    headers['Retry-After'] = String(WINDOW_MS / 1000)
    return reply(429, { ok: false, error: 'rate_limited' })
  }

  let input
  try {
    input = JSON.parse(await readBody(req))
    if (!input || typeof input !== 'object') throw new Error('not an object')
  } catch (error) {
    return reply(error.status ?? 400, { ok: false, error: 'bad_request' })
  }
  // Bots fill hidden fields. Say yes, store nothing.
  if (input[HONEYPOT]) return reply(200, { ok: true })

  const { data, errors } = validate(input)
  if (Object.keys(errors).length) return reply(422, { ok: false, error: 'invalid', fields: errors })

  const given = req.headers['idempotency-key']
  const content = JSON.stringify([data.form, Object.entries(data.fields).sort()])
  // Without a client key, identical content within the same 10-minute window counts once.
  const key = createHash('sha256')
    .update(
      typeof given === 'string' && given.length >= 8
        ? `key\0${given}\0${content}`
        : `auto\0${content}\0${Math.floor(Date.now() / WINDOW_MS)}`,
    )
    .digest('hex')

  const inserted = await pool.query(
    `INSERT INTO form_submissions (dedupe_key, form, fields, locale, page)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [key, data.form, JSON.stringify(data.fields), data.locale, data.page],
  )
  // Autocommit: reaching this line means the row (or its earlier twin) is committed.
  return reply(inserted.rowCount ? 201 : 200, { ok: true, duplicate: !inserted.rowCount })
}

http
  .createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(error.message)
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'server' }))
    })
  })
  .listen(PORT, process.env.FORMS_HOST || '127.0.0.1', () => console.log(`forms: http://localhost:${PORT}/submit`))
