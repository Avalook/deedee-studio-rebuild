// Old addresses kept punctuation in project names (bartali's-bicycle, general,-please-…, fate-&-destiny);
// the new ones do not. Returns { to, status } for an old address that has a page under its new name, else null.
import { resolveFile, segments } from './resolve.mjs'

const tidy = (part, and) =>
  part
    .normalize('NFC')
    .replace(/&/g, and)
    .replace(/['’"“”:;,.!?()[\]+]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')

// Second copies of a page on the old site. /aboutus and /careers were drafts of /studio and /carrers;
// /blog already forwarded to /news, and /explore was the blog's earlier name.
export const SAME_PAGE = { aboutus: 'studio', careers: 'carrers', activities: 'news', blog: 'news', explore: 'news' }

export async function legacyTarget(root, urlPath) {
  const parts = segments(urlPath)
  if (!parts?.length) return null
  const address = (list) => `/${list.map(encodeURIComponent).join('/')}`
  const lang = parts[0] === 'en' ? ['en'] : []
  const [name, tab, ...rest] = parts.slice(lang.length)
  if (!rest.length) {
    if (name === 'portfolio-tabs' && /^\d$/.test(tab ?? '') && (await resolveFile(root, address([...lang, 'our-work']))))
      return { to: `${address([...lang, 'our-work'])}?tab=${tab}`, status: 301 }
    if (!tab && Object.hasOwn(SAME_PAGE, name ?? '') && (await resolveFile(root, address([...lang, SAME_PAGE[name]]))))
      return { to: address([...lang, SAME_PAGE[name]]), status: 301 }
  }
  if (name === 'explore' && rest.length && (await resolveFile(root, address([...lang, 'news'])))) return { to: address([...lang, 'news']), status: 301 }
  // "k+" became "k-plus" in the new names.
  const spellings = [parts, parts.map((p) => tidy(p, 'and')), parts.map((p) => tidy(p, '')), parts.map((p) => tidy(p.replace(/\+/g, '-plus'), 'and'))]
  for (const list of spellings.slice(1)) {
    if (address(list) !== address(parts) && (await resolveFile(root, address(list)))) return { to: address(list), status: 301 }
  }
  // Some projects and posts exist in English only. Temporary: a Vietnamese page may still be written.
  if (parts[0] === 'all-project' || parts[0] === 'post') {
    for (const list of spellings) {
      const english = address(['en', ...list])
      if (await resolveFile(root, english)) return { to: english, status: 302 }
    }
  }
  return null
}
