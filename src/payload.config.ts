import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import path from 'path'
import sharp from 'sharp'
import { buildConfig, type PayloadRequest } from 'payload'
import { fileURLToPath } from 'url'

import { Articles } from './collections/Articles'
import { AuditEvents } from './collections/AuditEvents'
import { Categories } from './collections/Categories'
import { Media } from './collections/Media'
import { StaffUsers } from './collections/StaffUsers'
import { roleOf } from './access/roles'
import { assertProductionEnvironment } from './lib/runtime-env'
import { uploadPolicy } from './lib/upload-policy'
import { cleanupFailedMediaUpload } from './lib/media-upload-compensation'
import { monitorStaffLoginFailure } from './lib/staff-login-failure-monitor'
import { cleanupCloudStorageObjectTask } from './jobs/cleanupCloudStorageObject'
import { cleanupLocalMediaFileTask } from './jobs/cleanupLocalMediaFile'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

assertProductionEnvironment(process.env, process.env.NODE_ENV === 'production')

const s3Enabled = Boolean(
  process.env.S3_BUCKET &&
    process.env.S3_REGION &&
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY,
)

const storagePlugins = s3Enabled
  ? [
      s3Storage({
        collections: {
          media: true,
        },
        bucket: process.env.S3_BUCKET!,
        config: {
          region: process.env.S3_REGION!,
          ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
          forcePathStyle: Boolean(process.env.S3_ENDPOINT),
          credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID!,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
          },
        },
      }),
    ]
  : []

export default buildConfig({
  hooks: {
    afterError: [
      monitorStaffLoginFailure,
      cleanupFailedMediaUpload,
      ({ collection, error, req }) => {
        if (collection?.slug !== 'media') return
        const errorRecord = error as { code?: unknown; name?: unknown } | null
        const errorName =
          typeof errorRecord?.name === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(errorRecord.name)
            ? errorRecord.name
            : 'UnknownError'
        const errorCode =
          typeof errorRecord?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(errorRecord.code)
            ? errorRecord.code
            : undefined
        req.payload.logger.error({
          event: 'media.upload_failed',
          errorName,
          ...(errorCode ? { errorCode } : {}),
        })
      },
    ],
  },
  admin: {
    user: StaffUsers.slug,
    importMap: {
      baseDir: dirname,
    },
  },
  collections: [Articles, AuditEvents, Categories, Media, StaffUsers],
  cors: process.env.NEXT_PUBLIC_SERVER_URL ? [process.env.NEXT_PUBLIC_SERVER_URL] : [],
  csrf: process.env.NEXT_PUBLIC_SERVER_URL ? [process.env.NEXT_PUBLIC_SERVER_URL] : [],
  db: postgresAdapter({
    migrationDir: path.resolve(dirname, 'migrations'),
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    push: process.env.NODE_ENV !== 'production',
  }),
  editor: lexicalEditor(),
  jobs: {
    access: {
      run: ({ req }: { req: PayloadRequest }): boolean => {
        const role = roleOf(req.user)
        if (role === 'administrator' || role === 'publisher') return true
        const secret = process.env.CRON_SECRET
        return Boolean(secret && req.headers.get('authorization') === `Bearer ${secret}`)
      },
    },
    enableConcurrencyControl: true,
    tasks: [cleanupCloudStorageObjectTask, cleanupLocalMediaFileTask],
  },
  localization: {
    locales: ['ar', 'en'],
    defaultLocale: 'ar',
    fallback: true,
  },
  plugins: storagePlugins,
  secret: process.env.PAYLOAD_SECRET || '',
  sharp,
  upload: uploadPolicy,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
})
