import { APIError, type CollectionConfig } from 'payload'

import { adminOrEditor, anyRole, assignId, canPublish, idField } from '../access'
import { prepareUpload } from '../lib/picture'
import { findReferences } from '../lib/refs'
import { MEDIA_DIR } from '../paths'

/** ASCII, lower-case file names so public URLs never need encoding. */
const safeName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[.-]+/, '') || 'file'

export const Media: CollectionConfig = {
  slug: 'media',
  labels: { singular: 'Ảnh / video', plural: 'Thư viện ảnh / video' },
  // Without this the media list (and the picker in the studio) searches by id only.
  admin: { useAsTitle: 'filename', listSearchableFields: ['filename', 'alt'], defaultColumns: ['filename', 'alt', 'kind'], pagination: { defaultLimit: 50 } },
  access: {
    // Files stay readable by name so the editor canvas can show them; on a server the list needs a login.
    read: ({ req }) => Boolean(req.user) || !process.env.PUBLIC_CMS_URL || Boolean(req.pathname?.includes('/file/')),
    create: anyRole,
    // A media record has no draft: whatever changes here ships with the next release, so it needs publish rights.
    update: ({ req }) => canPublish(req.user),
    delete: adminOrEditor,
  },
  hooks: {
    beforeOperation: [
      assignId,
      async ({ args, operation, req }) => {
        // Replacing a file deletes the old one, which older versions and designs still point at.
        // A crop or focal-point edit rewrites the file too, without sending one.
        if (operation === 'update' && (req.file || req.query?.uploadEdits))
          throw new APIError('Không thay được tệp của ảnh đã có. Hãy tải ảnh mới rồi chọn nó trong bản nháp.', 400, null, true)
        if (operation === 'create' && req.file) {
          await prepareUpload(req.file)
          req.file.name = safeName(req.file.name)
        }
        return args
      },
    ],
    beforeChange: [
      ({ data }) => {
        if (data.mimeType) data.kind = data.mimeType.startsWith('video/') ? 'video' : 'image'
        return data
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const doc = (await req.payload.findByID({ collection: 'media', id, depth: 0, req })) as any
        const names = [doc.filename, ...Object.values<any>(doc.sizes ?? {}).map((s) => s?.filename)]
        const used = await findReferences(req, String(id), names)
        if (used.length) {
          throw new APIError(
            `Không xoá được: tệp đang được dùng ở ${used.slice(0, 8).join('; ')}${used.length > 8 ? '…' : ''}`,
            409,
            { references: used },
            true,
          )
        }
      },
    ],
  },
  upload: {
    staticDir: MEDIA_DIR,
    crop: false,
    focalPoint: false,
    mimeTypes: ['image/*', 'video/mp4', 'video/webm', 'video/quicktime'],
    adminThumbnail: 'w480',
    imageSizes: [480, 960, 1600].map((width) => ({
      name: `w${width}`,
      width,
      // No withoutEnlargement: a size larger than the original is then skipped, not upscaled or duplicated.
      formatOptions: { format: 'webp' as const, options: { quality: 80 } },
    })),
  },
  fields: [
    idField,
    { name: 'alt', label: 'Mô tả ảnh (alt)', type: 'text', localized: true },
    {
      name: 'kind',
      label: 'Loại',
      type: 'select',
      options: [{ value: 'image', label: 'Ảnh' }, { value: 'video', label: 'Video' }],
      admin: { readOnly: true },
    },
    {
      name: 'poster',
      label: 'Ảnh bìa của video',
      type: 'upload',
      relationTo: 'media',
      filterOptions: { kind: { equals: 'image' } },
      admin: { condition: (data) => data?.kind === 'video' },
    },
  ],
}
