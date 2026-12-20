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
      name: 'alt',
      type: 'text',
      localized: true,
    },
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
      admin: {
        readOnly: true,
      },
    },
  ],
  hooks: {
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        const next = data as Record<string, unknown> | undefined
        const previous = originalDoc as { id?: string | number; rightsVerified?: boolean } | undefined

        if (next?.rightsVerified === true && previous?.rightsVerified !== true) {
          next.rightsReviewedAt = new Date().toISOString()
        }

        if (next?.rightsVerified === false && previous?.rightsVerified === true && previous.id) {
          const linkedPublishedArticles = await req.payload.find({
            collection: 'articles',
            where: {
              and: [
                { coverImage: { equals: previous.id } },
                { _status: { equals: 'published' } },
              ],
            },
            limit: 1,
            overrideAccess: true,
            depth: 0,
          })

          if (linkedPublishedArticles.totalDocs > 0) {
            throw new Error(
              'Replace or unpublish published articles before revoking this media rights verification.',
            )
          }
        }

        return data
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const linkedPublishedArticles = await req.payload.find({
          collection: 'articles',
          where: {
            and: [
              { coverImage: { equals: id } },
              { _status: { equals: 'published' } },
            ],
          },
          limit: 1,
          overrideAccess: true,
          depth: 0,
        })

        if (linkedPublishedArticles.totalDocs > 0) {
          throw new Error('Replace or unpublish published articles before deleting this media.')
        }
      },
    ],
  },
  timestamps: true,
}
