// Snapshot -> list of routes, each rendered to static HTML with Puck's server <Render>. No React reaches the browser.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Render } from '@puckeditor/core/rsc'
import { migrateLayout, puckConfig, shield, type Ctx } from '@dd/ui'
import { blockHtml, blockProps, renderDesignPage } from '@dd/ui/grapes'
import type { Locale, Localized, Page, Snapshot } from '@dd/ui/types'
import archives from '../data/archives.json'

export function loadSnapshot(): Snapshot {
  const file = resolve(process.env.SNAPSHOT || 'fixtures/snapshot.json')
  return shield(JSON.parse(readFileSync(file, 'utf8')) as Snapshot)
}

export type Route = {
  path: string
  alternate: string
  locale: Locale
  page: Page
  currentProjectId?: string
  currentPostId?: string
  title: string
  description: string
  imageId?: string
}

const pick = (value: Localized | undefined, locale: Locale) => (value ? (locale === 'en' ? value.en || value.vi : value.vi) : '')
const join = (locale: Locale, rest: string) => (locale === 'en' ? (rest ? `/en/${rest}` : '/en/') : `/${rest}`)

export function routes(snapshot: Snapshot): Route[] {
  const out: Route[] = []
  const taken = new Set<string>()
  const add = (rest: Record<Locale, string>, page: Page, extra: (locale: Locale) => Partial<Route> & { title: string; description: string }, only?: Locale[]) => {
    for (const locale of only?.length ? only : (['vi', 'en'] as const)) {
      const path = join(locale, rest[locale])
      if (taken.has(path)) throw new Error(`Duplicate route ${path}`)
      taken.add(path)
      const other = locale === 'vi' ? 'en' : 'vi'
      // Without a twin, the language switch goes to the other home page.
      const alternate = join(other, only?.length && !only.includes(other) ? '' : rest[other])
      out.push({ path, alternate, locale, page, ...extra(locale) })
    }
  }
  const locales = (item: object) => (item as { locales?: Locale[] }).locales
  const site = snapshot.settings.siteName
  const titled = (title: string) => (title && title !== site ? `${title} | ${site}` : site)
  const template = (kind: Page['kind']) => snapshot.pages.find((p) => p.kind === kind)

  for (const page of snapshot.pages) {
    if (page.kind === 'project-template' || page.kind === 'post-template') continue
    add({ vi: page.slug.vi, en: page.slug.en || page.slug.vi }, page, (l) => ({
      title: pick(page.seo?.title, l) || titled(pick(page.title, l)),
      description: pick(page.seo?.description, l),
      imageId: page.seo?.imageId,
    }))
  }
  const projectPage = template('project-template')
  if (projectPage) {
    for (const p of snapshot.projects) {
      add({ vi: `all-project/${p.slug.vi}`, en: `all-project/${p.slug.en || p.slug.vi}` }, projectPage, (l) => ({
        currentProjectId: p.id, title: pick(p.seo?.title, l) || titled(pick(p.title, l)), description: pick(p.seo?.description, l), imageId: p.seo?.imageId || p.coverId,
      }), locales(p))
    }
  }
  const postPage = template('post-template')
  if (postPage) {
    for (const p of snapshot.posts) {
      add({ vi: `post/${p.slug.vi}`, en: `post/${p.slug.en || p.slug.vi}` }, postPage, (l) => ({
        currentPostId: p.id, title: pick(p.seo?.title, l) || titled(pick(p.title, l)), description: pick(p.seo?.description, l) || pick(p.excerpt, l), imageId: p.seo?.imageId || p.coverId,
      }), locales(p))
    }
  }
  // Old category and tag addresses: the news page's card grid, limited to the posts that page used to list.
  const news = snapshot.pages.find((p) => p.slug.vi === 'news')
  if (news) {
    const cards = (locale: Locale) => {
      const design = (locale === 'en' && news.design?.en) || news.design?.vi
      return design ? blockProps(design.html, 'NewsList') : (news.layout?.content.find((b) => b.type === 'NewsList')?.props ?? {})
    }
    const known = new Set(snapshot.posts.map((p) => p.id))
    for (const archive of archives) {
      const posts = archive.posts.filter((id) => known.has(id))
      if (!posts.length) continue
      const locale: Locale = archive.path.startsWith('en/') ? 'en' : 'vi'
      const rest = archive.path.replace(/^en\//, '')
      const heading = { vi: archive.title, en: archive.title }
      const html = blockHtml('NewsList', { ...cards(locale), titleBig: heading, look: 'page', source: 'ids', posts: posts.map((ref) => ({ ref })) })
      const page: Page = { ...news, engine: 'grapes', design: { vi: { html, css: '' } } }
      add({ vi: rest, en: rest }, page, () => ({ title: titled(archive.title), description: '' }), [locale])
    }
  }
  return out
}

export function renderBody(snapshot: Snapshot, route: Route): string {
  const metadata: Ctx = {
    snapshot, locale: route.locale, path: route.path, alternate: route.alternate,
    currentProjectId: route.currentProjectId, currentPostId: route.currentPostId,
  }
  if (route.page.engine === 'grapes') {
    const design = (route.locale === 'en' && route.page.design?.en) || route.page.design?.vi
    return renderDesignPage(design ?? { html: '', css: '' }, metadata)
  }
  const data = migrateLayout(route.page.layout, snapshot.schemaVersion)
  return renderToStaticMarkup(createElement(Render, { config: puckConfig, data, metadata }))
}
