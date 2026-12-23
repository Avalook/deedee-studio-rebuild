// Imports apps/web/fixtures/snapshot.json + var/fixture-media into the running CMS.
//   node scripts/seed.mjs             create what is missing (never touches existing entries)
//   node scripts/seed.mjs --update    also overwrite existing entries with the fixture
//   node scripts/seed.mjs --dry-run   only report what would happen
//   ... --only posts,page-home        limit it to these collections, or to entries with these ids (media: always all)
import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { call, ensureAccounts, login, ROOT, VAR } from './lib/cms.mjs'

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean' },
    update: { type: 'boolean' },
    only: { type: 'string' },
    fixture: { type: 'string', default: path.join(ROOT, 'apps/web/fixtures/snapshot.json') },
    media: { type: 'string', default: path.join(VAR, 'fixture-media') },
  },
})
const only = values.only?.split(',')
const wanted = (collection, id) => !only || only.includes(collection) || only.includes(id)
const dry = values['dry-run']
const fixture = JSON.parse(await readFile(values.fixture, 'utf8'))
// A dry run writes nothing, not even accounts: on a brand new CMS everything counts as missing.
const fresh = dry && !(await call('/api/users/init')).initialized
const token = dry ? (fresh ? null : await login('admin')) : await ensureAccounts()

const report = {}
const count = (collection, what) => {
  report[collection] ??= { create: 0, update: 0, skip: 0 }
  report[collection][what]++
}
const failures = []
const enc = encodeURIComponent

async function existingIds(collection) {
  if (fresh) return new Set()
  const res = await call(`/api/${collection}?pagination=false&depth=0&draft=true&select[id]=true`, { token })
  return new Set(res.docs.map((d) => d.id))
}

async function pool(items, size, fn) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) await fn(item)
    }),
  )
}

// ---- media ----------------------------------------------------------------
const MIME = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
}
const haveMedia = await existingIds('media')
const media = Object.values(fixture.media)
let done = 0

async function uploadMedia(m) {
  if (haveMedia.has(m.id)) return count('media', 'skip')
  count('media', 'create')
  if (dry) return
  const relative = m.url.replace(/^\/media\//, '')
  const name = relative.replaceAll('/', '-')
  const ext = name.split('.').pop().toLowerCase()
  try {
    const form = new FormData()
    form.set('file', await openAsBlob(path.join(values.media, relative), { type: MIME[ext] }), name)
    form.set(
      '_payload',
      JSON.stringify({
        id: m.id,
        alt: m.alt?.vi ?? '',
        ...(m.kind === 'video' ? { width: m.width, height: m.height } : {}),
      }),
    )
    await call('/api/media?locale=vi', { method: 'POST', token, form })
    if (m.alt?.en) {
      await call(`/api/media/${enc(m.id)}?locale=en`, { method: 'PATCH', token, json: { alt: m.alt.en } })
    }
  } catch (error) {
    failures.push(`media ${m.id}: ${error.message}`)
  }
  if (++done % 100 === 0) console.log(`media: ${done} đã tải lên`)
}
await pool(media, 4, uploadMedia)
// Posters are images, so link videos after everything is uploaded.
for (const m of media.filter((x) => x.kind === 'video' && x.posterId)) {
  if (!dry && (!haveMedia.has(m.id) || values.update)) {
    await call(`/api/media/${enc(m.id)}`, { method: 'PATCH', token, json: { poster: m.posterId } })
  }
}

// ---- documents ------------------------------------------------------------
const rel = (id) => (id ? id : null)
const block = (b) => {
  switch (b.type) {
    case 'heading':
      return { blockType: 'heading', level: String(b.level), text: b.text }
    case 'list':
      return { blockType: 'list', items: b.items.map((text) => ({ text })) }
    case 'image':
      return { blockType: 'image', media: b.mediaId, caption: b.caption }
    case 'embed':
      return { blockType: 'embed', url: b.url, title: b.title }
    default:
      return { blockType: 'paragraph', text: b.text }
  }
}

/** Splits {vi,en} values into the data for each locale. */
function split(fields) {
  const vi = {}
  const en = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value && typeof value === 'object' && 'vi' in value) {
      vi[key] = value.vi
      if (value.en !== undefined) en[key] = value.en
    } else vi[key] = value
  }
  return { vi, en }
}

const body = (value) => ({
  vi: (value?.vi ?? []).map(block),
  ...(value?.en?.length ? { en: value.en.map(block) } : {}),
})

async function upsert(collection, id, fields, seo, extraQuery = '') {
  if (!wanted(collection, id)) return
  const exists = have[collection].has(id)
  if (exists && !values.update) return count(collection, 'skip')
  count(collection, exists ? 'update' : 'create')
  if (dry) return
  const { vi, en } = split(fields)
  const seoSplit = seo
    ? split({ title: seo.title ?? { vi: '' }, description: seo.description ?? { vi: '' }, image: rel(seo.imageId) })
    : null
  if (seoSplit) {
    vi.seo = seoSplit.vi
    if (Object.keys(seoSplit.en).length) en.seo = { ...seoSplit.vi, ...seoSplit.en }
  }
  vi._status = 'published'
  try {
    if (exists) {
      await call(`/api/${collection}/${enc(id)}?locale=vi&draft=false${extraQuery}`, {
        method: 'PATCH',
        token,
        json: vi,
      })
    } else {
      await call(`/api/${collection}?locale=vi&draft=false`, { method: 'POST', token, json: { id, ...vi } })
    }
    if (Object.keys(en).length) {
      await call(`/api/${collection}/${enc(id)}?locale=en&draft=false`, {
        method: 'PATCH',
        token,
        json: { ...en, _status: 'published' },
      })
    }
  } catch (error) {
    failures.push(`${collection} ${id}: ${error.message}`)
  }
}

const have = {}
for (const c of ['projects', 'posts', 'testimonials', 'partners', 'pages']) have[c] = await existingIds(c)

await pool(fixture.projects, 4, (p) =>
  upsert(
    'projects',
    p.id,
    {
      title: p.title,
      slug: p.slug,
      summary: p.summary,
      cover: rel(p.coverId),
      gallery: p.galleryIds,
      trailerUrl: p.trailerUrl ?? null,
      category: p.category,
      featured: p.featured,
      order: p.order,
      onlyIn: p.locales ?? [],
      body: body(p.body),
    },
    p.seo,
  ),
)
await pool(fixture.posts, 4, (p) =>
  upsert(
    'posts',
    p.id,
    {
      title: p.title,
      slug: p.slug,
      excerpt: p.excerpt,
      cover: rel(p.coverId),
      date: p.date,
      topic: p.topic,
      onlyIn: p.locales ?? [],
      body: body(p.body),
    },
    p.seo,
  ),
)
for (const t of fixture.testimonials) {
  await upsert('testimonials', t.id, {
    author: t.author,
    quote: t.quote,
    role: t.role,
    avatar: rel(t.avatarId),
    order: t.order,
  })
}
for (const p of fixture.partners) {
  await upsert('partners', p.id, { name: p.name, logo: rel(p.logoId), url: p.url ?? null, order: p.order })
}
// Sequential: the CMS lists pages in creation order.
for (const p of fixture.pages) {
  await upsert(
    'pages',
    p.id,
    {
      kind: p.kind,
      title: p.title,
      slug: p.slug,
      layout: p.layout,
      schemaVersion: fixture.schemaVersion,
    },
    p.seo,
    '&layoutWrite=1',
  )
}

// ---- site settings --------------------------------------------------------
const current = fresh ? {} : await call('/api/globals/settings?depth=0&draft=true', { token })
if (current.siteName && !values.update) count('settings', 'skip')
else if (wanted('settings')) {
  count('settings', current.siteName ? 'update' : 'create')
  if (!dry) {
    const s = fixture.settings
    const links = (list, locale, rows) =>
      list.map((l, i) => ({
        ...(rows?.[i]?.id ? { id: rows[i].id } : {}),
        label: l.label?.[locale] ?? (locale === 'en' ? null : ''),
        href: l.href?.[locale] ?? (locale === 'en' ? null : ''),
      }))
    const cta = (locale) => links([s.cta], locale)[0]
    const saved = await call('/api/globals/settings?locale=vi&depth=0', {
      method: 'POST',
      token,
      json: {
        siteName: s.siteName,
        logo: rel(s.logoId),
        nav: links(s.nav, 'vi'),
        cta: cta('vi'),
        footerText: s.footerText.vi,
        footerLinks: links(s.footerLinks, 'vi'),
        social: s.social,
        tokens: s.tokens,
        formEndpoint: s.formEndpoint,
        _status: 'published',
      },
    })
    const row = saved.result ?? saved
    await call('/api/globals/settings?locale=en&depth=0', {
      method: 'POST',
      token,
      json: {
        nav: links(s.nav, 'en', row.nav),
        cta: cta('en'),
        footerText: s.footerText.en ?? null,
        footerLinks: links(s.footerLinks, 'en', row.footerLinks),
        _status: 'published',
      },
    })
  }
}

console.log(dry ? 'CHẠY THỬ (không ghi gì):' : 'Kết quả:')
console.table(report)
if (failures.length) {
  console.error(`${failures.length} lỗi:\n${failures.slice(0, 30).join('\n')}`)
  process.exitCode = 1
}
