import type { CollectionConfig } from 'payload'
import { allowRoles, roleOf } from '../access/roles'

export const StaffUsers: CollectionConfig = {
  slug: 'staff-users',
  auth: {
    maxLoginAttempts: 5,
    lockTime: 10 * 60 * 1000,
  },
  access: {
    admin: ({ req }) => Boolean(roleOf(req.user)),
    create: allowRoles('administrator'),
    delete: allowRoles('administrator'),
    read: ({ req }) => Boolean(roleOf(req.user)),
    update: allowRoles('administrator'),
  },
  admin: {
    defaultColumns: ['name', 'email', 'role', 'updatedAt'],
    useAsTitle: 'name',
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'editor',
      options: [
        { label: 'Administrator', value: 'administrator' },
        { label: 'Editor', value: 'editor' },
        { label: 'Reviewer', value: 'reviewer' },
        { label: 'Publisher', value: 'publisher' },
      ],
    },
  ],
  timestamps: true,
}
