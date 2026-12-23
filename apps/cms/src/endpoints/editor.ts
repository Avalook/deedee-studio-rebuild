import { randomUUID } from 'crypto'
import { APIError, type Endpoint, type PayloadRequest } from 'payload'

import { canPublish } from '../access'
import { sanitizeDesignCss, sanitizeDesignHtml, sanitizeProject } from '../lib/design'

const blank = () => ({ root: { props: {} }, content: [] })

// One CMS process: a promise chain per page makes "compare version, then write" atomic.
const chains = new Map<string, Promise<unknown>>()
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (chains.get(key) ?? Promise.resolve()).then(fn, fn)
  chains.set(
    key,
    next.then(
      () => {},
      () => {},
    ),
  )
  return next
}

const requireUser = (req: PayloadRequest) => {
  if (!req.user) throw new APIError('Phiên đăng nhập đã hết. Hãy đăng nhập lại.', 401, null, true)
}
const body = async (req: PayloadRequest): Promise<any> => {
  try {
    return await req.json!()
  } catch {
    throw new APIError('Dữ liệu gửi lên không hợp lệ.', 400, null, true)
  }
}
const pageId = (req: PayloadRequest) => String(req.routeParams?.id)

const latest = (req: PayloadRequest, id: string) =>
  req.payload.findByID({
    collection: 'pages',
    id,
    draft: true,
    depth: 0,
    locale: 'all',
    overrideAccess: false,
    user: req.user,
  }) as Promise<any>

async function assertNotStale(req: PayloadRequest, id: string, baseUpdatedAt: unknown) {
  const doc = await latest(req, id)
  if (doc.updatedAt !== baseUpdatedAt) {
    return Response.json(
      {
        error: 'conflict',
        message:
          'Trang này đã được người khác lưu một phiên bản mới hơn sau khi bạn mở. Bản của bạn CHƯA được lưu và không ghi đè gì. Hãy tải lại trang để lấy bản mới nhất (bản của bạn được giữ trong trình duyệt).',
        updatedAt: doc.updatedAt,
      },
      { status: 409 },
    )
  }
  return null
}

async function copyPage(req: PayloadRequest, source: any, title: { vi: string; en?: string }, slug: { vi: string; en?: string }) {
  const id = randomUUID()
  const common = { overrideAccess: false, user: req.user, draft: true } as const
  await req.payload.create({
    collection: 'pages',
    locale: 'vi',
    ...common,
    data: {
      id,
      title: title.vi,
      slug: slug.vi,
      kind: source.kind,
      layout: source.layout ?? blank(),
      schemaVersion: source.schemaVersion ?? 1,
      engine: source.engine ?? 'puck',
      design: source.design ?? null,
    },
  })
  if (title.en || slug.en) {
    await req.payload.update({
      collection: 'pages',
      id,
      locale: 'en',
      ...common,
      data: { title: title.en, slug: slug.en },
      context: { layoutWrite: false },
    })
  }
  return id
}

export const editorEndpoints: Endpoint[] = [
  {
    path: '/editor-new',
    method: 'post',
    handler: async (req) => {
      requireUser(req)
      const { title, slug, engine } = await body(req)
      if (!title || !slug) throw new APIError('Cần tiêu đề và đường dẫn.', 400, null, true)
      const id = await copyPage(
        req,
        { kind: 'landing', layout: blank(), engine: engine === 'puck' ? 'puck' : 'grapes' },
        { vi: title },
        { vi: slug },
      )
      return Response.json({ id })
    },
  },
  {
    path: '/:id/editor-duplicate',
    method: 'post',
    handler: async (req) => {
      requireUser(req)
      const source = await latest(req, pageId(req))
      const suffix = `ban-sao-${Date.now().toString(36)}`
      const newId = await copyPage(
        req,
        { ...source, kind: source.kind === 'home' ? 'landing' : source.kind },
        { vi: `${source.title?.vi} (bản sao)`, en: source.title?.en ? `${source.title.en} (copy)` : undefined },
        {
          vi: `${source.slug?.vi || 'trang'}-${suffix}`,
          en: source.slug?.en ? `${source.slug.en}-${suffix}` : undefined,
        },
      )
      return Response.json({ id: newId })
    },
  },
  {
    path: '/:id/editor-save',
    method: 'post',
    handler: async (req) => {
      requireUser(req)
      const { layout, baseUpdatedAt, approve } = await body(req)
      if (!layout || !Array.isArray(layout.content) || typeof layout.root !== 'object')
        throw new APIError('Bố cục không hợp lệ.', 400, null, true)
      if (approve && !canPublish(req.user))
        throw new APIError('Bạn không có quyền duyệt đăng.', 403, null, true)
      const id = pageId(req)
      return withLock(id, async () => {
        const stale = await assertNotStale(req, id, baseUpdatedAt)
        if (stale) return stale
        if ((await latest(req, id)).engine === 'grapes')
          throw new APIError('Trang này soạn bằng Studio (GrapesJS); trình soạn Puck không đổi được website của trang.', 400, null, true)
        req.context.layoutWrite = true
        await req.payload.update({
          collection: 'pages',
          id,
          draft: !approve,
          data: { layout, schemaVersion: 1, _status: approve ? 'published' : 'draft' },
          overrideAccess: false,
          user: req.user,
          req,
        })
        const doc = await latest(req, id)
        return Response.json({ updatedAt: doc.updatedAt, status: doc._status })
      })
    },
  },
  {
    // GrapesJS studio: same lock, stale check, draft / approve rules and version history as the Puck editor.
    path: '/:id/design-save',
    method: 'post',
    handler: async (req) => {
      requireUser(req)
      // `remove` drops the separate English layout: English then follows the Vietnamese one again.
      const { locale, project, html, css, baseUpdatedAt, approve, remove } = await body(req)
      if (remove ? locale !== 'en' || approve : !['vi', 'en'].includes(locale) || !project || typeof html !== 'string' || typeof css !== 'string')
        throw new APIError('Thiết kế không hợp lệ.', 400, null, true)
      if (approve && !canPublish(req.user))
        throw new APIError('Bạn không có quyền duyệt đăng.', 403, null, true)
      const id = pageId(req)
      return withLock(id, async () => {
        const stale = await assertNotStale(req, id, baseUpdatedAt)
        if (stale) return stale
        const current = await latest(req, id)
        // The engine is chosen when a page is made: a studio draft must not take a Puck page away from Puck.
        if (current.engine !== 'grapes') throw new APIError('Trang này soạn bằng trình Puck, không lưu được từ Studio.', 400, null, true)
        const design = { ...(current.design ?? {}) }
        if (remove) delete design.en
        else design[locale as 'vi' | 'en'] = { project: sanitizeProject(project), html: sanitizeDesignHtml(html), css: sanitizeDesignCss(css) }
        req.context.layoutWrite = true
        const write = (value: unknown, publish: boolean) =>
          req.payload.update({
            collection: 'pages',
            id,
            draft: !publish,
            data: { design: value, engine: 'grapes', _status: publish ? 'published' : 'draft' } as never,
            overrideAccess: false,
            user: req.user,
            req,
          })
        if (approve) {
          // Approving one language must not release the other one's unreviewed draft.
          const other = locale === 'vi' ? 'en' : 'vi'
          const live = (await req.payload.findByID({ collection: 'pages', id, draft: false, depth: 0, req })) as any
          // With a shared layout (no English design in the draft) approving Vietnamese releases the translations too.
          const kept = live._status === 'published' && current.design?.[other] ? live.design?.[other] : undefined
          // Vietnamese is the default the site falls back to; without it the page would go out empty.
          if (locale === 'en' && !kept) throw new APIError('Hãy duyệt bản tiếng Việt trước, rồi mới duyệt bản EN.', 400, null, true)
          await write({ [locale]: design[locale], ...(kept ? { [other]: kept } : {}) }, true)
          const pending = current.design?.[other]
          if (pending && JSON.stringify(pending) !== JSON.stringify(kept)) await write(design, false)
        } else await write(design, false)
        const doc = await latest(req, id)
        return Response.json({ updatedAt: doc.updatedAt, status: doc._status })
      })
    },
  },
  {
    path: '/:id/editor-versions',
    method: 'get',
    handler: async (req) => {
      requireUser(req)
      const { docs } = await req.payload.findVersions({
        collection: 'pages',
        where: { parent: { equals: pageId(req) } },
        sort: '-updatedAt',
        limit: 50,
        depth: 0,
        overrideAccess: false,
        user: req.user,
      })
      return Response.json({
        versions: docs.map((v: any) => ({
          id: v.id,
          updatedAt: v.updatedAt,
          status: v.version?._status,
          engine: v.version?.engine ?? 'puck',
          blocks: v.version?.layout?.content?.length ?? 0,
        })),
      })
    },
  },
  {
    path: '/:id/editor-restore',
    method: 'post',
    handler: async (req) => {
      requireUser(req)
      const { versionId, baseUpdatedAt } = await body(req)
      const id = pageId(req)
      return withLock(id, async () => {
        const stale = await assertNotStale(req, id, baseUpdatedAt)
        if (stale) return stale
        const version: any = await req.payload.findVersionByID({
          collection: 'pages',
          id: versionId,
          depth: 0,
          overrideAccess: false,
          user: req.user,
        })
        if (String(version.parent) !== id) throw new APIError('Phiên bản không thuộc trang này.', 400, null, true)
        // The editor restores the layout only, as a new draft: the live site does not change until
        // someone approves and publishes. (payload.restoreVersion's local API drops `draft`, so it
        // would write the published row.) Restoring every field stays in the admin "Versions" tab.
        req.context.layoutWrite = true
        await req.payload.update({
          collection: 'pages',
          id,
          draft: true,
          data: {
            layout: version.version.layout ?? blank(),
            schemaVersion: version.version.schemaVersion ?? 1,
            engine: version.version.engine ?? 'puck',
            design: version.version.design ?? null,
            _status: 'draft',
          },
          overrideAccess: false,
          user: req.user,
          req,
        })
        const doc = await latest(req, id)
        return Response.json({ updatedAt: doc.updatedAt, layout: doc.layout, status: doc._status })
      })
    },
  },
]
