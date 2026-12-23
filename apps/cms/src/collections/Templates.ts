import type { CollectionConfig } from 'payload'

import { anyRole, assignId, idField } from '../access'
import { sanitizeDesignCss, sanitizeDesignHtml } from '../lib/design'

export const Templates: CollectionConfig = {
  slug: 'templates',
  labels: { singular: 'Mẫu bố cục', plural: 'Mẫu bố cục' },
  admin: { useAsTitle: 'name' },
  access: { read: anyRole, create: anyRole, update: anyRole, delete: anyRole },
  hooks: {
    beforeOperation: [assignId],
    beforeChange: [
      // A studio template is markup that every signed-in person loads into their editor.
      ({ data }) => {
        const d = data?.data
        if (d?.engine === 'grapes') data.data = { engine: 'grapes', html: sanitizeDesignHtml(String(d.html ?? '')), css: sanitizeDesignCss(String(d.css ?? '')) }
        return data
      },
    ],
  },
  fields: [
    idField,
    { name: 'name', label: 'Tên mẫu', type: 'text', required: true },
    {
      name: 'scope',
      label: 'Phạm vi',
      type: 'select',
      required: true,
      options: [
        { value: 'section', label: 'Một khối' },
        { value: 'page', label: 'Cả trang' },
      ],
    },
    { name: 'data', type: 'json', required: true },
    { name: 'schemaVersion', type: 'number', defaultValue: 1 },
  ],
}
