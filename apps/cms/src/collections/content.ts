import { APIError, type Block, type CollectionConfig, type Field } from 'payload'

import {
  adminOrEditor,
  anyRole,
  assignId,
  deleteGuard,
  idField,
  loggedIn,
  publishGuard,
} from '../access'

/**
 * vi is required, en may stay empty (the site falls back to vi). A new entry must start in vi:
 * the admin remembers the last language used, and an entry created in en would have no vi text.
 */
export const requiredVi = (
  value: unknown,
  { req, operation }: { req: { locale?: string | null }; operation?: string },
) => {
  if (req.locale === 'en') {
    return operation !== 'create' || 'Tạo bài mới ở ngôn ngữ Tiếng Việt trước (đổi Locale ở góc trên).'
  }
  return (typeof value === 'string' && value.trim() !== '') || 'Bắt buộc (tiếng Việt)'
}

const blocks: Block[] = [
  {
    slug: 'heading',
    labels: { singular: 'Tiêu đề', plural: 'Tiêu đề' },
    fields: [
      { name: 'level', type: 'select', options: ['2', '3'], defaultValue: '2', required: true },
      { name: 'text', type: 'text', required: true },
    ],
  },
  {
    slug: 'paragraph',
    labels: { singular: 'Đoạn văn', plural: 'Đoạn văn' },
    fields: [{ name: 'text', type: 'textarea', required: true }],
  },
  {
    slug: 'list',
    labels: { singular: 'Danh sách', plural: 'Danh sách' },
    fields: [{ name: 'items', type: 'array', fields: [{ name: 'text', type: 'text', required: true }] }],
  },
  {
    slug: 'image',
    labels: { singular: 'Ảnh', plural: 'Ảnh' },
    fields: [
      { name: 'media', type: 'upload', relationTo: 'media', required: true },
      { name: 'caption', type: 'text' },
    ],
  },
  {
    slug: 'embed',
    labels: { singular: 'Nhúng (YouTube…)', plural: 'Nhúng' },
    fields: [
      {
        name: 'url',
        type: 'text',
        required: true,
        validate: (v: unknown) =>
          (typeof v === 'string' && /^https:\/\//.test(v)) || 'Cần đường dẫn https://',
      },
      { name: 'title', type: 'text' },
    ],
  },
]

export const bodyField: Field = {
  name: 'body',
  label: 'Nội dung',
  type: 'blocks',
  localized: true,
  blocks,
}

export const slugField = (required = true): Field => ({
  name: 'slug',
  label: 'Đường dẫn (slug)',
  type: 'text',
  localized: true,
  index: true,
  ...(required ? { validate: requiredVi } : {}),
  hooks: {
    beforeValidate: [
      async ({ value, req, originalDoc, collection, data }) => {
        if (typeof value !== 'string' || value === '') return value
        const slug = value.normalize('NFC').trim().replace(/^\/+|\/+$/g, '')
        if (/[\s?#%\\]|\.\.|\//.test(slug))
          throw new APIError(`Slug không hợp lệ: "${value}"`, 400, null, true)
        // These addresses belong to the site itself; a page there would replace the English home, media…
        if (collection!.slug === 'pages' && /^(en|all-project|post|media|_assets|api|admin|editor)$/i.test(slug))
          throw new APIError(`Đường dẫn "${slug}" được hệ thống dùng, hãy chọn tên khác.`, 400, null, true)
        const id = originalDoc?.id ?? data?.id
        const { totalDocs } = await req.payload.count({
          collection: collection!.slug as 'pages',
          where: { and: [{ slug: { equals: slug } }, { id: { not_equals: id ?? '' } }] },
          locale: req.locale as 'vi',
          req,
        })
        if (totalDocs) throw new APIError(`Slug "${slug}" đã được dùng.`, 400, null, true)
        return slug
      },
    ],
  },
})

export const seoField: Field = {
  name: 'seo',
  type: 'group',
  label: 'SEO',
  fields: [
    { name: 'title', type: 'text', localized: true },
    { name: 'description', type: 'textarea', localized: true },
    { name: 'image', type: 'upload', relationTo: 'media' },
  ],
}

const localesField: Field = {
  // Not "locales": that name collides with Payload's own `<collection>_locales` table.
  name: 'onlyIn',
  label: 'Chỉ có ở ngôn ngữ',
  type: 'select',
  hasMany: true,
  options: ['vi', 'en'],
  admin: { description: 'Để trống nếu bài có ở cả hai ngôn ngữ. Chọn một ngôn ngữ nếu không có bản còn lại.' },
}

const title: Field ={ name: 'title', label: 'Tiêu đề', type: 'text', localized: true, validate: requiredVi }
const cover: Field = { name: 'cover', label: 'Ảnh bìa', type: 'upload', relationTo: 'media' }
const order: Field = { name: 'order', label: 'Thứ tự', type: 'number', defaultValue: 0 }

const content = (
  slug: string,
  label: string,
  useAsTitle: string,
  fields: Field[],
): CollectionConfig => ({
  slug,
  labels: { singular: label, plural: label },
  admin: { useAsTitle, defaultColumns: [useAsTitle, '_status', 'updatedAt'] },
  versions: { drafts: true, maxPerDoc: 30 },
  access: {
    read: loggedIn,
    readVersions: anyRole,
    create: adminOrEditor,
    update: adminOrEditor,
    delete: adminOrEditor,
  },
  hooks: { beforeOperation: [assignId, publishGuard], beforeDelete: [deleteGuard] },
  fields: [idField, ...fields],
})

export const Projects = content('projects', 'Dự án', 'title', [
  title,
  slugField(),
  { name: 'summary', label: 'Tóm tắt', type: 'textarea', localized: true },
  cover,
  { name: 'gallery', label: 'Bộ ảnh', type: 'upload', relationTo: 'media', hasMany: true },
  { name: 'trailerUrl', label: 'Đường dẫn trailer', type: 'text' },
  {
    name: 'category',
    label: 'Loại',
    type: 'select',
    required: true,
    defaultValue: 'other',
    options: [
      { value: 'tvc', label: 'Short-form (phim ngắn, quảng cáo)' },
      { value: 'mv', label: 'Short-form (MV ca nhạc)' },
      { value: 'series', label: 'Long-form (phim dài)' },
      { value: 'game', label: 'Game' },
      { value: 'other', label: 'Originals' },
    ],
    admin: { description: 'Dự án nằm ở thẻ này trên trang Dự án của website. Trang đó mở sẵn thẻ Originals.' },
  },
  { name: 'featured', label: 'Nổi bật', type: 'checkbox', defaultValue: false },
  order,
  localesField,
  bodyField,
  seoField,
])

export const Posts = content('posts', 'Bài viết', 'title', [
  title,
  slugField(),
  { name: 'excerpt', label: 'Trích dẫn ngắn', type: 'textarea', localized: true },
  cover,
  { name: 'date', label: 'Ngày đăng', type: 'date', required: true, defaultValue: () => new Date() },
  {
    name: 'topic',
    label: 'Nhóm ở trang Tin tức',
    type: 'select',
    defaultValue: 'activity',
    options: [
      { value: 'activity', label: 'Hoạt động' },
      { value: 'expert', label: 'Góc chuyên gia' },
      { value: 'knowledge', label: 'Kiến thức' },
    ],
  },
  localesField,
  bodyField,
  seoField,
])

export const Testimonials = content('testimonials', 'Nhận xét khách hàng', 'author', [
  { name: 'author', label: 'Người nói', type: 'text', required: true },
  { name: 'quote', label: 'Lời nhận xét', type: 'textarea', localized: true, validate: requiredVi },
  { name: 'role', label: 'Chức danh', type: 'text', localized: true },
  { name: 'avatar', label: 'Ảnh đại diện', type: 'upload', relationTo: 'media' },
  order,
])

export const Partners = content('partners', 'Đối tác', 'name', [
  { name: 'name', label: 'Tên', type: 'text', required: true },
  { name: 'logo', label: 'Logo', type: 'upload', relationTo: 'media' },
  { name: 'url', label: 'Website', type: 'text' },
  order,
])
