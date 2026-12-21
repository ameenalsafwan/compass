import type { CollectionConfig, PayloadRequest, TaskConfig } from 'payload'

type CleanupInput = {
  filename: string
  mediaId: string
  storageFilePath: string
}

type CloudStorageAdapter = {
  handleDelete: (args: {
    collection: CollectionConfig
    doc: Record<string, unknown>
    filename: string
    req: PayloadRequest
    storageFilePath: string
  }) => Promise<void>
}

type RegisteredAdapter = {
  adapter: CloudStorageAdapter
  collection: CollectionConfig
}

const registryKey = Symbol.for('compass.cloudStorageAdapters')

function getRegisteredAdapters(): Map<string, RegisteredAdapter> {
  const runtime = globalThis as unknown as Record<PropertyKey, unknown>
  const current = runtime[registryKey]
  if (current instanceof Map) return current as Map<string, RegisteredAdapter>

  const registry = new Map<string, RegisteredAdapter>()
  runtime[registryKey] = registry
  return registry
}

/**
 * Reconciles an upload attempt after its originating Payload transaction has settled.
 *
 * A matching live media filename is treated conservatively as a reference. This can leave an
 * orphan when two records use the same filename under different prefixes, but it never deletes
 * an object that may still be referenced by a media record.
 */
export async function runCloudStorageCleanup({
  input,
  req,
}: {
  input: CleanupInput
  req: PayloadRequest
}): Promise<{ status: 'deleted' | 'referenced' }> {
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

  const registered = getRegisteredAdapters().get('media')
  if (!registered) {
    throw new Error('Cloud storage cleanup adapter is not registered for the media collection.')
  }

  await registered.adapter.handleDelete({
    collection: registered.collection,
    doc: { id: input.mediaId },
    filename: input.filename,
    req,
    storageFilePath: input.storageFilePath,
  })

  return { status: 'deleted' }
}

export const cleanupCloudStorageObjectTask: TaskConfig<'cleanupCloudStorageObject'> = {
  slug: 'cleanupCloudStorageObject',
  retries: { attempts: 8, backoff: { type: 'exponential', delay: 60_000 } },
  concurrency: ({ input }) => (input as unknown as CleanupInput).storageFilePath,
  inputSchema: [
    { name: 'filename', type: 'text', required: true },
    { name: 'mediaId', type: 'text', required: true },
    { name: 'storageFilePath', type: 'text', required: true },
  ],
  outputSchema: [{ name: 'status', type: 'text', required: true }],
  handler: async ({ input, req }) => {
    const result = await runCloudStorageCleanup({ input: input as unknown as CleanupInput, req })
    return { output: result }
  },
}
