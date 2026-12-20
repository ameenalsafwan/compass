import type { CollectionConfig } from 'payload'
import { allowRoles } from '../access/roles'

export const AuditEvents: CollectionConfig = {
  slug: 'audit-events',
  access: {
    create: () => false,
    read: allowRoles('administrator'),
    update: () => false,
    delete: () => false,
  },
  admin: {
    defaultColumns: ['action', 'targetCollection', 'targetID', 'actorID', 'createdAt'],
    useAsTitle: 'action',
  },
  hooks: {
    beforeChange: [
      ({ operation }) => {
        if (operation === 'update') {
          throw new Error('Audit events are immutable and cannot be updated.')
        }
      },
    ],
    beforeDelete: [
      () => {
        throw new Error('Audit events are immutable and cannot be deleted.')
      },
    ],
  },
  fields: [
    {
      name: 'actorID',
      type: 'text',
      required: true,
      index: true,
    },
    {
      name: 'actorRole',
      type: 'select',
      required: true,
      options: [
        { label: 'Administrator', value: 'administrator' },
        { label: 'Editor', value: 'editor' },
        { label: 'Reviewer', value: 'reviewer' },
        { label: 'Publisher', value: 'publisher' },
      ],
    },
    {
      name: 'action',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: 'Article created', value: 'article.created' },
        { label: 'Article content changed', value: 'article.content_changed' },
        { label: 'Article published', value: 'article.published' },
        { label: 'Article unpublished', value: 'article.unpublished' },
        { label: 'Article review decision changed', value: 'article.review_decision_changed' },
        { label: 'Article deleted', value: 'article.deleted' },
        { label: 'Staff account created', value: 'staff.created' },
        { label: 'Staff role changed', value: 'staff.role_changed' },
        { label: 'Staff account deleted', value: 'staff.deleted' },
        { label: 'Staff login succeeded', value: 'staff.login_succeeded' },
        { label: 'Staff logged out', value: 'staff.logout' },
        { label: 'Media created', value: 'media.created' },
        { label: 'Media rights metadata changed', value: 'media.rights_metadata_changed' },
        { label: 'Media rights verified', value: 'media.rights_verified' },
        { label: 'Media rights verification revoked', value: 'media.rights_revoked' },
        { label: 'Media deleted', value: 'media.deleted' },
      ],
    },
    {
      name: 'targetCollection',
      type: 'select',
      required: true,
      options: [
        { label: 'Articles', value: 'articles' },
        { label: 'Staff users', value: 'staff-users' },
        { label: 'Media', value: 'media' },
      ],
    },
    {
      name: 'targetID',
      type: 'text',
      required: true,
      index: true,
    },
    {
      name: 'previousValue',
      type: 'text',
    },
    {
      name: 'nextValue',
      type: 'text',
    },
  ],
  timestamps: true,
}
