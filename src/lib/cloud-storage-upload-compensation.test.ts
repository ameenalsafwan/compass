import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

type TestRequest = {
  context: Record<string, unknown>
  file: { data: Buffer; size: number }
  payloadUploadSizes: Record<string, Buffer>
  query: Record<string, unknown>
  payload: {
    update: (...args: unknown[]) => Promise<unknown>
    delete: (...args: unknown[]) => Promise<unknown>
    jobs: { queue: (...args: unknown[]) => Promise<{ id: string }> }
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

const loadAfterChangeHook = async () => {
  const module = await import(afterChangeURL)
  return module.getAfterChangeHook as (options: unknown) => (args: unknown) => Promise<unknown>
}

const makeDoc = (filename = 'original.png') => ({
  id: 'media-record-1',
  filename,
  mimeType: 'image/png',
  sizes: {
    card: { filename: filename.replace('.png', '-card.png'), mimeType: 'image/png' },
    wide: { filename: filename.replace('.png', '-wide.png'), mimeType: 'image/png' },
  },
})

const makeRequest = (updateError?: Error) => {
  const updates: unknown[] = []
  const logs: unknown[] = []
  const queuedJobs: unknown[] = []
  const deletedJobs: unknown[] = []
  let nextJobId = 0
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
      delete: async (...args: unknown[]) => {
        deletedJobs.push(args[0])
        return {}
      },
      jobs: {
        queue: async (...args: unknown[]) => {
          queuedJobs.push(args[0])
          nextJobId += 1
          return { id: `cleanup-job-${nextJobId}` }
        },
      },
      logger: { error: (entry) => logs.push(entry) },
    },
  }
  return { req, updates, logs, originalUpdate, queuedJobs, deletedJobs }
}

const makeHook = async (
  adapter: unknown,
  req: TestRequest,
  operation: 'create' | 'update' = 'create',
  previousDoc?: unknown,
) => {
  const getAfterChangeHook = await loadAfterChangeHook()
  const hook = getAfterChangeHook({
    adapter,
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
  const { req, updates, logs, originalUpdate, queuedJobs, deletedJobs } = makeRequest()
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
  assert.equal(queuedJobs.length, 3)
  assert.equal(deletedJobs.length, 2)
  assert.deepEqual(
    deleteCalls.map((call) => call.filename).sort(),
    ['original-card.png', 'original-wide.png', 'original.png'],
  )
  assert.equal(
    logs.some((entry) => JSON.stringify(entry).includes('Immediate cloud-storage compensation failed')),
    true,
  )
})

test('compensates new cloud objects when metadata persistence fails without deleting reused previous keys', async () => {
  const deleteCalls: DeleteCall[] = []
  const metadataError = new Error('controlled metadata persistence failure')
  const { req, updates, queuedJobs, deletedJobs } = makeRequest(metadataError)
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
  assert.equal(deletedJobs.length, 3)
  assert.deepEqual(
    deleteCalls.map((call) => call.filename).sort(),
    ['original-card.png', 'original-wide.png', 'original.png'],
  )
})

test('refuses to overwrite cloud objects still referenced by the previous document', async () => {
  const uploadCalls: string[] = []
  const deleteCalls: DeleteCall[] = []
  const { req, queuedJobs, deletedJobs } = makeRequest()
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
  assert.deepEqual(deletedJobs, [])
})

test('persists cleanup jobs before upload and removes them in the media transaction after success', async () => {
  const { req, queuedJobs, deletedJobs } = makeRequest()
  const adapter = {
    handleUpload: async ({ file }: { file: { filename: string } }) => ({
      objectId: file.filename,
    }),
    handleDelete: async () => undefined,
  }

  await makeHook(adapter, req)

  assert.equal(queuedJobs.length, 3)
  assert.equal(deletedJobs.length, 3)
  assert.deepEqual(
    deletedJobs.map((args) => (args as { id: string }).id).sort(),
    ['cleanup-job-1', 'cleanup-job-2', 'cleanup-job-3'],
  )
  assert.equal(
    deletedJobs.every((args) => Boolean((args as { req?: unknown }).req)),
    true,
  )
  assert.equal(
    queuedJobs.every((args) => {
      const job = args as { task: string; queue: string; waitUntil: Date }
      return job.task === 'cleanupCloudStorageObject' &&
        job.queue === 'storage-cleanup' &&
        job.waitUntil instanceof Date &&
        job.waitUntil.getTime() > Date.now() + 23 * 60 * 60 * 1000
    }),
    true,
  )
})

test('defers deletion of replaced S3 objects until the durable cleanup job checks committed media references', async () => {
  const deleteCalls: DeleteCall[] = []
  const { req, queuedJobs, deletedJobs } = makeRequest()
  const adapter = {
    name: 's3',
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
  assert.equal(deletedJobs.length, 3)
  const oldObjectJob = queuedJobs.map((args) => args as {
    task: string
    input: { filename: string; mediaId: string; storageFilePath: string }
    queue: string
    waitUntil: Date
  }).find((job) => job.input.filename === 'old.png')
  assert.ok(oldObjectJob)
  assert.equal(oldObjectJob.task, 'cleanupCloudStorageObject')
  assert.equal(oldObjectJob.input.mediaId, 'media-record-1')
  assert.equal(oldObjectJob.input.storageFilePath, 'media/old.png')
  assert.equal(oldObjectJob.queue, 'storage-cleanup')
  assert.ok(oldObjectJob.waitUntil.getTime() > Date.now() + 23 * 60 * 60 * 1000)
})

test('preserves fail-closed cleanup behavior for non-S3 adapters when deleting a previous object fails', async () => {
  const deleteCalls: DeleteCall[] = []
  const { req } = makeRequest()
  const adapter = {
    name: 'gcs',
    handleUpload: async ({ file }: { file: { filename: string } }) => ({
      objectId: file.filename,
    }),
    handleDelete: async ({ filename, storageFilePath }: DeleteCall) => {
      deleteCalls.push({ filename, storageFilePath })
      if (filename === 'old.png') {
        throw new Error('controlled previous-object deletion failure')
      }
    },
  }
  const previousDoc = {
    ...makeDoc('old.png'),
    sizes: {},
  }

  await assert.rejects(
    makeHook(adapter, req, 'update', previousDoc),
    /controlled previous-object deletion failure/,
  )

  assert.deepEqual(
    deleteCalls.map((call) => call.filename),
    ['old.png'],
  )
})
