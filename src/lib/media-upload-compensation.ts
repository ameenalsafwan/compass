import fs from 'node:fs/promises'
import path from 'node:path'
import type { CollectionConfig, PayloadRequest, SanitizedCollectionConfig } from 'payload'

const contextKey = '__compassMediaUploadCompensation'

type CapturedUpload = {
  filenames: string[]
  staticDir: string
  transactionActive: true
}

type UploadData = {
  filename?: unknown
  sizes?: Record<string, { filename?: unknown } | null | undefined>
}

const getContext = (req: PayloadRequest): Record<string, unknown> =>
  req.context as Record<string, unknown>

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

  if (!activeTransaction) {
    return
  }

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

  context[contextKey] = {
    filenames: [...new Set([...(existing?.filenames ?? []), ...filenames])],
    staticDir,
    transactionActive: true,
  } satisfies CapturedUpload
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
  if (!captured?.transactionActive) {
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
    captured.filenames.map(async (filename) => {
      if (
        !filename ||
        filename === '.' ||
        filename === '..' ||
        filename.includes('/') ||
        filename.includes('\\')
      ) {
        return
      }

      const filePath = path.resolve(directory, filename)
      if (path.dirname(filePath) !== directory) {
        return
      }

      try {
        await fs.unlink(filePath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error
        }
      }
    }),
  )

  delete context[contextKey]

  for (const result of results) {
    if (result.status === 'rejected') {
      req.payload.logger.error({
        err: result.reason,
        msg: 'Failed to remove a media file after a database transaction rollback.',
      })
    }
  }
}
