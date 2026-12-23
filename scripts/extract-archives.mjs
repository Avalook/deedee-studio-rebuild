// Blog category and tag pages of the old site -> apps/web/src/data/archives.json (which posts each one lists).
//   node scripts/extract-archives.mjs <old-static-site-dir> <snapshot.json>
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const [old, snapshotFile] = process.argv.slice(2)
const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'))
const bySlug = new Map()
for (const post of snapshot.posts) for (const slug of Object.values(post.slug)) if (slug) bySlug.set(slug.normalize(), post.id)

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const archives = []
const unknown = new Set()
for (const prefix of ['', 'en/']) {
  for (const kind of ['categories', 'tags', 'hashtags']) {
    const dir = path.join(old, prefix, 'blog', kind)
    let names = []
    try {
      names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    } catch {
      continue
    }
    for (const name of names.sort()) {
      let html
      try {
        html = readFileSync(path.join(dir, name, 'index.html'), 'utf8')
      } catch {
        continue
      }
      const posts = []
      for (const [, raw] of html.matchAll(/href="(?:https:\/\/(?:www\.)?deedeestudio\.net)?(?:\/en)?\/post\/([^"?#]+?)\/?"/g)) {
        const slug = decodeURIComponent(raw).normalize()
        const id = bySlug.get(slug)
        if (!id) unknown.add(slug)
        else if (!posts.includes(id)) posts.push(id)
      }
      const title = unescape(/<title[^>]*>([^<]*)/.exec(html)?.[1] ?? name).split('|')[0].trim()
      if (posts.length) archives.push({ path: `${prefix}blog/${kind}/${name}`.normalize(), title, posts })
    }
  }
}
const out = new URL('../apps/web/src/data/archives.json', import.meta.url)
mkdirSync(new URL('.', out), { recursive: true })
writeFileSync(out, `${JSON.stringify(archives)}\n`)
console.log(`${archives.length} trang; ${unknown.size} liên kết bài không khớp`, [...unknown].slice(0, 8))
