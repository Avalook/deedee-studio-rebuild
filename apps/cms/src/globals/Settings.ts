import type { Field, FieldAccess, GlobalConfig } from 'payload'

import { anyRole, globalPublishGuard, loggedIn } from '../access'

const designOnly: FieldAccess = ({ req }) =>
  !req.user || ['admin', 'designer'].includes((req.user as { role?: string }).role ?? '')

const link: Field[] = [
  { name: 'label', type: 'text', localized: true },
  { name: 'href', type: 'text', localized: true },
]
const token = (name: string, defaultValue: string): Field => ({
  name,
  type: 'text',
  defaultValue,
  // Tokens end up inside CSS; keep them to values that cannot break out of a declaration.
  validate: (v: unknown) => !v || !/[;{}<>]/.test(String(v)) || 'Ký tự không hợp lệ',
})

export const Settings: GlobalConfig = {
  slug: 'settings',
  label: 'Cài đặt website',
  versions: { drafts: true, max: 30 },
  access: { read: loggedIn, readVersions: anyRole, update: anyRole },
  hooks: { beforeOperation: [globalPublishGuard] },
  fields: [
    { name: 'siteName', type: 'text' },
    { name: 'logo', type: 'upload', relationTo: 'media' },
    { name: 'nav', label: 'Menu', type: 'array', fields: link },
    { name: 'cta', label: 'Nút kêu gọi', type: 'group', fields: link },
    { name: 'footerText', type: 'textarea', localized: true },
    { name: 'footerLinks', type: 'array', fields: link },
    {
      name: 'social',
      type: 'array',
      fields: [
        { name: 'label', type: 'text' },
        { name: 'href', type: 'text' },
      ],
    },
    {
      name: 'tokens',
      label: 'Màu và phông chữ',
      type: 'group',
      access: { update: designOnly },
      fields: [
        token('colorPrimary', '#111111'),
        token('colorAccent', '#e5533c'),
        token('colorText', '#111111'),
        token('colorBg', '#ffffff'),
        token('fontHeading', 'system-ui, sans-serif'),
        token('fontBody', 'system-ui, sans-serif'),
      ],
    },
    { name: 'formEndpoint', type: 'text', defaultValue: 'http://localhost:4410/contact' },
  ],
}
