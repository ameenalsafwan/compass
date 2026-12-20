import { lexicalEditor } from '@payloadcms/richtext-lexical'
import type { CollectionConfig } from 'payload'
import { allowRoles, publishedOrStaff } from '../access/roles'
import { roleOf } from '../access/roles'
import { buildArticleSearchText } from '../lib/article-search-text'
import { extractInlineMediaIds } from '../lib/inline-media'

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
        const next = (data ?? {}) as Record<string, unknown>
        const previous = (originalDoc ?? {}) as Record<string, unknown>
        const nextStatus = next._status
        const previousStatus = previous._status as string | undefined
        const role = roleOf(req.user)
        const searchableSource = { ...previous, ...next }
        next.searchText = buildArticleSearchText(searchableSource)
        const canPublish = role === 'administrator' || role === 'publisher'

        if (nextStatus !== undefined && nextStatus !== previousStatus && !canPublish) {
          throw new Error('Only administrators and publishers can change publication status.')
        }

        const effectiveStatus = nextStatus ?? previousStatus
        if (effectiveStatus === 'published') {
          const incomingCover = next.coverImage
          const existingCover = previous.coverImage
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

          const content = next.content ?? previous.content
          for (const mediaID of extractInlineMediaIds(content)) {
            const media = await req.payload.findByID({
              collection: 'media',
              id: mediaID,
              overrideAccess: true,
            })

            if (!media.rightsVerified) {
              throw new Error('Published articles cannot use inline media with unverified rights.')
            }
          }
        }

        return next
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
