// Server code imports types only from @dd/ui: its blocks are React client code.
import { SCHEMA_VERSION, type Localized, type Media, type PostTopic, type RichBlock, type Snapshot } from '@dd/ui/types'
import type { Payload } from 'payload'

import { mediaIdsIn, sanitizeDesignCss, sanitizeDesignHtml, type Design, type Designs } from './design'
import { collectStrings } from './refs'

type Doc = Record<string, any>

const loc = (v: any): Localized => ({ vi: v?.vi ?? '', ...(v?.en ? { en: v.en } : {}) })
const opt = <T extends object>(key: string, value: unknown): T =>
  (value === null || value === undefined || value === '' ? {} : { [key]: value }) as T
const rel = (v: any): string => (typeof v === 'object' && v ? v.id : (v ?? ''))

/** Extra property read by the site: the entry exists in these languages only. */
const only = (v: unknown): { locales?: ('vi' | 'en')[] } =>
  Array.isArray(v) && v.length === 1 ? { locales: v as ('vi' | 'en')[] } : {}

const richBlock =(b: Doc): RichBlock => {
  switch (b.blockType) {
    case 'heading':
      return { type: 'heading', level: b.level === '3' ? 3 : 2, text: b.text }
    case 'list':
      return { type: 'list', items: (b.items ?? []).map((i: Doc) => i.text) }
    case 'image':
      return { type: 'image', mediaId: rel(b.media), ...opt<{ caption?: string }>('caption', b.caption) }
    case 'embed':
      return { type: 'embed', url: b.url, ...opt<{ title?: string }>('title', b.title) }
    default:
      return { type: 'paragraph', text: b.text ?? '' }
  }
}

const body = (v: any): Localized<RichBlock[]> => ({
  vi: (v?.vi ?? []).map(richBlock),
  ...(v?.en?.length ? { en: v.en.map(richBlock) } : {}),
})

const seo = (v: Doc | undefined) => {
  const out = {
    // Either language alone counts: an English-only SEO text must not be dropped.
    ...(v?.title?.vi || v?.title?.en ? { title: loc(v.title) } : {}),
    ...(v?.description?.vi || v?.description?.en ? { description: loc(v.description) } : {}),
    ...opt<{ imageId?: string }>('imageId', rel(v?.image)),
  }
  return Object.keys(out).length ? { seo: out } : {}
}

/** Markup and styles only, cleaned; the editor's project JSON never leaves the CMS. */
const publicDesign = (designs: Designs | undefined) => {
  const clean = (d: Design) => ({ html: sanitizeDesignHtml(d.html), css: sanitizeDesignCss(d.css) })
  return {
    vi: designs?.vi ? clean(designs.vi) : { html: '', css: '' },
    ...(designs?.en?.html ? { en: clean(designs.en) } : {}),
  }
}

export function toMedia(m: Doc): Media {
  const variants = Object.values<Doc>(m.sizes ?? {})
    .filter((s) => s?.filename && s.width)
    .map((s) => ({ url: `/media/${s.filename}`, width: s.width as number }))
  if (variants.length && m.width) variants.push({ url: `/media/${m.filename}`, width: m.width })
  variants.sort((a, b) => a.width - b.width)
  return {
    id: m.id,
    kind: m.kind === 'video' ? 'video' : 'image',
    url: `/media/${m.filename}`,
    ...opt<{ width?: number }>('width', m.width),
    ...opt<{ height?: number }>('height', m.height),
    alt: loc(m.alt),
    ...(variants.length ? { variants } : {}),
    ...opt<{ posterId?: string }>('posterId', rel(m.poster)),
  }
}

/**
 * The portable snapshot the public site is built from.
 * `draft: false` = published content only; `draft: true` = newest drafts (editor, preview).
 * `allMedia` keeps unreferenced media (the editor needs the whole library).
 */
export async function buildSnapshot(
  payload: Payload,
  { draft, releaseId, allMedia = false }: { draft: boolean; releaseId: string; allMedia?: boolean },
): Promise<Snapshot> {
  const all = async (collection: 'projects' | 'posts' | 'testimonials' | 'partners' | 'pages' | 'media', sort: string) =>
    (
      await payload.find({
        collection,
        draft,
        locale: 'all',
        depth: 0,
        pagination: false,
        sort,
        ...(!draft && collection !== 'media' ? { where: { _status: { equals: 'published' } } } : {}),
      })
    ).docs as unknown as Doc[]

  const s = (await payload.findGlobal({ slug: 'settings', draft, locale: 'all', depth: 0 })) as unknown as Doc
  if (!draft && s._status !== 'published') {
    throw new Error('Cài đặt website chưa được duyệt đăng (publish). Vào "Cài đặt website" và bấm Publish.')
  }

  const link = (l: Doc) => ({ label: loc(l?.label), href: loc(l?.href) })
  const content = {
    settings: {
      siteName: s.siteName ?? '',
      logoId: rel(s.logo),
      nav: (s.nav ?? []).map(link),
      cta: link(s.cta),
      footerText: loc(s.footerText),
      footerLinks: (s.footerLinks ?? []).map(link),
      social: (s.social ?? []).map((x: Doc) => ({ label: x.label ?? '', href: x.href ?? '' })),
      tokens: {
        colorPrimary: s.tokens?.colorPrimary ?? '',
        colorAccent: s.tokens?.colorAccent ?? '',
        colorText: s.tokens?.colorText ?? '',
        colorBg: s.tokens?.colorBg ?? '',
        fontHeading: s.tokens?.fontHeading ?? '',
        fontBody: s.tokens?.fontBody ?? '',
      },
      // A server sets this once; the address typed in the settings is for local instances.
      formEndpoint: process.env.FORM_ENDPOINT || (s.formEndpoint ?? ''),
    },
    projects: (await all('projects', 'order')).map((p) => ({
      id: p.id,
      slug: loc(p.slug),
      title: loc(p.title),
      summary: loc(p.summary),
      coverId: rel(p.cover),
      galleryIds: (p.gallery ?? []).map(rel),
      ...opt<{ trailerUrl?: string }>('trailerUrl', p.trailerUrl),
      category: p.category,
      featured: Boolean(p.featured),
      order: p.order ?? 0,
      body: body(p.body),
      ...seo(p.seo),
      ...only(p.onlyIn),
    })),
    posts: (await all('posts', '-date')).map((p) => ({
      id: p.id,
      ...only(p.onlyIn),
      slug: loc(p.slug),
      title: loc(p.title),
      excerpt: loc(p.excerpt),
      coverId: rel(p.cover),
      date: p.date,
      ...opt<{ topic?: PostTopic }>('topic', p.topic),
      body: body(p.body),
      ...seo(p.seo),
    })),
    testimonials: (await all('testimonials', 'order')).map((t) => ({
      id: t.id,
      quote: loc(t.quote),
      author: t.author,
      role: loc(t.role),
      ...opt<{ avatarId?: string }>('avatarId', rel(t.avatar)),
      order: t.order ?? 0,
    })),
    partners: (await all('partners', 'order')).map((p) => ({
      id: p.id,
      name: p.name,
      logoId: rel(p.logo),
      ...opt<{ url?: string }>('url', p.url),
      order: p.order ?? 0,
    })),
    pages: (await all('pages', 'createdAt')).map((p) => ({
      id: p.id,
      kind: p.kind,
      slug: loc(p.slug),
      title: loc(p.title),
      ...seo(p.seo),
      // A page moved to the studio keeps its old layout in the CMS as a way back; the site does not need it.
      layout: (p.engine !== 'grapes' && p.layout) || { root: { props: {} }, content: [] },
      ...(p.engine === 'grapes' ? { engine: 'grapes' as const, design: publicDesign(p.design) } : {}),
    })),
  }

  const library = (await all('media', 'filename')).map((m) => toMedia(m))
  let used = library
  if (!allMedia) {
    const strings = [...collectStrings(content)]
    for (const page of content.pages) {
      for (const d of Object.values(page.design ?? {})) strings.push(...mediaIdsIn(d.html))
    }
    const wanted = new Set(
      library.filter((m) => strings.some((x) => x === m.id || x.includes(m.url))).map((m) => m.id),
    )
    for (const m of library) if (wanted.has(m.id) && m.posterId) wanted.add(m.posterId)
    used = library.filter((m) => wanted.has(m.id))
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    release: { id: releaseId, createdAt: new Date().toISOString(), preview: draft },
    media: Object.fromEntries(used.map((m) => [m.id, m])),
    ...content,
  }
}
