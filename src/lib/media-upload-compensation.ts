import fs from 'node:fs/promises'
import path from 'node:path'
import type { CollectionConfig, PayloadRequest, SanitizedCollectionConfig } from 'payload'

const contextKey = '__compassMediaUploadCompensation'
const cleanupGracePeriodMs = 15 * 60 * 1000

type CapturedFile = {
  filename: string
  cleanupJobId: string | number
}

type CapturedUpload = {
  files: CapturedFile[]
  staticDir: string
  transactionActive: boolean
}

type UploadData = {
  filename?: unknown
  sizes?: Record<string, { filename?: unknown } | null | undefined>
}

const getContext = (req: PayloadRequest): Record<string, unknown> =>
  req.context as Record<string, unknown>

const isSafeFilename = (filename: string): boolean =>
  Boolean(filename) &&
  filename !== '.' &&
  filename !== '..' &&
  !filename.includes('/') &&
  !filename.includes('\\')

const deleteCleanupJob = async ({
  jobId,
  req,
  transactional,
}: {
  jobId: string | number
  req: PayloadRequest
  transactional: boolean
}): Promise<void> => {
  await req.payload.delete({
    collection: 'payload-jobs',
    id: jobId,
    depth: 0,
    overrideAccess: true,
    ...(transactional ? { req } : {}),
  })
}

export const captureMediaUploadForCompensation = async ({
  collection,
  data,
  req,
}: {
  collection: CollectionConfig
  data: unknown
  req: PayloadRequest
}): Promise<void> => {
  const upload = collection.upload
  if (
    !req.file ||
    !req.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data') ||
    !upload ||
    typeof upload !== 'object' ||
    upload.disableLocalStorage ||
    upload.adapter
  ) {
    return
  }

  const transactionID = req.transactionID
  const activeTransaction =
    transactionID instanceof Promise ? await transactionID : transactionID
  const uploadData = data as UploadData | undefined
  const filenames = [
    uploadData?.filename,
    ...Object.values(uploadData?.sizes ?? {}).map((size) => size?.filename),
  ].filter((filename): filename is string => typeof filename === 'string' && filename.length > 0)

  if (filenames.length === 0) {
    return
  }

  const context = getContext(req)
  const existing = context[contextKey] as CapturedUpload | undefined
  const staticDir = upload.staticDir || collection.slug
  if (existing && existing.staticDir !== staticDir) {
    throw new Error('A single media operation cannot span multiple local upload directories.')
  }

  const files = [...(existing?.files ?? [])]
  const knownFilenames = new Set(files.map((file) => file.filename))

  for (const filename of [...new Set(filenames)]) {
    if (!isSafeFilename(filename)) {
      throw new Error('Unsafe media filename before local upload.')
    }
    if (knownFilenames.has(filename)) {
      continue
    }

    const cleanupJob = await req.payload.jobs.queue({
      task: 'cleanupLocalMediaFile',
      input: { filename, staticDir },
      queue: 'storage-cleanup',
      waitUntil: new Date(Date.now() + cleanupGracePeriodMs),
      overrideAccess: true,
    })

    files.push({ filename, cleanupJobId: cleanupJob.id })
    knownFilenames.add(filename)
    context[contextKey] = {
      files,
      staticDir,
      transactionActive: existing?.transactionActive ?? Boolean(activeTransaction),
    } satisfies CapturedUpload
  }
}

export const finalizeMediaUploadCompensation = async ({
  req,
}: {
  req: PayloadRequest
}): Promise<void> => {
  const context = getContext(req)
  const captured = context[contextKey] as CapturedUpload | undefined
  if (!captured) {
    return
  }

  if (captured.transactionActive) {
    for (const file of captured.files) {
      await deleteCleanupJob({ jobId: file.cleanupJobId, req, transactional: true })
    }
  }

  delete context[contextKey]
}

export const cleanupFailedMediaUpload = async ({
  collection,
  req,
}: {
  collection?: SanitizedCollectionConfig
  req: PayloadRequest
}): Promise<void> => {
  if (!collection || collection.slug !== 'media') {
    return
  }

  const context = getContext(req)
  const captured = context[contextKey] as CapturedUpload | undefined
  if (!captured) {
    return
  }

  const upload = collection.upload
  if (
    !upload ||
    typeof upload !== 'object' ||
    upload.disableLocalStorage ||
    upload.adapter ||
    (upload.staticDir || collection.slug) !== captured.staticDir
  ) {
    delete context[contextKey]
    return
  }

  const directory = path.resolve(captured.staticDir)
  const results = await Promise.allSettled(
    captured.files.map(async ({ filename, cleanupJobId }) => {
      if (!isSafeFilename(filename)) {
        throw new Error('Unsafe media filename in upload compensation context.')
      }

      const filePath = path.resolve(directory, filename)
      if (path.dirname(filePath) !== directory) {
        throw new Error('Media upload compensation path escaped its configured directory.')
      }

      try {
        await fs.unlink(filePath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error
        }
      }

      await deleteCleanupJob({ jobId: cleanupJobId, req, transactional: false })
    }),
  )

  delete context[contextKey]

  for (const result of results) {
    if (result.status === 'rejected') {
      const error = result.reason
      req.payload.logger.error({
        errorName: typeof error?.name === 'string' ? error.name : 'Error',
        errorCode: typeof error?.code === 'string' ? error.code : undefined,
        msg: 'Immediate local media cleanup failed; a durable cleanup job remains queued.',
      })
    }
  }
}
