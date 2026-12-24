// Copies that take no room. APFS can let two files share their blocks, but Node's own copy functions do not use that
// (measured on Node 24.22 and macOS 27: 250 MB of pictures cost 250 MB again; "cp -c" costs 1 MB).
import { execFile } from 'node:child_process'
import { cp, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const MAC = process.platform === 'darwin'

/** Copies the folder `from` to `to`, which must not exist yet. Links stay as they are. */
export async function cloneTree(from, to) {
  await mkdir(path.dirname(to), { recursive: true })
  if (MAC) await run('/bin/cp', ['-Rc', from, to], { maxBuffer: 1 << 24 })
  else await cp(from, to, { recursive: true, verbatimSymlinks: true })
}

/** Copies single files, given as [from, to] with the same file name on both sides. */
export async function cloneFiles(pairs) {
  const folders = new Map()
  for (const [from, to] of pairs) {
    const folder = path.dirname(to)
    if (!folders.has(folder)) folders.set(folder, [])
    folders.get(folder).push([from, to])
  }
  for (const [folder, files] of folders) {
    await mkdir(folder, { recursive: true })
    if (!MAC) {
      for (const [from, to] of files) await copyFile(from, to)
      continue
    }
    for (let i = 0; i < files.length; i += 400) {
      await run('/bin/cp', ['-c', ...files.slice(i, i + 400).map(([from]) => from), `${folder}/`], { maxBuffer: 1 << 24 })
    }
  }
}
