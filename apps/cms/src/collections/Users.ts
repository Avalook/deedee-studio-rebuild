import { APIError, type Access, type CollectionConfig, type FieldAccess } from 'payload'

import { isAdmin, loggedIn } from '../access'
import { DESKTOP } from '../desktop'

const selfOrAdmin: Access = ({ req }) => {
  if (!req.user) return false
  if ((req.user as { role?: string }).role === 'admin') return true
  return { id: { equals: req.user.id } }
}
const adminField: FieldAccess = ({ req }) => (req.user as { role?: string })?.role === 'admin'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Người dùng', plural: 'Người dùng' },
  admin: { useAsTitle: 'email', hidden: () => DESKTOP },
  auth: {
    // The app signs in by itself; a session that ends halfway through a page would only get in the way.
    ...(DESKTOP ? { tokenExpiration: 30 * 24 * 3600 } : {}),
    // In the app the password is random and new on every start, so it cannot be guessed; but any web page could use up
    // the attempts and lock the app out.
    maxLoginAttempts: DESKTOP ? 1_000_000_000 : 10,
    lockTime: 10 * 60 * 1000,
    // Over HTTPS the login cookie must never travel in clear text.
    cookies: { secure: Boolean(process.env.PUBLIC_CMS_URL?.startsWith('https://')), sameSite: 'Lax' },
  },
  access: {
    admin: ({ req }) => Boolean(req.user),
    create: isAdmin,
    read: selfOrAdmin,
    update: selfOrAdmin,
    delete: isAdmin,
    unlock: isAdmin,
    readVersions: loggedIn,
  },
  hooks: {
    beforeChange: [
      async ({ data, operation, req }) => {
        // The very first account must be an admin, otherwise nobody can manage roles.
        if (operation === 'create') {
          const { totalDocs } = await req.payload.count({ collection: 'users', req })
          if (totalDocs === 0) data.role = 'admin'
        }
        return data
      },
    ],
    beforeDelete: [
      ({ id, req }) => {
        if (req.user?.id === id) throw new APIError('Không thể tự xoá tài khoản của mình.', 400, null, true)
      },
    ],
  },
  fields: [
    {
      name: 'role',
      type: 'select',
      label: 'Vai trò',
      required: true,
      defaultValue: 'editor',
      saveToJWT: true,
      options: [
        { value: 'admin', label: 'Quản trị' },
        { value: 'editor', label: 'Biên tập' },
        { value: 'designer', label: 'Thiết kế' },
      ],
      access: { create: adminField, update: adminField },
    },
    {
      name: 'canPublish',
      type: 'checkbox',
      label: 'Biên tập viên được phép đăng',
      defaultValue: false,
      saveToJWT: true,
      access: { create: adminField, update: adminField },
    },
  ],
}
