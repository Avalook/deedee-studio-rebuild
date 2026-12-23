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

export async function legacyTarget(root, urlPath) {
  const parts = segments(urlPath)
  if (!parts?.length) return null
  const spellings = [parts, parts.map((p) => tidy(p, 'and')), parts.map((p) => tidy(p, ''))]
  const address = (list) => `/${list.map(encodeURIComponent).join('/')}`
  for (const list of spellings.slice(1)) {
    if (address(list) !== address(parts) && (await resolveFile(root, address(list)))) return { to: address(list), status: 301 }
  }
  // Some projects exist in English only. Temporary: a Vietnamese page may still be written.
  if (parts[0] !== 'en' && parts[0] === 'all-project') {
    for (const list of spellings) {
      const english = address(['en', ...list])
      if (await resolveFile(root, english)) return { to: english, status: 302 }
    }
  }
  return null
}
