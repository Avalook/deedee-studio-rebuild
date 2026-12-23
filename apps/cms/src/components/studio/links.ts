// Addresses that exist on the site. A link to anything else stops the whole publish, so say it while editing.
import type { Snapshot } from '@dd/ui/types'

const tidy = (url: string) => url.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/'

export function siteLinks(snapshot: Snapshot): string[] {
  const links = new Set<string>(['/'])
  for (const page of snapshot.pages as any[]) {
    if (page.kind === 'home' || String(page.kind).endsWith('template')) continue
    if (page.slug?.vi) links.add(`/${page.slug.vi}`)
  }
  for (const item of snapshot.settings.nav) {
    const to = typeof item.href === 'string' ? item.href : item.href?.vi
    if (to?.startsWith('/')) links.add(tidy(to))
  }
  for (const p of snapshot.projects) links.add(`/all-project/${p.slug.vi}`)
  for (const p of snapshot.posts) links.add(`/post/${p.slug.vi}`)
  return [...links].sort()
}

/** Internal links in a design (buttons, links, block settings) that lead nowhere. */
export function unknownLinks(html: string, snapshot: Snapshot): string[] {
  const known = new Set(siteLinks(snapshot))
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const found = [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!)
  for (const node of doc.querySelectorAll('[data-dd-props]')) {
    try {
      JSON.parse(node.getAttribute('data-dd-props')!, (key, value) => {
        if (/href$/i.test(key)) found.push(typeof value === 'object' && value ? value.vi : value)
        return value
      })
    } catch {}
  }
  return [...new Set(found.filter((url) => typeof url === 'string' && url && !/^(https?:|mailto:|tel:|#)/i.test(url)))].filter((url) => {
    const path = tidy(url).replace(/^\/en(?=\/|$)/, '') || '/'
    return !url.startsWith('/') || !known.has(path)
  })
}
