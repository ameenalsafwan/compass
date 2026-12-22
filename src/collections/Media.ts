import type { CollectionConfig } from 'payload'
import { hasPublishedArticleUsingMedia } from '../lib/published-media-usage'
import { toSafeHttpUrl } from '../lib/external-url'
import { allowRoles, manageMediaRights, roleOf, verifiedMediaOrStaff } from '../access/roles'
import { recordAuditEvent } from '../lib/audit-event'
import { assertUploadFileSize } from '../lib/upload-policy'
import {
  captureMediaUploadForCompensation,
  finalizeMediaUploadCompensation,
} from '../lib/media-upload-compensation'

const rightsMetadataFields = [
  'sourceUrl',
  'rightsHolder',
  'licenseName',
  'licenseEvidence',
  'attributionText',
  'usageRestrictions',
] as const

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
      validate: (value: unknown) => {
        if (value === undefined || value === null || value === '') return true
        return toSafeHttpUrl(value) ? true : 'Source URL must be an absolute HTTP or HTTPS URL.'
      },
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
        create: manageMediaRights,
        update: manageMediaRights,
      },
      admin: {
        description: 'Only verified assets can be read publicly.',
      },
    },
    {
      name: 'rightsReviewedAt',
      type: 'date',
      access: {
        create: manageMediaRights,
        update: manageMediaRights,
      },
      admin: {
        readOnly: true,
      },
    },
  ],
  hooks: {
    beforeChange: [
      async ({ collection, data, originalDoc, req }) => {
        const uploadFile = req.file as unknown as { size?: unknown; data?: unknown } | undefined
        if (uploadFile) {
          const actualByteLength = ArrayBuffer.isView(uploadFile.data)
            ? uploadFile.data.byteLength
            : undefined
          assertUploadFileSize(uploadFile.size, actualByteLength)
        }
        await captureMediaUploadForCompensation({ collection, data, req })
        const next = data as Record<string, unknown> | undefined
        const previous = originalDoc as {
          id?: string | number
          rightsVerified?: boolean
          rightsReviewedAt?: string | null
          sourceUrl?: string | null
          rightsHolder?: string | null
          licenseName?: string | null
          licenseEvidence?: string | null
          attributionText?: string | null
          usageRestrictions?: string | null
        } | undefined
        const role = roleOf(req.user)
        const canVerifyRights = role === 'administrator' || role === 'publisher'
        const rightsMetadataChanged = Boolean(
          next &&
            previous &&
            rightsMetadataFields.some(
              (field) =>
                Object.hasOwn(next, field) &&
                JSON.stringify(next[field] ?? null) !== JSON.stringify(previous[field] ?? null),
            ),
        )

        if (rightsMetadataChanged) {
          if (canVerifyRights && next?.rightsVerified === true) {
            next.rightsReviewedAt = new Date().toISOString()
          } else if (next) {
            next.rightsVerified = false
            next.rightsReviewedAt = null
          }
        } else if (next?.rightsVerified === true && previous?.rightsVerified !== true) {
          next.rightsReviewedAt = new Date().toISOString()
        } else if (next && Object.hasOwn(next, 'rightsReviewedAt')) {
          if (previous) {
            next.rightsReviewedAt = previous.rightsReviewedAt
          } else {
            delete next.rightsReviewedAt
          }
        }

        if (next?.rightsVerified === false && previous?.rightsVerified === true && previous.id) {
          const isUsedByPublishedArticle = await hasPublishedArticleUsingMedia(
            req.payload,
            previous.id,
          )

          if (isUsedByPublishedArticle) {
            throw new Error(
              'Replace or unpublish published articles before revoking this media rights verification.',
            )
          }
        }

        return data
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        if (operation === 'create') {
          await recordAuditEvent({
            req,
            action: 'media.created',
            targetCollection: 'media',
            targetID: doc.id,
          })
          await finalizeMediaUploadCompensation({ req })
          return doc
        }

        const rightsFieldsChanged = rightsMetadataFields.some(
          (field) =>
            JSON.stringify(doc[field] ?? null) !==
            JSON.stringify(previousDoc?.[field] ?? null),
        )
        if (rightsFieldsChanged) {
          await recordAuditEvent({
            req,
            action: 'media.rights_metadata_changed',
            targetCollection: 'media',
            targetID: doc.id,
          })
        }

        if (previousDoc?.rightsVerified !== doc.rightsVerified) {
          await recordAuditEvent({
            req,
            action: doc.rightsVerified ? 'media.rights_verified' : 'media.rights_revoked',
            targetCollection: 'media',
            targetID: doc.id,
            previousValue: String(previousDoc?.rightsVerified ?? false),
            nextValue: String(doc.rightsVerified ?? false),
          })
        }
        await finalizeMediaUploadCompensation({ req })
        return doc
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const isUsedByPublishedArticle = await hasPublishedArticleUsingMedia(
          req.payload,
          id,
        )

        if (isUsedByPublishedArticle) {
          throw new Error('Replace or unpublish published articles before deleting this media.')
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        await recordAuditEvent({
          req,
          action: 'media.deleted',
          targetCollection: 'media',
          targetID: doc.id,
        })
        return doc
      },
    ],
  },
  timestamps: true,
}
