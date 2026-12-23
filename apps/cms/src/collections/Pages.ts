import { APIError, type CollectionConfig } from 'payload'

import {
  adminOrEditor,
  anyRole,
  assignId,
  deleteGuard,
  idField,
  loggedIn,
  publishGuard,
} from '../access'
import { editorEndpoints } from '../endpoints/editor'
import { requiredVi, seoField, slugField } from './content'

export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Trang', plural: 'Trang' },
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'kind', '_status', 'updatedAt'] },
  versions: { drafts: true, maxPerDoc: 50 },
  access: {
    read: loggedIn,
    readVersions: anyRole,
    create: anyRole,
    update: anyRole,
    delete: adminOrEditor,
  },
  hooks: {
    beforeOperation: [
      assignId,
      publishGuard,
      ({ args, operation, req }) => {
        // Restores (admin "Versions" tab) and the import script may replace the layout.
        if (
          operation === 'restoreVersion' ||
          (req.query?.layoutWrite === '1' && (req.user as { role?: string })?.role === 'admin')
        ) {
          req.context.layoutWrite = true
        }
        return args
      },
    ],
    beforeDelete: [deleteGuard],
    beforeChange: [
      async ({ data, originalDoc, operation, req, context }) => {
        // The admin form holds whatever layout it loaded; it must never overwrite the visual editor.
        if (operation === 'update' && !context.layoutWrite && req.payloadAPI !== 'local') {
          // Nor may its Publish button release a design that nobody has approved in the editor.
          if (data._status === 'published') {
            const live = (await req.payload.findByID({ collection: 'pages', id: originalDoc.id, draft: false, depth: 0, req })) as any
            const approved = live._status === 'published' ? live : {}
            // Read the draft itself: in a bulk update originalDoc is the published row.
            const pending = (await req.payload.findByID({ collection: 'pages', id: originalDoc.id, draft: true, depth: 0, req })) as any
            const changed = (['layout', 'design'] as const).some(
              (key) => JSON.stringify(pending?.[key] ?? null) !== JSON.stringify(approved[key] ?? null),
            )
            if (changed)
              throw new APIError('Trang đang có bản thiết kế chưa duyệt. Hãy mở trình soạn trực quan để xem và duyệt đăng.', 409, null, true)
          }
          data.layout = originalDoc?.layout
          data.design = originalDoc?.design
          data.engine = originalDoc?.engine
        }
        return data
      },
    ],
  },
  endpoints: editorEndpoints,
  fields: [
    idField,
    { name: 'editorLink', type: 'ui', admin: { components: { Field: '/components/EditorLink#EditorLink' } } },
    { name: 'title', label: 'Tiêu đề', type: 'text', localized: true, validate: requiredVi },
    {
      name: 'kind',
      label: 'Loại trang',
      type: 'select',
      required: true,
      defaultValue: 'landing',
      options: ['home', 'portfolio', 'landing', 'project-template', 'post-template'],
    },
    slugField(false),
    seoField,
    { name: 'layout', type: 'json', admin: { hidden: true } },
    { name: 'engine', label: 'Trình soạn', type: 'select', options: ['puck', 'grapes'], defaultValue: 'puck', admin: { readOnly: true } },
    // GrapesJS pages: { vi, en? } of { project, html, css }.
    { name: 'design', type: 'json', admin: { hidden: true } },
    { name: 'schemaVersion', type: 'number', defaultValue: 1, admin: { readOnly: true } },
  ],
}
