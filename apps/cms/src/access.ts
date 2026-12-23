import { randomUUID } from 'crypto'
import {
  APIError,
  type Access,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeOperationHook,
  type CollectionSlug,
  type Field,
  type GlobalBeforeOperationHook,
  type PayloadRequest,
} from 'payload'

export type Role = 'admin' | 'editor' | 'designer'
type U = { id: number | string; role?: Role; canPublish?: boolean } | null | undefined

const role = (req: PayloadRequest) => (req.user as U)?.role

export const canPublish = (user: unknown): boolean => {
  const u = user as U
  return u?.role === 'admin' || (u?.role === 'editor' && Boolean(u.canPublish))
}

export const loggedIn: Access = ({ req }) => Boolean(req.user)
export const isAdmin: Access = ({ req }) => role(req) === 'admin'
export const adminOrEditor: Access = ({ req }) => ['admin', 'editor'].includes(role(req) ?? '')
export const anyRole: Access = ({ req }) => ['admin', 'editor', 'designer'].includes(role(req) ?? '')

/** Stable text ids: import scripts choose them, the admin gets a UUID. */
export const idField: Field = { name: 'id', type: 'text', required: true, admin: { hidden: true } }

export const assignId: CollectionBeforeOperationHook = ({ args, operation }) => {
  if (operation === 'create') {
    const data = (args.data ??= {}) as Record<string, unknown>
    if (!data.id) data.id = randomUUID()
  }
  return args
}

const forbidden = () =>
  new APIError('Bạn không có quyền đăng (publish). Hãy dùng "Lưu nháp".', 403, null, true)

/**
 * Users without publish rights may only write drafts. Without `draft=true`
 * Payload writes straight to the published row, so that is refused too.
 */
function guardPublish(args: any, req: PayloadRequest) {
  if (!req.user || canPublish(req.user)) return
  if (args.draft !== true || args.publishAllLocales || args.publishSpecificLocale) throw forbidden()
  if (args.data?._status === 'published') throw forbidden()
  if (args.data) args.data._status = 'draft'
}

export const publishGuard: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (['create', 'update', 'restoreVersion'].includes(operation)) guardPublish(args, req)
  // An API update that does not say what it is must not take the live document off the site.
  const update = args as { data?: { _status?: string }; draft?: boolean }
  if (operation === 'update' && req.payloadAPI !== 'local' && update.data && update.data._status === undefined) update.draft = true
  return args
}

export const globalPublishGuard: GlobalBeforeOperationHook = ({ args, operation, req }) => {
  if (['update', 'restoreVersion'].includes(operation)) guardPublish(args, req)
  return args
}

/** Deleting something published removes it from the next release, so it needs publish rights. */
export const deleteGuard: CollectionBeforeDeleteHook = async ({ id, req, collection }) => {
  if (!req.user || canPublish(req.user)) return
  const doc = (await req.payload.findByID({
    collection: collection.slug as CollectionSlug,
    id,
    draft: false,
    depth: 0,
    req,
  })) as { _status?: string }
  if (doc?._status === 'published') throw forbidden()
}
