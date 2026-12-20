import type { CollectionConfig } from 'payload'
import { allowRoles, publishedOrStaff } from '../access/roles'

export const Categories: CollectionConfig = {
  slug: 'categories',
  access: {
    create: allowRoles('administrator', 'editor'),
    delete: allowRoles('administrator'),
    read: publishedOrStaff,
    update: allowRoles('administrator', 'editor'),
  },
  admin: {
    defaultColumns: ['name', 'slug', 'updatedAt'],
    useAsTitle: 'name',
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      localized: true,
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      localized: true,
      index: true,
    },
    {
      name: 'description',
      type: 'textarea',
      localized: true,
    },
  ],
  timestamps: true,
}
