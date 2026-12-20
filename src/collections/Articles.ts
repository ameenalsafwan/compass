import { lexicalEditor } from '@payloadcms/richtext-lexical'
import type { CollectionConfig } from 'payload'
import { allowRoles, publishedOrStaff } from '../access/roles'
import { roleOf } from '../access/roles'
import { buildArticleSearchText } from '../lib/article-search-text'

export const Articles: CollectionConfig = {
  slug: 'articles',
  access: {
    create: allowRoles('administrator', 'editor', 'publisher'),
    delete: allowRoles('administrator'),
    read: publishedOrStaff,
    update: allowRoles('administrator', 'editor', 'publisher'),
  },
  admin: {
    defaultColumns: ['title', 'slug', '_status', 'updatedAt'],
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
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
      name: 'summary',
      type: 'textarea',
      localized: true,
    },
    {
      name: 'content',
      type: 'richText',
      editor: lexicalEditor(),
      required: true,
      localized: true,
    },
    {
      name: 'coverImage',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'categories',
      type: 'relationship',
      relationTo: 'categories',
      hasMany: true,
    },
    {
      name: 'authors',
      type: 'relationship',
      relationTo: 'staff-users',
      hasMany: true,
    },
    {
      name: 'publishedAt',
      type: 'date',
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'sources',
      type: 'array',
      fields: [
        {
          name: 'label',
          type: 'text',
          required: true,
        },
        {
          name: 'url',
          type: 'text',
          required: true,
        },
        {
          name: 'accessedAt',
          type: 'date',
        },
      ],
    },
    {
      name: 'searchText',
      type: 'textarea',
      localized: true,
      admin: {
        hidden: true,
      },
    },
    {
      name: 'seo',
      type: 'group',
      fields: [
        {
          name: 'title',
          type: 'text',
          localized: true,
        },
        {
          name: 'description',
          type: 'textarea',
          localized: true,
        },
      ],
    },
  ],
  hooks: {
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        const nextStatus = (data as Record<string, unknown> | undefined)?._status
        const previousStatus = (originalDoc as { _status?: string } | undefined)?._status
        const role = roleOf(req.user)
        if (next) {
          const searchableSource = { ...previous, ...next }
          next.searchText = buildArticleSearchText(searchableSource)
        }
        const canPublish = role === 'administrator' || role === 'publisher'

        if (nextStatus !== undefined && nextStatus !== previousStatus && !canPublish) {
          throw new Error('Only administrators and publishers can change publication status.')
        }

        const effectiveStatus = nextStatus ?? previousStatus
        if (effectiveStatus === 'published') {
          const incomingCover = (data as Record<string, unknown> | undefined)?.coverImage
          const existingCover = (originalDoc as Record<string, unknown> | undefined)?.coverImage
          const cover = incomingCover ?? existingCover
          const coverID =
            typeof cover === 'object' && cover !== null && 'id' in cover
              ? (cover as { id: string | number }).id
              : cover

          if (typeof coverID === 'string' || typeof coverID === 'number') {
            const media = await req.payload.findByID({
              collection: 'media',
              id: coverID,
              overrideAccess: true,
            })

            if (!media.rightsVerified) {
              throw new Error('Published articles cannot use media with unverified rights.')
            }
          }
        }

        return data
      },
    ],
  },
  timestamps: true,
  versions: {
    maxPerDoc: 100,
    drafts: {
      autosave: true,
      schedulePublish: true,
    },
  },
}
