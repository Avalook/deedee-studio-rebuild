// URL path -> file inside a site directory. Used by the static server and by publish validation.
import { readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

const info = (p) => stat(p).catch(() => null)

/** Decoded segments, or null when the path is malformed or tries to leave the root. */
export function segments(urlPath) {
  const out = []
  for (const raw of urlPath.split('/')) {
    if (raw === '') continue
    let s
    try {
      s = decodeURIComponent(raw)
    } catch {
      return null
    }
    // eslint-disable-next-line no-control-regex
    if (s === '.' || s === '..' || /[/\\\u0000-\u001f]/.test(s)) return null
    out.push(s)
  }
  return out
}

/** Old links and file names may differ only in Unicode form (NFC vs NFD Vietnamese). */
async function child(dir, name) {
  for (const candidate of new Set([name, name.normalize('NFC'), name.normalize('NFD')])) {
    const full = path.join(dir, candidate)
    if (await info(full)) return full
  }
  const wanted = name.normalize('NFC')
  const match = (await readdir(dir).catch(() => [])).find((n) => n.normalize('NFC') === wanted)
  return match ? path.join(dir, match) : null
}

export async function resolveFile(root, urlPath) {
  const parts = segments(urlPath)
  if (!parts) return null
  const base = await realpath(root).catch(() => null)
  if (!base) return null

  let current = base
  for (let i = 0; i < parts.length; i++) {
    let next = await child(current, parts[i])
    // /foo may be stored as foo.html
    if (!next && i === parts.length - 1) next = await child(current, `${parts[i]}.html`)
    if (!next) return null
    current = next
  }
  let st = await info(current)
  if (st?.isDirectory()) {
    current = path.join(current, 'index.html')
    st = await info(current)
  }
  if (!st?.isFile()) return null
  const real = await realpath(current)
  return real.startsWith(base + path.sep) ? { file: real, stat: st } : null
}
