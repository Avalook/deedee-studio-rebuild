// Portable export: snapshot JSON (the contract in packages/ui/src/types.ts) plus every media file.
//   node scripts/export.mjs [--out <dir>] [--draft]
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { call, login, VAR } from './lib/cms.mjs'

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const { values } = parseArgs({
  options: { out: { type: 'string', default: path.join(VAR, 'export', stamp) }, draft: { type: 'boolean' } },
})
const out = path.resolve(values.out)
const snapshot = await call(`/api/releases/export${values.draft ? '?draft=1' : ''}`, { token: await login('admin') })
await mkdir(path.join(out, 'media'), { recursive: true })
await writeFile(path.join(out, 'snapshot.json'), JSON.stringify(snapshot, null, 1))

let files = 0
const missing = []
for (const media of Object.values(snapshot.media)) {
  for (const url of new Set([media.url, ...(media.variants ?? []).map((v) => v.url)])) {
    const name = url.slice('/media/'.length)
    await copyFile(path.join(VAR, 'media', name), path.join(out, 'media', name)).then(
      () => files++,
      () => missing.push(url),
    )
  }
}
console.log(
  `Đã xuất ${out}: ${snapshot.projects.length} dự án, ${snapshot.posts.length} bài, ${snapshot.pages.length} trang, ${Object.keys(snapshot.media).length} media (${files} tệp).`,
)
if (missing.length) {
  console.error(`Thiếu ${missing.length} tệp: ${missing.slice(0, 10).join(', ')}`)
  process.exitCode = 1
}
