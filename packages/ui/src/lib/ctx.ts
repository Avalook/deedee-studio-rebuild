// Helpers over RenderContext. Blocks hold ids and queries; everything visible is resolved here.
import type { Localized, Locale, Media, Post, Project, RenderContext, Snapshot } from '../types'

/** The public renderer adds the current path (and its other-language twin) for nav and language switch. */
export type Ctx = RenderContext & { path?: string; alternate?: string; editing?: boolean }

const EMPTY: Snapshot = {
  schemaVersion: 1,
  release: { id: 'none', createdAt: '', preview: true },
  settings: {
    siteName: '', logoId: '', nav: [], cta: { label: { vi: '' }, href: { vi: '/' } }, footerText: { vi: '' },
    footerLinks: [], social: [], formEndpoint: '',
    tokens: { colorPrimary: '', colorAccent: '', colorText: '', colorBg: '', fontHeading: '', fontBody: '' },
  },
  media: {}, projects: [], posts: [], testimonials: [], partners: [], pages: [],
}

/**
 * Puck 0.24 walks every plain object in a component's props before each render, including puck.metadata: with a
 * real snapshot (2000 media) that cost ~400 ms per page. It skips objects that have `$$typeof`, so the snapshot
 * gets a hidden one (not enumerable: invisible to JSON, spread and Object.keys).
 */
export function shield<T extends object>(snapshot: T): T {
  if (!('$$typeof' in snapshot) && Object.isExtensible(snapshot)) {
    Object.defineProperty(snapshot, '$$typeof', { value: 'dd.snapshot', enumerable: false })
  }
  return snapshot
}

export function ctxOf(puck: { metadata?: Record<string, any>; isEditing?: boolean } | undefined): Ctx {
  const meta = puck?.metadata ?? {}
  if (meta.snapshot) shield(meta.snapshot as Snapshot)
  return {
    ...meta,
    editing: Boolean(puck?.isEditing),
    snapshot: (meta.snapshot as Snapshot) ?? EMPTY,
    locale: (meta.locale as Locale) ?? 'vi',
  } as Ctx
}

/** No English words: the Vietnamese ones show. For words that must be absent in English, the English field holds one space. */
export function t(value: Localized | string | undefined | null, locale: Locale): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  return (locale === 'en' ? value.en || value.vi : value.vi) ?? ''
}

/** Internal links get the /en prefix in English unless an explicit English href is given. */
export function href(value: Localized | string | undefined, locale: Locale): string {
  if (!value) return '#'
  if (typeof value !== 'string' && locale === 'en' && value.en) return safeUrl(value.en)
  const base = typeof value === 'string' ? value : value.vi
  if (locale === 'en' && base?.startsWith('/') && !base.startsWith('/en/') && base !== '/en') {
    return safeUrl(base === '/' ? '/en/' : `/en${base}`)
  }
  return safeUrl(base)
}

export function safeUrl(url: string | undefined): string {
  if (!url) return '#'
  return /^(\/(?!\/)|#|\?|https?:|mailto:|tel:)/i.test(url.trim()) ? url.trim() : '#'
}

export const media = (ctx: Ctx, id: string | undefined): Media | undefined => (id ? ctx.snapshot.media[id] : undefined)

export const projectPath = (p: Project, locale: Locale) => `${locale === 'en' ? '/en' : ''}/all-project/${t(p.slug, locale)}`
export const postPath = (p: Post, locale: Locale) => `${locale === 'en' ? '/en' : ''}/post/${t(p.slug, locale)}`

/** `locales`: the languages a post/project exists in. Absent = both. */
export const inLocale = (item: { locales?: Locale[] }, locale: Locale) => !item.locales?.length || item.locales.includes(locale)
export const sortedProjects = (ctx: Ctx) => ctx.snapshot.projects.filter((p) => inLocale(p, ctx.locale)).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
export const sortedPosts = (ctx: Ctx) => ctx.snapshot.posts.filter((p) => inLocale(p, ctx.locale)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))

/** ids as stored by the editor: array fields give [{ id }]. */
export function pick<T extends { id: string }>(all: T[], refs: { ref?: string }[] | undefined): T[] {
  const byId = new Map(all.map((item) => [item.id, item]))
  return (refs ?? []).map((r) => byId.get(r.ref ?? '')).filter((x): x is T => Boolean(x))
}

export const CATEGORY_LABEL: Record<string, string> = { series: 'Long-form', tvc: 'Short-form', mv: 'Music video', game: 'Games', other: 'Originals' }
