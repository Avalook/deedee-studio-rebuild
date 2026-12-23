// Which DeeDee business blocks the GrapesJS studio offers, and the few settings each exposes.
// The keys are component names of puckConfig: one implementation, two editors.
// `translate: true` marks words people read: stored as { vi, en } once an English value is typed.

export type GrapesSubField =
  | { key: string; label: string; type: 'text'; translate?: boolean }
  | { key: string; label: string; type: 'media'; kind: 'image' }

export type GrapesField =
  | { key: string; label: string; type: 'text'; translate?: boolean }
  | { key: string; label: string; type: 'select'; options: [string, string][] }
  | { key: string; label: string; type: 'refs'; of: 'projects' | 'posts' | 'testimonials' }
  | { key: string; label: string; type: 'media'; kind: 'image' | 'video' }
  | { key: string; label: string; type: 'list'; itemName: string; fields: GrapesSubField[]; defaults?: Record<string, unknown> }

const words = (key: string, label: string): GrapesField => ({ key, label, type: 'text', translate: true })
const titles = [words('titleTop', 'Dòng nhỏ'), words('titleBig', 'Tiêu đề')]

export const GRAPES_BLOCKS: Record<string, { label: string; fields: GrapesField[] }> = {
  Hero: {
    label: 'Video mở đầu',
    fields: [
      { key: 'videoId', label: 'Video nền', type: 'media', kind: 'video' },
      { key: 'posterId', label: 'Ảnh chờ', type: 'media', kind: 'image' },
      words('title', 'Tiêu đề'),
      words('subtitle', 'Dòng dưới tiêu đề'),
      { key: 'buttons', label: 'Nút bấm', type: 'list', itemName: 'Nút', fields: [{ key: 'label', label: 'Chữ', type: 'text', translate: true }, { key: 'href', label: 'Link', type: 'text', translate: true }] },
    ],
  },
  Services: {
    label: 'Lĩnh vực hoạt động',
    fields: [
      ...titles,
      words('text', 'Giới thiệu'),
      { key: 'tiles', label: 'Ô lĩnh vực', type: 'list', itemName: 'Ô', fields: [{ key: 'label', label: 'Tên', type: 'text', translate: true }, { key: 'href', label: 'Link', type: 'text', translate: true }, { key: 'imageId', label: 'Ảnh', type: 'media', kind: 'image' }] },
    ],
  },
  Awards: {
    label: 'Giải thưởng',
    fields: [
      ...titles,
      { key: 'items', label: 'Vòng nguyệt quế', type: 'list', itemName: 'Giải', defaults: { wide: true, phoneOrder: '' }, fields: [{ key: 'imageId', label: 'Ảnh', type: 'media', kind: 'image' }] },
    ],
  },
  ProjectGrid: {
    label: 'Lưới dự án',
    fields: [
      words('titleBig', 'Tiêu đề lớn'),
      words('titleSmall', 'Tiêu đề nhỏ'),
      { key: 'source', label: 'Chọn dự án theo', type: 'select', options: [['featured', 'Đánh dấu nổi bật'], ['ids', 'Tự chọn bên dưới'], ['category', 'Thể loại']] },
      { key: 'projects', label: 'Dự án', type: 'refs', of: 'projects' },
      { key: 'limit', label: 'Số lượng', type: 'text' },
      words('moreLabel', 'Chữ trên nút'),
      words('moreHref', 'Link của nút'),
    ],
  },
  ProjectLibrary: {
    label: 'Thư viện dự án (có tab)',
    fields: [words('title', 'Tiêu đề'), words('moreLabel', 'Chữ nút "Xem thêm"'), { key: 'step', label: 'Số dự án mỗi lần', type: 'text' }],
  },
  Testimonials: {
    label: 'Lời nhận xét',
    fields: [
      ...titles,
      { key: 'quotes', label: 'Nhận xét (trống = tất cả)', type: 'refs', of: 'testimonials' },
      { key: 'limit', label: 'Số lượng', type: 'text' },
    ],
  },
  NewsList: {
    label: 'Tin tức',
    fields: [
      ...titles,
      { key: 'source', label: 'Chọn bài theo', type: 'select', options: [['latest', 'Mới nhất'], ['ids', 'Tự chọn bên dưới']] },
      { key: 'posts', label: 'Bài viết', type: 'refs', of: 'posts' },
      { key: 'count', label: 'Số lượng', type: 'text' },
    ],
  },
  Partners: { label: 'Logo đối tác', fields: [words('title', 'Tiêu đề')] },
  ContactForm: { label: 'Form liên hệ', fields: [] },
  Video: {
    label: 'Video',
    fields: [
      { key: 'videoId', label: 'Video trong thư viện', type: 'media', kind: 'video' },
      { key: 'url', label: 'Hoặc link YouTube / Vimeo', type: 'text' },
      { key: 'mode', label: 'Cách phát', type: 'select', options: [['ambient', 'Tự chạy, không tiếng'], ['controls', 'Có nút điều khiển']] },
    ],
  },
}

const scalar = (value: unknown) => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined)

function pair(value: unknown, translate: boolean | undefined) {
  if (translate && value && typeof value === 'object') {
    const { vi, en } = value as { vi?: unknown; en?: unknown }
    return { vi: String(scalar(vi) ?? ''), en: String(scalar(en) ?? '') }
  }
  return scalar(value)
}

/**
 * Settings travel inside an HTML attribute that anyone with an account can edit, so only the keys a block
 * declares, in the shape it declares, ever reach the React component.
 */
export function cleanProps(type: string, raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of GRAPES_BLOCKS[type]?.fields ?? []) {
    const value = raw[field.key]
    if (value === undefined) continue
    if (field.type === 'refs') {
      if (Array.isArray(value)) out[field.key] = value.flatMap((v) => (typeof v?.ref === 'string' ? [{ ref: v.ref }] : []))
    } else if (field.type === 'list') {
      if (!Array.isArray(value)) continue
      out[field.key] = value.slice(0, 40).map((item) => {
        const row: Record<string, unknown> = { ...field.defaults }
        for (const sub of field.fields) row[sub.key] = pair(item?.[sub.key], sub.type === 'text' && sub.translate) ?? ''
        return row
      })
    } else if (field.type === 'select') {
      if (field.options.some(([id]) => id === value)) out[field.key] = value
    } else {
      const clean = pair(value, field.type === 'text' && field.translate)
      if (clean !== undefined) out[field.key] = clean
    }
  }
  return out
}
