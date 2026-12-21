import fs from 'node:fs/promises'
import path from 'node:path'
import type { PayloadRequest, TaskConfig } from 'payload'

type LocalCleanupInput = {
  filename: string
  staticDir: string
}

type MediaUploadConfig = {
  adapter?: unknown
  disableLocalStorage?: boolean
  staticDir?: string
}

export async function runLocalMediaCleanup({
  input,
  req,
}: {
  input: LocalCleanupInput
  req: PayloadRequest
}): Promise<{ status: 'deleted' | 'missing' | 'referenced' | 'storage-config-changed' }> {
  const upload = req.payload.collections.media.config.upload as MediaUploadConfig | undefined
  if (!upload || upload.disableLocalStorage || upload.adapter) {
    return { status: 'storage-config-changed' }
  }

  const configuredStaticDir = upload.staticDir || 'media'
  if (path.resolve(configuredStaticDir) !== path.resolve(input.staticDir)) {
    return { status: 'storage-config-changed' }
  }

  const references = await req.payload.find({
    collection: 'media',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    where: {
      or: [
        { filename: { equals: input.filename } },
        { 'sizes.card.filename': { equals: input.filename } },
        { 'sizes.wide.filename': { equals: input.filename } },
      ],
    },
  })

  if (references.docs.length > 0) {
    return { status: 'referenced' }
  }

  if (
    !input.filename ||
    input.filename === '.' ||
    input.filename === '..' ||
    input.filename.includes('/') ||
    input.filename.includes('\\')
  ) {
    throw new Error('Unsafe media filename in cleanup job.')
  }

  const directory = path.resolve(input.staticDir)
  const filePath = path.resolve(directory, input.filename)
  if (path.dirname(filePath) !== directory) {
    throw new Error('Media cleanup path escaped its configured directory.')
  }

  try {
    await fs.unlink(filePath)
    return { status: 'deleted' }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'missing' }
    }
    throw error
  }
}

export const cleanupLocalMediaFileTask: TaskConfig<'cleanupLocalMediaFile'> = {
  slug: 'cleanupLocalMediaFile',
  retries: { attempts: 8, backoff: { type: 'exponential', delay: 60_000 } },
  concurrency: ({ input }) => {
    const value = input as unknown as LocalCleanupInput
    return path.resolve(value.staticDir, value.filename)
  },
  inputSchema: [
    { name: 'filename', type: 'text', required: true },
    { name: 'staticDir', type: 'text', required: true },
  ],
  outputSchema: [{ name: 'status', type: 'text', required: true }],
  handler: async ({ input, req }) => {
    const result = await runLocalMediaCleanup({
      input: input as unknown as LocalCleanupInput,
      req,
    })
    return { output: result }
  },
}
