import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

type QueueCall = {
  task: string
  input: Record<string, unknown>
  waitUntil: Date
  overrideAccess: boolean
}

type TestRequest = {
  context: Record<string, unknown>
  file: { data: Buffer; size: number }
  payloadUploadSizes: Record<string, Buffer>
  query: Record<string, unknown>
  payload: {
    update: (...args: unknown[]) => Promise<unknown>
    find: (...args: unknown[]) => Promise<{ docs: Record<string, unknown>[] }>
    jobs: { queue: (args: QueueCall) => Promise<unknown> }
    logger: { error: (entry: unknown) => void }
  }
}

type DeleteCall = { filename: string; storageFilePath: string }

const storageS3Entry = fileURLToPath(import.meta.resolve('@payloadcms/storage-s3'))
const requireFromStorageS3 = createRequire(storageS3Entry)
const cloudStorageEntry = requireFromStorageS3.resolve('@payloadcms/plugin-cloud-storage')
const afterChangeURL = pathToFileURL(
  resolve(dirname(cloudStorageEntry), 'hooks/afterChange.js'),
).href
const storagePathURL = pathToFileURL(
  resolve(dirname(cloudStorageEntry), 'utilities/buildStoragePathData.js'),
).href
const prefixURL = pathToFileURL(
  resolve(dirname(cloudStorageEntry), 'utilities/buildPrefixWithObjectKey.js'),
).href

const loadAfterChangeHook = async () => {
  const module = await import(afterChangeURL)
  return module.getAfterChangeHook as (options: unknown) => (args: unknown) => Promise<unknown>
}

const loadCloudStoragePlugin = async () => {
  const module = await import(pathToFileURL(cloudStorageEntry).href)
  return module.cloudStoragePlugin as (options: unknown) => (config: unknown) => any
}

const makeDoc = (filename = 'original.png') => ({
  id: 'media-record-1',
  filename,
  mimeType: 'image/png',
  prefix: undefined,
  _objectKey: undefined,
  sizes: {
    card: { filename: filename.replace('.png', '-card.png'), mimeType: 'image/png' },
    wide: { filename: filename.replace('.png', '-wide.png'), mimeType: 'image/png' },
  },
})

const makeRequest = (updateError?: Error, queueError?: Error) => {
  const updates: unknown[] = []
  const logs: unknown[] = []
  const queuedJobs: QueueCall[] = []
  const events: string[] = []
  const originalUpdate = async (...args: unknown[]) => {
    updates.push(args[0])
    if (updateError) {
      throw updateError
    }
    return {}
  }
  const req: TestRequest = {
    context: {},
    file: { data: Buffer.from('original-file'), size: 13 },
    payloadUploadSizes: {
      card: Buffer.from('card-size'),
      wide: Buffer.from('wide-size'),
    },
    query: {},
    payload: {
      update: originalUpdate,
      find: async () => ({ docs: [] }),
      jobs: {
        queue: async (args) => {
          queuedJobs.push(args)
          events.push('queue:' + String(args.input.filename))
          if (queueError) {
            throw queueError
          }
          return { id: 'cleanup-job-' + queuedJobs.length }
        },
      },
      logger: { error: (entry) => logs.push(entry) },
    },
  }
  return { req, updates, logs, originalUpdate, queuedJobs, events }
}

const makeHook = async (
  adapter: unknown,
  req: TestRequest,
  operation: 'create' | 'update' = 'create',
  previousDoc?: unknown,
) => {
  const getAfterChangeHook = await loadAfterChangeHook()
  const namedAdapter = { name: 's3', ...(adapter as Record<string, unknown>) }
  const hook = getAfterChangeHook({
    adapter: namedAdapter,
    collection: { slug: 'media' },
    collectionPrefix: 'media',
    useCompositePrefixes: false,
  })
  return hook({
    doc: makeDoc(),
    operation,
    previousDoc,
    req,
  })
}

test('waits for all cloud uploads and compensates attempted objects after a sibling failure', async () => {
  let releaseSlowUpload!: () => void
  const slowGate = new Promise<void>((resolveGate) => {
    releaseSlowUpload = resolveGate
  })
  let markSlowStarted!: () => void
  const slowStarted = new Promise<void>((resolveStarted) => {
    markSlowStarted = resolveStarted
  })
  let markFailureStarted!: () => void
  const failureStarted = new Promise<void>((resolveStarted) => {
    markFailureStarted = resolveStarted
  })
  const deleteCalls: DeleteCall[] = []
  const { req, updates, logs, originalUpdate, queuedJobs } = makeRequest()
  // Simulate two concurrent HTTP requests sharing the Payload instance.
  const concurrentReq = { ...req, payload: req.payload }
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => {
      if (file.filename === 'original.png') {
        markSlowStarted()
        await slowGate
        return { objectId: 'slow-object' }
      }
      if (file.filename === 'original-card.png') {
        markFailureStarted()
        throw new Error('controlled cloud upload failure')
      }
      return { objectId: 'wide-object' }
    },
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
      if (filename === 'original-card.png') {
        throw new Error('controlled cleanup failure')
      }
    },
  }

  let settled = false
  const promise = makeHook(adapter, req).then(
    (result) => {
      settled = true
      return result
    },
    (error: unknown) => {
      settled = true
      throw error
    },
  )

  try {
    await Promise.all([slowStarted, failureStarted])
    await new Promise<void>((resolveTurn) => setImmediate(resolveTurn))
    assert.equal(settled, false)
    assert.equal(deleteCalls.length, 0)
    assert.equal(queuedJobs.length, 3)
    // A separate request using the same Payload instance must not observe
    // this request's pending upload error or its guarded update function.
    await concurrentReq.payload.update({ id: 'unrelated-record' })
    assert.equal(concurrentReq.payload.update, originalUpdate)
    releaseSlowUpload()
    await assert.rejects(promise, /controlled cloud upload failure/)
  } finally {
    releaseSlowUpload()
  }

  assert.equal(updates.length, 1)
  assert.deepEqual(updates[0], { id: 'unrelated-record' })
  assert.equal(req.payload.update, originalUpdate)
  assert.equal(concurrentReq.payload.update, originalUpdate)
  assert.equal(deleteCalls.length, 3)
  assert.deepEqual(
    deleteCalls.map((call) => call.filename).sort(),
    ['original-card.png', 'original-wide.png', 'original.png'],
  )
  assert.equal(
    logs.some((entry) => JSON.stringify(entry).includes('Failed to compensate a cloud-storage upload')),
    true,
  )
})

test('schedules a delayed orphan check before each new S3 object is uploaded', async () => {
  const { req, queuedJobs, events } = makeRequest()
  const uploadOrder: string[] = []
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => {
      uploadOrder.push(file.filename)
      events.push('upload:' + file.filename)
      return { objectId: file.filename }
    },
    handleDelete: async () => {},
  }

  await makeHook(adapter, req)

  assert.equal(queuedJobs.length, 3)
  assert.deepEqual(
    queuedJobs.map((job) => job.input.filename).sort(),
    ['original-card.png', 'original-wide.png', 'original.png'],
  )
  for (const job of queuedJobs) {
    assert.equal(job.task, 'cloud-storage-cleanup-media')
    assert.equal(job.overrideAccess, true)
    assert.equal(job.input.docID, 'media-record-1')
    assert.ok(job.waitUntil instanceof Date)
    assert.ok(job.waitUntil.getTime() > Date.now() + 23 * 60 * 60 * 1000)
    assert.equal('req' in job, false)
  }
  assert.equal(uploadOrder.length, 3)
  for (const filename of uploadOrder) {
    assert.ok(events.indexOf('queue:' + filename) < events.indexOf('upload:' + filename))
  }
})

test('compensates new cloud objects when metadata persistence fails without deleting reused previous keys', async () => {
  const deleteCalls: DeleteCall[] = []
  const metadataError = new Error('controlled metadata persistence failure')
  const { req, updates, queuedJobs } = makeRequest(metadataError)
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => ({
      objectId: file.filename,
    }),
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
    },
  }
  const previousDoc = {
    ...makeDoc('old.png'),
    sizes: {
      card: { filename: 'old-card.png', mimeType: 'image/png' },
    },
  }

  await assert.rejects(
    makeHook(adapter, req, 'update', previousDoc),
    /controlled metadata persistence failure/,
  )

  assert.equal(updates.length, 1)
  assert.equal(queuedJobs.length, 3)
  assert.deepEqual(
    deleteCalls.map((call) => call.filename).sort(),
    ['original-card.png', 'original-wide.png', 'original.png'],
  )
})

test('refuses to overwrite cloud objects still referenced by the previous document', async () => {
  const uploadCalls: string[] = []
  const deleteCalls: DeleteCall[] = []
  const { req, queuedJobs } = makeRequest()
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => {
      uploadCalls.push(file.filename)
      return { objectId: file.filename }
    },
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
    },
  }

  await assert.rejects(
    makeHook(adapter, req, 'update', makeDoc()),
    /would overwrite an object still referenced by the previous document/,
  )

  assert.deepEqual(uploadCalls, [])
  assert.deepEqual(deleteCalls, [])
  assert.deepEqual(queuedJobs, [])
})

test('defers deletion of replaced S3 keys until the durable cleanup task checks the committed document', async () => {
  const deleteCalls: DeleteCall[] = []
  const { req, queuedJobs } = makeRequest()
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => ({
      objectId: file.filename,
    }),
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
    },
  }
  const previousDoc = {
    ...makeDoc('old.png'),
    sizes: {},
  }

  await makeHook(adapter, req, 'update', previousDoc)

  assert.deepEqual(deleteCalls, [])
  assert.equal(queuedJobs.length, 4)
  assert.ok(queuedJobs.some((job) => job.input.filename === 'old.png'))
  assert.ok(queuedJobs.some((job) => job.input.filename === 'original.png'))
})

test('aborts the upload before writing an object when the durable cleanup job cannot be queued', async () => {
  const queueError = new Error('controlled job queue failure')
  const { req, queuedJobs } = makeRequest(undefined, queueError)
  const uploadCalls: string[] = []
  const deleteCalls: DeleteCall[] = []
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => {
      uploadCalls.push(file.filename)
      return { objectId: file.filename }
    },
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
    },
  }

  await assert.rejects(makeHook(adapter, req), /controlled job queue failure/)

  assert.deepEqual(uploadCalls, [])
  assert.deepEqual(deleteCalls, [])
  assert.equal(queuedJobs.length, 3)
})

test('registers an S3 cleanup task that preserves objects still referenced by the current media document', async () => {
  const deleteCalls: DeleteCall[] = []
  const adapter = {
    name: 's3',
    fields: [],
    generateURL: async () => 'https://example.test/media/original.png',
    handleUpload: async () => ({}),
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
    },
    staticHandler: async () => new Response(null, { status: 404 }),
  }
  const cloudStoragePlugin = await loadCloudStoragePlugin()
  const plugin = cloudStoragePlugin({
    collections: {
      media: {
        prefix: 'media',
        adapter: () => adapter,
      },
    },
  })
  const existingTask = { slug: 'existing-task', handler: async () => ({ output: {} }) }
  const config = plugin({
    collections: [{ slug: 'media', fields: [], upload: { imageSizes: [] } }],
    jobs: { tasks: [existingTask] },
  } as never)
  const cleanupTask = config.jobs?.tasks?.find((task: { slug: string }) => task.slug === 'cloud-storage-cleanup-media')
  assert.ok(cleanupTask)
  assert.equal(config.jobs?.tasks?.some((task: { slug: string }) => task.slug === 'existing-task'), true)
  assert.equal(cleanupTask.retries?.attempts, 5)
  assert.equal(cleanupTask.retries?.backoff?.type, 'exponential')

  const pathModule = await import(storagePathURL)
  const prefixModule = await import(prefixURL)
  const currentDoc = { ...makeDoc(), prefix: undefined }
  const docPrefix = prefixModule.buildPrefixWithObjectKey({
    objectKey: currentDoc._objectKey,
    prefix: currentDoc.prefix,
  })
  const storageFilePath = pathModule.buildStoragePathData({
    collectionPrefix: 'media',
    docPrefix,
    filename: 'original.png',
    useCompositePrefixes: false,
  }).storageFilePath
  const input = {
    docID: currentDoc.id,
    docSnapshot: currentDoc,
    filename: 'original.png',
    storageFilePath,
  }
  const req = {
    payload: {
      find: async () => ({ docs: [currentDoc] }),
    },
  }

  const output = await cleanupTask.handler({ input, req } as never)

  assert.deepEqual(output, { output: { deleted: false } })
  assert.deepEqual(deleteCalls, [])
})

test('deletes an S3 object only when the current media document no longer references its key', async () => {
  const cloudStoragePlugin = await loadCloudStoragePlugin()
  const deleteCalls: DeleteCall[] = []
  const adapter = {
    name: 's3',
    fields: [],
    generateURL: async () => 'https://example.test/media/original.png',
    handleUpload: async () => ({}),
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
    },
    staticHandler: async () => new Response(null, { status: 404 }),
  }
  const plugin = cloudStoragePlugin({
    collections: {
      media: {
        prefix: 'media',
        adapter: () => adapter,
      },
    },
  })
  const config = plugin({
    collections: [{ slug: 'media', fields: [], upload: { imageSizes: [] } }],
    jobs: { tasks: [] },
  } as never)
  const cleanupTask = config.jobs?.tasks?.find((task: { slug: string }) => task.slug === 'cloud-storage-cleanup-media')
  assert.ok(cleanupTask)
  const pathModule = await import(storagePathURL)
  const prefixModule = await import(prefixURL)
  const oldDoc = makeDoc('original.png')
  const docPrefix = prefixModule.buildPrefixWithObjectKey({
    objectKey: oldDoc._objectKey,
    prefix: oldDoc.prefix,
  })
  const storageFilePath = pathModule.buildStoragePathData({
    collectionPrefix: 'media',
    docPrefix,
    filename: 'original.png',
    useCompositePrefixes: false,
  }).storageFilePath
  const input = {
    docID: 'media-record-1',
    docSnapshot: oldDoc,
    filename: 'original.png',
    storageFilePath,
  }
  const req = {
    payload: {
      find: async () => ({ docs: [makeDoc('replacement.png')] }),
    },
  }

  const output = await cleanupTask.handler({ input, req } as never)

  assert.deepEqual(output, { output: { deleted: true } })
  assert.deepEqual(deleteCalls, [{ filename: 'original.png', storageFilePath: 'media/original.png' }])
})

test('does not register durable cleanup tasks for versioned collections', async () => {
  const cloudStoragePlugin = await loadCloudStoragePlugin()
  const adapter = {
    name: 's3',
    fields: [],
    generateURL: async () => 'https://example.test/media/original.png',
    handleUpload: async () => ({}),
    handleDelete: async () => {},
    staticHandler: async () => new Response(null, { status: 404 }),
  }
  const plugin = cloudStoragePlugin({
    collections: {
      media: {
        prefix: 'media',
        adapter: () => adapter,
      },
    },
  })
  const config = plugin({
    collections: [{ slug: 'media', fields: [], upload: { imageSizes: [] }, versions: { drafts: true } }],
    jobs: { tasks: [] },
  } as never)

  assert.equal(config.jobs?.tasks?.some((task: { slug: string }) => task.slug === 'cloud-storage-cleanup-media'), false)
})

test('rethrows cleanup failures so the Payload job runner can retry them', async () => {
  const adapter = {
    name: 's3',
    fields: [],
    generateURL: async () => 'https://example.test/media/original.png',
    handleUpload: async () => ({}),
    handleDelete: async () => {
      throw new Error('controlled S3 delete failure')
    },
    staticHandler: async () => new Response(null, { status: 404 }),
  }
  const cloudStoragePlugin = await loadCloudStoragePlugin()
  const plugin = cloudStoragePlugin({
    collections: {
      media: {
        prefix: 'media',
        adapter: () => adapter,
      },
    },
  } as never)
  const config = plugin({
    collections: [{ slug: 'media', fields: [], upload: { imageSizes: [] } }],
    jobs: { tasks: [] },
  } as never)
  const cleanupTask = config.jobs?.tasks?.find((task: { slug: string }) => task.slug === 'cloud-storage-cleanup-media')
  assert.ok(cleanupTask)
  const input = {
    docID: 'media-record-1',
    docSnapshot: makeDoc('original.png'),
    filename: 'original.png',
    storageFilePath: 'media/original.png',
  }
  const req = {
    payload: {
      find: async () => ({ docs: [] }),
    },
  }

  await assert.rejects(cleanupTask.handler({ input, req } as never), /controlled S3 delete failure/)
})
