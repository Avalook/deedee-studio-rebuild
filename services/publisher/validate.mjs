// A release goes live only if every expected page exists and internal links/media resolve.
import { readFileSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import { resolveFile } from '../static/resolve.mjs'

const enc = (segment) => encodeURIComponent(segment)

/** Routes from the build contract. */
export function expectedRoutes(snapshot) {
  const routes = []
  const add = (prefix, slug, locales = ['vi', 'en']) => {
    if (locales.includes('vi')) routes.push(`/${prefix}${slug.vi ? enc(slug.vi) : ''}`)
    const en = slug.en || slug.vi
    if (locales.includes('en')) routes.push(`/en/${prefix}${en ? enc(en) : ''}`)
  }
  for (const page of snapshot.pages) {
    if (page.kind.endsWith('-template')) continue
    add('', page.kind === 'home' ? { vi: '' } : page.slug)
  }
  for (const project of snapshot.projects) add('all-project/', project.slug, project.locales)
  for (const post of snapshot.posts) add('post/', post.slug, post.locales)
  return [...new Set(routes)]
}

async function* htmlAndCss(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* htmlAndCss(full)
    else if (/\.(html|css)$/.test(entry.name)) yield full
  }
}

const unescapeHtml = (s) =>
  s.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&#x27;', "'").replaceAll('&amp;', '&')

export function references(text, isCss) {
  const found = []
  if (!isCss) {
    const markup = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (s) => s.slice(0, s.indexOf('>') + 1))
    for (const m of markup.matchAll(/\s(href|src|poster|srcset|data-src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const value = unescapeHtml(m[2] ?? m[3])
      if (m[1] === 'srcset') found.push(...value.split(',').map((part) => part.trim().split(/\s+/)[0]))
      else found.push(value)
    }
  }
  for (const m of text.matchAll(/url\(\s*(?:&quot;|["'])?([^)"'&]+)/g)) found.push(m[1].trim())
  return found.filter(Boolean)
}

const KNOWN_MISSING = new Set(
  JSON.parse(readFileSync(new URL('./known-missing.json', import.meta.url), 'utf8')).paths,
)

/** `known` collects listed not-yet-migrated targets that were found (reported, not blocking). */
export async function validateSite(site, routes, known = new Set()) {
  const problems = []
  for (const route of routes) {
    if (!(await resolveFile(site, route))) problems.push(`Thiếu trang: ${decodeURIComponent(route)}`)
  }

  const cache = new Map()
  for await (const file of htmlAndCss(site)) {
    const relative = path.relative(site, file).split(path.sep)
    const base = new URL(`http://site.invalid/${relative.map(enc).join('/')}`)
    for (const ref of references(await readFile(file, 'utf8'), file.endsWith('.css'))) {
      if (ref.startsWith('#') || /^(data|mailto|tel|javascript|blob):/i.test(ref)) continue
      let url
      try {
        url = new URL(ref, base)
      } catch {
        problems.push(`Liên kết hỏng "${ref}" trong ${relative.join('/')}`)
        continue
      }
      if (url.host !== 'site.invalid') continue
      if (!cache.has(url.pathname)) cache.set(url.pathname, Boolean(await resolveFile(site, url.pathname)))
      if (cache.get(url.pathname)) continue
      if (KNOWN_MISSING.has(url.pathname)) known.add(url.pathname)
      else problems.push(`Không tìm thấy "${ref}" (trong ${relative.join('/')})`)
    }
  }
  return [...new Set(problems)]
}
