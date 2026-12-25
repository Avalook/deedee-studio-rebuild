import type { PayloadRequest } from 'payload'

/** Every string found anywhere in a value: relationship ids, ids inside layout JSON, URLs. */
export function collectStrings(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') out.add(value)
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out)
  else if (value && typeof value === 'object')
    for (const v of Object.values(value)) collectStrings(v, out)
  return out
}

const COLLECTIONS = ['projects', 'posts', 'testimonials', 'partners', 'pages', 'templates', 'media'] as const

const NAMES: Record<(typeof COLLECTIONS)[number], string> = {
  projects: 'Dự án',
  posts: 'Bài viết',
  testimonials: 'Nhận xét',
  partners: 'Đối tác',
  pages: 'Trang',
  templates: 'Mẫu',
  media: 'Ảnh',
}

/** Where is this media used, in either the published or the newest draft content? */
export async function findReferences(
  req: PayloadRequest,
  mediaId: string,
  filenames: string[],
): Promise<string[]> {
  const needles = [mediaId, ...filenames.filter(Boolean).map((f) => `/media/${f}`)]
  const uses = (doc: unknown) => {
    const strings = collectStrings(doc)
    // Substring match as well, so srcset-like or CSS url() strings inside layouts count.
    return needles.some((n) => strings.has(n) || [...strings].some((s) => s.includes(n)))
  }
  const found = new Set<string>()
  for (const collection of COLLECTIONS) {
    for (const draft of [false, true]) {
      const { docs } = await req.payload.find({
        collection,
        draft,
        depth: 0,
        locale: 'all',
        pagination: false,
        req,
      })
      for (const doc of docs as unknown as Record<string, any>[]) {
        if (collection === 'media' && doc.id === mediaId) continue
        if (uses(doc)) {
          const label = doc.title?.vi ?? doc.name ?? doc.author ?? doc.filename ?? doc.id
          found.add(`${NAMES[collection]}: ${label}`)
        }
      }
    }
  }
  // Older versions count too: restoring one must not publish a page with a missing file.
  for (const collection of COLLECTIONS) {
    if (!req.payload.collections[collection].config.versions) continue
    const { docs } = await req.payload.findVersions({ collection, depth: 0, locale: 'all', pagination: false, req })
    for (const { version, parent } of docs as unknown as { version: Record<string, any>; parent: unknown }[]) {
      if (uses(version)) found.add(`${NAMES[collection]}: ${version.title?.vi ?? version.name ?? version.author ?? parent} (phiên bản cũ)`)
    }
  }
  if (req.payload.config.globals.find((g) => g.slug === 'settings')?.versions) {
    const { docs } = await req.payload.findGlobalVersions({ slug: 'settings', depth: 0, locale: 'all', pagination: false, req })
    if (docs.some((v: any) => uses(v.version))) found.add('Cài đặt website (phiên bản cũ)')
  }
  for (const draft of [false, true]) {
    const settings =await req.payload.findGlobal({
      slug: 'settings',
      draft,
      depth: 0,
      locale: 'all',
      req,
    })
    if (uses(settings)) found.add('Cài đặt website')
  }
  return [...found]
}
