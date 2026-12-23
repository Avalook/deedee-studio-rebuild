// Same URLs as the public site (/media/x), so the editor canvas can load them from the CMS origin.
import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import path from 'path'
import { Readable } from 'stream'

import { MEDIA_DIR } from '../../../paths'

const TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
}

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const name = path.basename((await params).file)
  const full = path.join(/*turbopackIgnore: true*/ MEDIA_DIR, name)
  const info = await stat(full).catch(() => null)
  if (!info?.isFile()) return new Response('Not found', { status: 404 })

  const headers: Record<string, string> = {
    'Content-Type': TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    // An uploaded SVG must not be able to run script on the CMS origin.
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  }
  let start = 0
  let end = info.size - 1
  let status = 200
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), end)
    } else start = Math.max(0, info.size - Number(range[2]))
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${info.size}` } })
    status = 206
    headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`
  }
  headers['Content-Length'] = String(Math.max(0, end - start + 1))
  const stream = info.size ? (Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream) : null
  return new Response(stream, { status, headers })
}
