// The one contract between CMS, publisher and public site. Change it here first.
import type { Data } from '@puckeditor/core'

export const SCHEMA_VERSION = 1

export type Locale = 'vi' | 'en'
/** vi is required; en falls back to vi when missing. */
export type Localized<T = string> = { vi: T; en?: T }

export type Media = {
  id: string
  kind: 'image' | 'video'
  /** Path on the public site, e.g. /media/chivalware-cover.webp */
  url: string
  width?: number
  height?: number
  alt: Localized
  /** Responsive renditions of an image, smallest first. */
  variants?: { url: string; width: number }[]
  /** Video only: id of the poster image in Snapshot.media */
  posterId?: string
}

export type RichBlock =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; mediaId: string; caption?: string }
  | { type: 'embed'; url: string; title?: string }

export type Seo = { title?: Localized; description?: Localized; imageId?: string }

export type ProjectCategory = 'tvc' | 'mv' | 'series' | 'game' | 'other'

export type Project = {
  id: string
  slug: Localized
  title: Localized
  summary: Localized
  coverId: string
  galleryIds: string[]
  trailerUrl?: string
  category: ProjectCategory
  featured: boolean
  order: number
  body: Localized<RichBlock[]>
  seo?: Seo
  /** Set when the entry exists in some languages only; absent means all of them. */
  locales?: Locale[]
}

/** The group of the news page a post is listed under. */
export type PostTopic = 'activity' | 'expert' | 'knowledge'

export type Post = {
  id: string
  slug: Localized
  title: Localized
  excerpt: Localized
  coverId: string
  /** ISO date */
  date: string
  topic?: PostTopic
  body: Localized<RichBlock[]>
  seo?: Seo
  locales?: Locale[]
}

export type Testimonial = { id: string; quote: Localized; author: string; role: Localized; avatarId?: string; order: number }
export type Partner = { id: string; name: string; logoId: string; url?: string; order: number }

export type NavItem = { label: Localized; href: Localized }

export type DesignTokens = {
  colorPrimary: string
  colorAccent: string
  colorText: string
  colorBg: string
  fontHeading: string
  fontBody: string
}

export type SiteSettings = {
  siteName: string
  logoId: string
  nav: NavItem[]
  cta: NavItem
  footerText: Localized
  footerLinks: NavItem[]
  social: { label: string; href: string }[]
  tokens: DesignTokens
  /** Where the public contact form posts to. */
  formEndpoint: string
}

export type PageKind = 'home' | 'portfolio' | 'landing' | 'project-template' | 'post-template'

export type Page = {
  id: string
  kind: PageKind
  /** '' for home. No leading slash. Unused for the two templates. */
  slug: Localized
  title: Localized
  seo?: Seo
  /** One layout shared by both languages; block text props are Localized. */
  layout: Data
  /** 'grapes': the page body is `design` instead of `layout`. Absent = Puck. */
  engine?: 'grapes'
  /** Sanitised markup per language; en falls back to vi. */
  design?: Localized<{ html: string; css: string }>
}

export type Snapshot = {
  schemaVersion: number
  release: { id: string; createdAt: string; preview: boolean }
  settings: SiteSettings
  media: Record<string, Media>
  projects: Project[]
  posts: Post[]
  testimonials: Testimonial[]
  partners: Partner[]
  pages: Page[]
}

/** Passed to Puck as `metadata`, by both the editor and the public renderer. */
export type RenderContext = {
  snapshot: Snapshot
  locale: Locale
  /** Set when rendering a project or post template. */
  currentProjectId?: string
  currentPostId?: string
}
