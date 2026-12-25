import { APIError, type Block, type CollectionConfig, type Field, type PayloadRequest } from 'payload'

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
export const requiredVi = async (
  value: unknown,
  { req, operation, id, collectionSlug, path }: { req: PayloadRequest; operation?: string; id?: number | string; collectionSlug?: string; path: (number | string)[] },
) => {
  if (req.locale === 'en') {
    const missing = 'Chưa có phần tiếng Việt. Đổi ô Ngôn ngữ ở góc trên bên phải sang Tiếng Việt và điền trước.'
    if (operation === 'create' || !id || !collectionSlug) return operation !== 'create' || missing
    // A draft may be saved half empty; approving its English must not put a nameless entry on the Vietnamese site.
    const doc = (await req.payload.findByID({
      collection: collectionSlug as 'posts',
      id,
      locale: 'vi',
      fallbackLocale: false,
      draft: true,
      depth: 0,
      disableErrors: true,
    })) as Record<string, unknown> | null
    const words = doc?.[String(path[0])]
    return !doc || (typeof words === 'string' && words.trim() !== '') || missing
  }
  return (typeof value === 'string' && value.trim() !== '') || 'Bắt buộc (tiếng Việt)'
}

/** A video in a box for pictures would simply be missing on the website. */
const PICTURE = { kind: { equals: 'image' } }

/** "Trở về" -> "tro-ve" */
const slugOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '')

const blocks: Block[] = [
  {
    slug: 'heading',
    labels: { singular: 'Tiêu đề', plural: 'Tiêu đề' },
    fields: [
      { name: 'text', label: 'Chữ', type: 'text', required: true },
      { name: 'level', label: 'Cỡ', type: 'select', options: [{ value: '2', label: 'Lớn' }, { value: '3', label: 'Nhỏ' }], defaultValue: '2', required: true },
    ],
  },
  {
    slug: 'paragraph',
    labels: { singular: 'Đoạn văn', plural: 'Đoạn văn' },
    fields: [
      {
        name: 'text',
        label: 'Chữ',
        type: 'textarea',
        required: true,
        admin: { rows: 5, components: { afterInput: ['/components/TextTools#TextTools'] } },
      },
    ],
  },
  {
    slug: 'list',
    labels: { singular: 'Danh sách', plural: 'Danh sách' },
    fields: [
      { name: 'items', label: 'Các dòng', labels: { singular: 'Dòng', plural: 'Dòng' }, type: 'array', fields: [{ name: 'text', label: 'Chữ', type: 'text', required: true }] },
    ],
  },
  {
    slug: 'image',
    labels: { singular: 'Ảnh', plural: 'Ảnh' },
    fields: [
      { name: 'media', label: 'Ảnh', type: 'upload', relationTo: 'media', required: true, filterOptions: PICTURE },
      { name: 'caption', label: 'Chú thích dưới ảnh', type: 'text' },
    ],
  },
  {
    slug: 'embed',
    labels: { singular: 'Nhúng (YouTube…)', plural: 'Nhúng' },
    fields: [
      {
        name: 'url',
        label: 'Đường dẫn video',
        type: 'text',
        required: true,
        validate: (v: unknown) =>
          (typeof v === 'string' && /^https:\/\//.test(v)) || 'Cần đường dẫn https://',
      },
      { name: 'title', label: 'Tên video', type: 'text' },
    ],
  },
]

export const bodyField: Field = {
  name: 'body',
  label: 'Nội dung',
  labels: { singular: 'khối', plural: 'khối' },
  type: 'blocks',
  localized: true,
  // Without this every block shows an empty "untitled" box that people take for something they forgot.
  blocks: blocks.map((block) => ({ ...block, admin: { disableBlockName: true } })),
}

export const slugField = (required = true): Field => ({
  name: 'slug',
  label: 'Đường dẫn trên web',
  type: 'text',
  localized: true,
  index: true,
  ...(required ? { admin: { description: 'Để trống thì app tự đặt theo tiêu đề. Đã đăng rồi thì không nên đổi: link cũ sẽ hỏng.' } } : {}),
  hooks: {
    // Two entries cannot share an address: a copy gets one of its own, in either language.
    beforeDuplicate: [() => ''],
    beforeValidate: [
      async ({ value, req, originalDoc, collection, data, operation }) => {
        const taken = async (slug: string) => {
          const id = originalDoc?.id ?? data?.id
          const { totalDocs } = await req.payload.count({
            collection: collection!.slug as 'pages',
            where: { and: [{ slug: { equals: slug } }, { id: { not_equals: id ?? '' } }] },
            locale: req.locale as 'vi',
            req,
          })
          return totalDocs > 0
        }
        const empty = value === '' || value === null || (value === undefined && operation === 'create')
        if (required && empty && req.locale !== 'en' && typeof data?.title === 'string') {
          const base = slugOf(data.title)
          if (!base) return data.title.trim() ? `bai-${Date.now().toString(36)}` : value
          for (let n = 1; ; n++) {
            const slug = n === 1 ? base : `${base}-${n}`
            if (!(await taken(slug))) return slug
          }
        }
        if (typeof value !== 'string' || value === '') return value
        const slug = value.normalize('NFC').trim().replace(/^\/+|\/+$/g, '')
        if (/[\s?#%\\]|\.\.|\//.test(slug))
          throw new APIError(`Đường dẫn không hợp lệ: "${value}". Chỉ dùng chữ, số và dấu gạch ngang.`, 400, null, true)
        // These addresses belong to the site itself; a page there would replace the English home, media…
        if (collection!.slug === 'pages' && /^(en|all-project|post|media|_assets|api|admin|editor)$/i.test(slug))
          throw new APIError(`Đường dẫn "${slug}" được hệ thống dùng, hãy chọn tên khác.`, 400, null, true)
        if (await taken(slug)) throw new APIError(`Đường dẫn "${slug}" đã có bài khác dùng.`, 400, null, true)
        return slug
      },
    ],
  },
})

export const seoField: Field = {
  type: 'collapsible',
  label: 'Khi hiện trên Google và mạng xã hội (không bắt buộc)',
  admin: { initCollapsed: true },
  fields: [
    {
      name: 'seo',
      type: 'group',
      label: false,
      fields: [
        { name: 'title', label: 'Tiêu đề riêng', type: 'text', localized: true, admin: { description: 'Để trống thì dùng tiêu đề của bài.' } },
        { name: 'description', label: 'Mô tả', type: 'textarea', localized: true },
        { name: 'image', label: 'Ảnh khi chia sẻ link', type: 'upload', relationTo: 'media', filterOptions: PICTURE },
      ],
    },
  ],
}

const localesField: Field = {
  // Not "locales": that name collides with Payload's own `<collection>_locales` table.
  name: 'onlyIn',
  label: 'Chỉ có ở ngôn ngữ',
  type: 'select',
  hasMany: true,
  options: [{ value: 'vi', label: 'Tiếng Việt' }, { value: 'en', label: 'Tiếng Anh' }],
  admin: { position: 'sidebar', description: 'Để trống nếu bài có ở cả hai ngôn ngữ.' },
}

const title: Field = { name: 'title', label: 'Tiêu đề', type: 'text', localized: true, validate: requiredVi }
const cover: Field = { name: 'cover', label: 'Ảnh bìa', type: 'upload', relationTo: 'media', filterOptions: PICTURE }
const order: Field = { name: 'order', label: 'Thứ tự', type: 'number', defaultValue: 0, admin: { position: 'sidebar', description: 'Số nhỏ đứng trước.' } }

const content = (
  slug: string,
  label: string,
  useAsTitle: string,
  fields: Field[],
  columns: string[] = [],
): CollectionConfig => ({
  slug,
  labels: { singular: label, plural: label },
  admin: { useAsTitle, defaultColumns: [useAsTitle, ...columns, '_status', 'updatedAt'], hideAPIURL: true, pagination: { defaultLimit: 25 } },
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
  { name: 'gallery', label: 'Bộ ảnh', type: 'upload', relationTo: 'media', hasMany: true, filterOptions: PICTURE },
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
    admin: { position: 'sidebar', description: 'Dự án nằm ở thẻ này trên trang Dự án của website. Trang đó mở sẵn thẻ Originals.' },
  },
  { name: 'featured', label: 'Nổi bật', type: 'checkbox', defaultValue: false, admin: { position: 'sidebar' } },
  order,
  localesField,
  bodyField,
  seoField,
], ['cover', 'category'])

export const Posts = content('posts', 'Bài viết', 'title', [
  title,
  slugField(),
  { name: 'excerpt', label: 'Trích dẫn ngắn', type: 'textarea', localized: true },
  cover,
  { name: 'date', label: 'Ngày đăng', type: 'date', required: true, defaultValue: () => new Date(), admin: { position: 'sidebar', date: { displayFormat: 'dd/MM/yyyy' } } },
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
    admin: { position: 'sidebar' },
  },
  localesField,
  bodyField,
  seoField,
], ['cover', 'topic'])

export const Testimonials = content('testimonials', 'Nhận xét khách hàng', 'author', [
  { name: 'author', label: 'Người nói', type: 'text', required: true },
  { name: 'quote', label: 'Lời nhận xét', type: 'textarea', localized: true, validate: requiredVi },
  { name: 'role', label: 'Chức danh', type: 'text', localized: true },
  { name: 'avatar', label: 'Ảnh đại diện', type: 'upload', relationTo: 'media', filterOptions: PICTURE },
  order,
])

export const Partners = content('partners', 'Đối tác', 'name', [
  { name: 'name', label: 'Tên', type: 'text', required: true },
  { name: 'logo', label: 'Logo', type: 'upload', relationTo: 'media', filterOptions: PICTURE },
  { name: 'url', label: 'Website', type: 'text' },
  order,
])
