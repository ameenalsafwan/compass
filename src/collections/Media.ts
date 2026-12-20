import type { CollectionConfig } from 'payload'
import { allowRoles, roleOf, verifiedMediaOrStaff } from '../access/roles'

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    create: allowRoles('administrator', 'editor', 'publisher'),
    delete: allowRoles('administrator'),
    read: verifiedMediaOrStaff,
    update: allowRoles('administrator', 'editor', 'publisher'),
  },
  admin: {
    defaultColumns: ['filename', 'rightsVerified', 'rightsHolder', 'updatedAt'],
    useAsTitle: 'filename',
  },
  upload: {
    mimeTypes: ['image/*', 'video/*'],
    imageSizes: [
      { name: 'card', width: 640, height: 360 },
      { name: 'wide', width: 1280, height: 720 },
    ],
  },
  fields: [
    {
      name: 'sourceUrl',
      type: 'text',
      label: 'Original source URL',
    },
    {
      name: 'rightsHolder',
      type: 'text',
      required: true,
    },
    {
      name: 'licenseName',
      type: 'text',
      required: true,
    },
    {
      name: 'licenseEvidence',
      type: 'textarea',
      required: true,
    },
    {
      name: 'attributionText',
      type: 'text',
    },
    {
      name: 'usageRestrictions',
      type: 'textarea',
    },
    {
      name: 'rightsVerified',
      type: 'checkbox',
      defaultValue: false,
      required: true,
      access: {
        update: ({ req }) => ['administrator', 'publisher'].includes(roleOf(req.user) || ''),
      },
      admin: {
        description: 'Only verified assets can be read publicly.',
      },
    },
    {
      name: 'rightsReviewedAt',
      type: 'date',
    },
  ],
  timestamps: true,
}
