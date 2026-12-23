// Asks a running static server for every old address. A redirect counts only if it lands on a page.
//   node bench/url-live.mjs <old-urls.csv> <http://host:port> <missing.csv>
import { readFileSync, writeFileSync } from 'node:fs'

const [csv, origin, out] = process.argv.slice(2)
const firstCell = (line) => (line.startsWith('"') ? line.slice(1, line.indexOf('",')).replace(/""/g, '"') : line.split(',')[0])
const paths = new Set()
for (const line of readFileSync(csv, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).slice(1)) {
  if (!line.trim()) continue
  const cell = firstCell(line).trim()
  const raw = cell.startsWith('http') ? new URL(cell).pathname : cell
  paths.add(decodeURIComponent(raw).normalize('NFC'))
}
const counts = { page: 0, redirect: 0, missing: 0 }
const missing = []
for (const p of paths) {
  // A staging site asks for the shared password; fetch refuses it inside the address.
  const headers = process.env.SITE_PASS ? { Authorization: `Basic ${Buffer.from(`deedee:${process.env.SITE_PASS}`).toString('base64')}` } : {}
  const res = await fetch(origin + p.split('/').map(encodeURIComponent).join('/'), { redirect: 'manual', headers })
  let kind = 'missing'
  if (res.status === 200) kind = 'page'
  else if (res.status === 301 || res.status === 302) {
    const next = await fetch(new URL(res.headers.get('location'), origin), { redirect: 'manual', headers })
    if (next.status === 200) kind = 'redirect'
  }
  counts[kind]++
  if (kind === 'missing') missing.push(p)
}
writeFileSync(out, ['duong_dan', ...missing.sort().map((p) => `"${p.replace(/"/g, '""')}"`)].join('\n'))
console.log(JSON.stringify({ total: paths.size, ...counts }))
