import { existsSync } from 'fs'
import path from 'path'
import { APIError, type Endpoint, type PayloadRequest } from 'payload'

import { canPublish } from '../access'
import { DESKTOP, isOnline } from '../desktop'
import { VAR_DIR } from '../paths'
import { busyId, previewToken, startJob, type Action } from '../lib/publisher'
import { buildSnapshot } from '../lib/snapshot'

const requireUser = (req: PayloadRequest) => {
  if (!req.user) throw new APIError('Cần đăng nhập.', 401, null, true)
}
const requirePublisher = (req: PayloadRequest) => {
  requireUser(req)
  if (!canPublish(req.user)) throw new APIError('Bạn không có quyền đăng website.', 403, null, true)
}

async function run(req: PayloadRequest, action: Action, target?: string) {
  const job = await startJob(req.payload, action, req.user!.id, target)
  if (!job) {
    return Response.json(
      { error: 'busy', message: 'Đang có một lượt build khác. Đợi xong rồi thử lại.', releaseId: busyId() },
      { status: 409 },
    )
  }
  return Response.json({ releaseId: job.id }, { status: 202 })
}

export const publishEndpoints: Endpoint[] = [
  {
    path: '/preview',
    method: 'post',
    handler: async (req) => {
      requireUser(req)
      return run(req, 'preview')
    },
  },
  {
    path: '/publish',
    method: 'post',
    handler: async (req) => {
      requirePublisher(req)
      return run(req, 'publish')
    },
  },
  {
    path: '/rollback',
    method: 'post',
    handler: async (req) => {
      requirePublisher(req)
      const { releaseId } = (await req.json!().catch(() => ({}))) as { releaseId?: string }
      const { docs } = await req.payload.find({
        collection: 'releases',
        where: { and: [{ id: { equals: releaseId ?? '' } }, { action: { equals: 'publish' } }] },
        limit: 1,
      })
      if (!docs[0] || !['superseded', 'live'].includes((docs[0] as any).status))
        throw new APIError('Chỉ quay lại được một bản đã đăng thành công.', 400, null, true)
      return run(req, 'rollback', releaseId)
    },
  },
  {
    path: '/status',
    method: 'get',
    handler: async (req) => {
      requireUser(req)
      const busy = busyId()
      // A CMS restart during a build leaves a "building" row behind.
      await req.payload.update({
        collection: 'releases',
        where: { and: [{ status: { equals: 'building' } }, { id: { not_equals: busy ?? '' } }] },
        data: {
          status: 'failed',
          error: DESKTOP ? 'Ứng dụng đã tắt giữa chừng. Bấm "Đăng website" lại cho chắc.' : 'CMS đã khởi động lại khi đang build.',
        },
      })
      const { docs } = await req.payload.find({ collection: 'releases', sort: '-createdAt', limit: 15, depth: 0 })
      const token = await previewToken()
      const live = docs.find((r: any) => r.status === 'live')
      return Response.json({
        busy,
        desktop: DESKTOP,
        online: live ? await isOnline(String(live.id)) : null,
        canPublish: canPublish(req.user),
        // On a server these are public addresses; locally they are ports on this machine.
        previewUrl: `${process.env.PREVIEW_URL || `http://localhost:${process.env.PREVIEW_PORT || 4501}`}/?token=${token}`,
        siteUrl: `${process.env.SITE_URL || `http://localhost:${process.env.STATIC_PORT || 4500}`}/`,
        releases: docs.map((r: any) => ({
          id: r.id,
          action: r.action,
          status: r.status,
          durationMs: r.durationMs,
          pageCount: r.pageCount,
          error: r.error,
          createdAt: r.createdAt,
          // Old copies are cleared from the disk: only these can be brought back.
          kept: existsSync(path.join(VAR_DIR,'releases', String(r.id), 'ok')),
        })),
      })
    },
  },
  {
    // Portable JSON for scripts/export.mjs; admins only because it includes drafts on request.
    path: '/export',
    method: 'get',
    handler: async (req) => {
      requireUser(req)
      if ((req.user as { role?: string }).role !== 'admin') throw new APIError('Chỉ quản trị.', 403, null, true)
      return Response.json(
        await buildSnapshot(req.payload, {
          draft: req.query?.draft === '1',
          releaseId: 'export',
          allMedia: true,
        }),
      )
    },
  },
]
