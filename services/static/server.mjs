// Dependency-free static server: 4400 serves var/current, 4401 serves var/preview (token required).
// It reads only the file system, so the site stays up while the CMS is stopped.
import { timingSafeEqual } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

import { legacyTarget } from './legacy.mjs'
import { resolveFile } from './resolve.mjs'

const ROOT = process.env.DD_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VAR = process.env.DD_VAR || path.join(ROOT, 'var')
const HOST = process.env.STATIC_HOST || '127.0.0.1'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
}
const COMPRESSIBLE = /^(text\/|application\/(json|xml)|image\/svg)/

function previewAllowed(req, url, res) {
  let token
  try {
    token = readFileSync(path.join(VAR, 'preview-token'), 'utf8').trim()
  } catch {
    return false
  }
  const same = (value) =>
    typeof value === 'string' && value.length === token.length && timingSafeEqual(Buffer.from(value), Buffer.from(token))
  if (same(url.searchParams.get('token'))) {
    url.searchParams.delete('token')
    // Redirect so the token does not stay in the address bar or history.
    res.writeHead(302, {
      'Set-Cookie': `dd_preview=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${process.env.SITE_URL?.startsWith('https://') ? '; Secure' : ''}`,
      Location: url.pathname.replace(/^\/+/, '/') + url.search,
      'Cache-Control': 'no-store',
    })
    res.end()
    return 'redirected'
  }
  const cookie = /(?:^|;\s*)dd_preview=([a-f0-9]*)/.exec(req.headers.cookie ?? '')
  if (cookie && !same(cookie[1])) {
    // A cookie from another stack on this host or from before a reset: drop it, or a shared address stays shut.
    res.writeHead(302, { 'Set-Cookie': 'dd_preview=; Path=/; Max-Age=0', Location: url.pathname.replace(/^\/+/, '/') + url.search, 'Cache-Control': 'no-store' })
    res.end()
    return 'redirected'
  }
  return Boolean(cookie)
}

async function handle(req, res, { dir, preview }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  // Not `new URL(req.url, base)`: that would read "//host/x" as a host and collapse "..".
  const [rawPath, ...query] = req.url.split('?')
  const url = { pathname: rawPath, searchParams: new URLSearchParams(query.join('?')) }
  Object.defineProperty(url, 'search', {
    get: () => (url.searchParams.size ? `?${url.searchParams}` : ''),
  })

  if (preview) {
    // Leaving the preview: needed where drafts and the live site share one address.
    if (url.pathname === '/thoat-xem-truoc') {
      res.writeHead(302, { 'Set-Cookie': 'dd_preview=; Path=/; Max-Age=0', Location: process.env.SITE_URL || '/', 'Cache-Control': 'no-store' }).end()
      return
    }
    const allowed = previewAllowed(req, url, res)
    if (allowed === 'redirected') return
    if (!allowed) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end('Bản xem trước cần đăng nhập: mở từ nút "Mở bản xem trước" trong CMS.')
      return
    }
  }

  const root = path.join(VAR, dir)
  let status = 200
  let found = await resolveFile(root, url.pathname)
  if (!found) {
    const moved = await legacyTarget(root, url.pathname)
    if (moved) {
      res.writeHead(moved.status, { Location: moved.to + (moved.to.includes('?') ? url.search.replace('?', '&') : url.search), 'Cache-Control': 'no-cache' }).end()
      return
    }
    status = 404
    found = await resolveFile(root, '/404.html')
    if (!found) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('404 - Không tìm thấy trang')
      return
    }
  }

  const { file, stat } = found
  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
  const compressible = COMPRESSIBLE.test(type) && stat.size > 800
  const accept = String(req.headers['accept-encoding'] ?? '')
  const encoding = compressible && !req.headers.range ? (/\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null) : null
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}${encoding ?? ''}"`

  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': stat.mtime.toUTCString(),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': preview
      ? 'no-store'
      : url.pathname.startsWith('/_assets/')
        ? 'public, max-age=31536000, immutable'
        : type.startsWith('text/html')
          ? 'no-cache'
          : 'public, max-age=3600',
  }
  if (compressible) headers.Vary = 'Accept-Encoding'
  if (type === 'image/svg+xml') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'"

  if (status === 200 && req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end()
    return
  }

  let start = 0
  let end = stat.size - 1
  const range = status === 200 && !encoding && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), end)
    } else start = Math.max(0, stat.size - Number(range[2]))
    if (start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end()
      return
    }
    status = 206
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`
  }
  if (encoding) headers['Content-Encoding'] = encoding
  else headers['Content-Length'] = Math.max(0, end - start + 1)

  res.writeHead(status, headers)
  if (req.method === 'HEAD' || stat.size === 0) {
    res.end()
    return
  }
  const source = createReadStream(file, { start, end })
  const done = () => {}
  if (encoding === 'br')
    pipeline(source, zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }), res, done)
  else if (encoding === 'gzip') pipeline(source, zlib.createGzip(), res, done)
  else pipeline(source, res, done)
}

for (const site of [
  { port: Number(process.env.STATIC_PORT || 4400), dir: 'current', preview: false },
  { port: Number(process.env.PREVIEW_PORT || 4401), dir: 'preview', preview: true },
]) {
  http
    .createServer((req, res) => {
      handle(req, res, site).catch((error) => {
        console.error(error)
        if (!res.headersSent) res.writeHead(500)
        res.end()
      })
    })
    .listen(site.port, HOST, () => console.log(`static: http://localhost:${site.port} -> var/${site.dir}`))
}
