import type { CollectionConfig } from 'payload'

import { loggedIn } from '../access'
import { publishEndpoints } from '../endpoints/publish'

/** Written only by the publisher (server side); nobody can edit history. */
export const Releases: CollectionConfig = {
  slug: 'releases',
  labels: { singular: 'Bản phát hành', plural: 'Bản phát hành' },
  admin: {
    useAsTitle: 'id',
    defaultColumns: ['id', 'action', 'status', 'durationMs', 'createdAt'],
  },
  access: { read: loggedIn, create: () => false, update: () => false, delete: () => false },
  endpoints: publishEndpoints,
  fields: [
    { name: 'id', type: 'text', required: true },
    { name: 'action', type: 'select', options: ['preview', 'publish', 'rollback'], required: true },
    {
      name: 'status',
      type: 'select',
      options: ['building', 'live', 'ready', 'superseded', 'failed'],
      required: true,
    },
    { name: 'durationMs', type: 'number' },
    { name: 'pageCount', type: 'number' },
    { name: 'error', type: 'textarea' },
    { name: 'log', type: 'textarea' },
    { name: 'createdBy', type: 'relationship', relationTo: 'users' },
  ],
}
