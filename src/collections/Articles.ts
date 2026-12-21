import { lexicalEditor } from '@payloadcms/richtext-lexical'
import type { CollectionConfig } from 'payload'
import { allowFieldRoles, allowRoles, publishedOrStaff } from '../access/roles'
import { roleOf } from '../access/roles'
import { buildArticleSearchText } from '../lib/article-search-text'
import { extractInlineMediaIds } from '../lib/inline-media'
import { getArticleReviewHash } from '../lib/article-review'
import { toSafeHttpUrl } from '../lib/external-url'
import { recordAuditEvent } from '../lib/audit-event'

export const Articles: CollectionConfig = {
  slug: 'articles',
  access: {
    create: allowRoles('administrator', 'editor', 'publisher'),
    delete: allowRoles('administrator'),
    read: publishedOrStaff,
    update: allowRoles('administrator', 'editor', 'reviewer', 'publisher'),
  },
  admin: {
    defaultColumns: ['title', 'slug', '_status', 'reviewStatus', 'updatedAt'],
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      localized: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      localized: true,
      index: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'summary',
      type: 'textarea',
      localized: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'content',
      type: 'richText',
      editor: lexicalEditor(),
      required: true,
      localized: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'coverImage',
      type: 'upload',
      relationTo: 'media',
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'categories',
      type: 'relationship',
      relationTo: 'categories',
      hasMany: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'authors',
      type: 'relationship',
      relationTo: 'staff-users',
      hasMany: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
    },
    {
      name: 'publishedAt',
      type: 'date',
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'sources',
      type: 'array',
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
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
          validate: (value: unknown) =>
            toSafeHttpUrl(value) ? true : 'Source URL must be an absolute HTTP or HTTPS URL.',
        },
        {
          name: 'accessedAt',
          type: 'date',
        },
      ],
    },
    {
      name: 'reviewStatus',
      type: 'select',
      localized: true,
      defaultValue: 'pending',
      options: [
        { label: 'Pending review', value: 'pending' },
        { label: 'Approved', value: 'approved' },
        { label: 'Changes requested', value: 'changes_requested' },
        { label: 'Rejected', value: 'rejected' },
      ],
      access: {
        update: allowFieldRoles('administrator', 'reviewer'),
      },
      admin: {
        position: 'sidebar',
        description: 'Only reviewers and administrators can change the editorial review decision.',
      },
    },
    {
      name: 'reviewNotes',
      type: 'textarea',
      localized: true,
      access: {
        update: allowFieldRoles('administrator', 'reviewer'),
      },
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'reviewedAt',
      type: 'date',
      localized: true,
      access: {
        update: allowFieldRoles('administrator', 'editor', 'reviewer', 'publisher'),
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'reviewedBy',
      type: 'relationship',
      relationTo: 'staff-users',
      localized: true,
      access: {
        update: allowFieldRoles('administrator', 'editor', 'reviewer', 'publisher'),
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'reviewedContentHash',
      type: 'text',
      localized: true,
      access: {
        update: allowFieldRoles('administrator', 'editor', 'reviewer', 'publisher'),
      },
      admin: {
        hidden: true,
        readOnly: true,
      },
    },
    {
      name: 'searchText',
      type: 'textarea',
      localized: true,
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
      admin: {
        hidden: true,
      },
    },
    {
      name: 'seo',
      type: 'group',
      access: { update: allowFieldRoles('administrator', 'editor', 'publisher') },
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
  indexes: [
    {
      fields: ['_status', 'publishedAt'],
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

        const currentArticle = { ...previous, ...next }
        const currentReviewHash = getArticleReviewHash(currentArticle)
        const previousReviewHash = originalDoc ? getArticleReviewHash(previous) : null
        const contentChanged = Boolean(originalDoc && previousReviewHash !== currentReviewHash)
        if (role === 'reviewer' && contentChanged) {
          throw new Error('Reviewers may not change article content.')
        }
        const requestedReviewStatus = next.reviewStatus
        const reviewStatusChanged =
          requestedReviewStatus !== undefined && requestedReviewStatus !== previous.reviewStatus

        if (contentChanged) {
          if (reviewStatusChanged && requestedReviewStatus === 'approved') {
            throw new Error('Save content changes before submitting an approval decision.')
          }
          next.reviewStatus = 'pending'
          next.reviewedContentHash = null
          next.reviewedAt = null
          next.reviewedBy = null
        } else if (reviewStatusChanged) {
          if (previousStatus === 'published') {
            throw new Error('Unpublish the article before changing its review decision.')
          }
          if (role !== 'administrator' && role !== 'reviewer') {
            throw new Error('Only reviewers and administrators can change the review decision.')
          }
          if (requestedReviewStatus === 'approved') {
            if (!originalDoc) {
              throw new Error('Save the article before approving it.')
            }
            const reviewerID = (req.user as { id?: string | number } | null)?.id
            if (reviewerID === undefined) {
              throw new Error('A signed-in reviewer is required to approve an article.')
            }
            next.reviewedContentHash = currentReviewHash
            next.reviewedAt = new Date().toISOString()
            next.reviewedBy = reviewerID
          } else {
            next.reviewedContentHash = null
            next.reviewedAt = new Date().toISOString()
            const reviewerID = (req.user as { id?: string | number } | null)?.id
            next.reviewedBy = reviewerID ?? null
          }
        } else {
          if (Object.hasOwn(next, 'reviewedContentHash')) {
            next.reviewedContentHash = previous.reviewedContentHash ?? null
          }
          if (Object.hasOwn(next, 'reviewedAt')) {
            next.reviewedAt = previous.reviewedAt ?? null
          }
          if (Object.hasOwn(next, 'reviewedBy')) {
            next.reviewedBy = previous.reviewedBy ?? null
          }
        }

        const effectiveStatus = nextStatus ?? previousStatus
        const requiresApproval =
          effectiveStatus === 'published' && (previousStatus !== 'published' || contentChanged)
        if (requiresApproval) {
          const previouslyApproved =
            previous.reviewStatus === 'approved' &&
            previous.reviewedContentHash === currentReviewHash
          if (!previouslyApproved) {
            throw new Error('A current editorial approval is required before publication.')
          }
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
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        if (operation === 'create') {
          await recordAuditEvent({
            req,
            action: 'article.created',
            targetCollection: 'articles',
            targetID: doc.id,
            nextValue: doc._status ?? 'draft',
          })
          return doc
        }

        if (previousDoc?._status !== doc._status) {
          const published = doc._status === 'published'
          await recordAuditEvent({
            req,
            action: published ? 'article.published' : 'article.unpublished',
            targetCollection: 'articles',
            targetID: doc.id,
            previousValue: previousDoc?._status ?? 'draft',
            nextValue: doc._status ?? 'draft',
          })
        }

        if (previousDoc?.reviewStatus !== doc.reviewStatus) {
          await recordAuditEvent({
            req,
            action: 'article.review_decision_changed',
            targetCollection: 'articles',
            targetID: doc.id,
            previousValue: previousDoc?.reviewStatus ?? 'pending',
            nextValue: doc.reviewStatus ?? 'pending',
          })
        }

        if (previousDoc && getArticleReviewHash(previousDoc) !== getArticleReviewHash(doc)) {
          await recordAuditEvent({
            req,
            action: 'article.content_changed',
            targetCollection: 'articles',
            targetID: doc.id,
          })
        }

        return doc
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        await recordAuditEvent({
          req,
          action: 'article.deleted',
          targetCollection: 'articles',
          targetID: doc.id,
        })
        return doc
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
