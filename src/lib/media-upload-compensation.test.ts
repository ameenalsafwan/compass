import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import type { CollectionConfig, PayloadRequest, SanitizedCollectionConfig } from 'payload'

import {
  captureMediaUploadForCompensation,
  cleanupFailedMediaUpload,
  finalizeMediaUploadCompensation,
} from './media-upload-compensation.js'
import { runLocalMediaCleanup } from '../jobs/cleanupLocalMediaFile.js'

const contextKey = '__compassMediaUploadCompensation'

function makeRequest({
  transactionID = 'tx-media-upload',
  noTransaction = false,
  contentType = 'multipart/form-data; boundary=test',
  queueError,
}: {
  transactionID?: string
  noTransaction?: boolean
  contentType?: string
  queueError?: Error
} = {}) {
  const queued: unknown[] = []
  const deleted: unknown[] = []
  const logs: unknown[] = []
  let nextJobId = 0
  const req = {
    file: { name: 'upload.bin' },
    headers: { get: (name: string) => name === 'content-type' ? contentType : null },
    transactionID: noTransaction ? undefined : transactionID,
    context: {},
    payload: {
      jobs: {
        queue: async (args: unknown) => {
          if (queueError) throw queueError
          queued.push(args)
          nextJobId += 1
          return { id: `local-cleanup-${nextJobId}` }
        },
      },
      delete: async (args: unknown) => {
        deleted.push(args)
        return {}
      },
      find: async () => ({ docs: [] }),
      logger: { error: (args: unknown) => logs.push(args) },
      collections: {
        media: { config: { slug: 'media', upload: { staticDir: 'media' } } },
      },
    },
  } as unknown as PayloadRequest

  return { req, queued, deleted, logs }
}

const collection = {
  slug: 'media',
  upload: { staticDir: 'media' },
} as CollectionConfig

test('queues cleanup jobs for original and generated sizes before local file writes', async () => {
  const { req, queued } = makeRequest()

  await captureMediaUploadForCompensation({
    collection,
    data: {
      filename: 'article.png',
      sizes: {
        card: { filename: 'article-card.png' },
        wide: { filename: 'article-wide.png' },
      },
    },
    req,
  })

  assert.equal(queued.length, 3)
  assert.equal(
    queued.every((args) => {
      const job = args as {
        task: string
        queue: string
        waitUntil: Date
        input: { filename: string; staticDir: string }
      }
      return job.task === 'cleanupLocalMediaFile' &&
        job.queue === 'storage-cleanup' &&
        job.waitUntil instanceof Date &&
        job.input.staticDir === 'media'
    }),
    true,
  )
  assert.deepEqual(
    queued.map((args) => (args as { input: { filename: string } }).input.filename).sort(),
    ['article-card.png', 'article-wide.png', 'article.png'],
  )
})

test('queues cleanup jobs for Payload Local API file requests without multipart headers', async () => {
  const { req, queued } = makeRequest({ contentType: 'application/json' })

  await captureMediaUploadForCompensation({
    collection,
    data: { filename: 'local-api-image.png' },
    req,
  })

  assert.equal(queued.length, 1)
  assert.equal(
    (queued[0] as { input: { filename: string } }).input.filename,
    'local-api-image.png',
  )
})

test('fails closed when the durable cleanup job cannot be persisted', async () => {
  const { req, queued } = makeRequest({ queueError: new Error('queue unavailable') })

  await assert.rejects(
    captureMediaUploadForCompensation({
      collection,
      data: { filename: 'article.png' },
      req,
    }),
    /queue unavailable/,
  )
  assert.equal(queued.length, 0)
})

test('deletes cleanup jobs in the media transaction after a successful local upload', async () => {
  const { req, queued, deleted } = makeRequest()
  await captureMediaUploadForCompensation({
    collection,
    data: { filename: 'article.png', sizes: { card: { filename: 'article-card.png' } } },
    req,
  })

  await finalizeMediaUploadCompensation({ req })

  assert.equal(queued.length, 2)
  assert.equal(deleted.length, 2)
  assert.equal(
    deleted.every((args) => Boolean((args as { req?: unknown }).req)),
    true,
  )
  assert.equal((req.context as Record<string, unknown>)[contextKey], undefined)
})

test('keeps jobs queued when the media operation has no transaction', async () => {
  const { req, queued, deleted } = makeRequest({ noTransaction: true })
  await captureMediaUploadForCompensation({
    collection,
    data: { filename: 'article.png' },
    req,
  })

  await finalizeMediaUploadCompensation({ req })

  assert.equal(queued.length, 1)
  assert.equal(deleted.length, 0)
})

test('immediately removes local files and finalizes jobs after an HTTP rollback', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'compass-local-cleanup-'))
  const filenames = ['article.png', 'article-card.png', 'article-wide.png']
  for (const filename of filenames) {
    await fs.writeFile(path.join(directory, filename), 'synthetic-media')
  }

  const { req, deleted } = makeRequest()
  ;(req.context as Record<string, unknown>)[contextKey] = {
    files: filenames.map((filename, index) => ({
      filename,
      cleanupJobId: `cleanup-${index}`,
    })),
    staticDir: directory,
    transactionActive: true,
  }

  await cleanupFailedMediaUpload({
    collection: {
      slug: 'media',
      upload: { staticDir: directory },
    } as SanitizedCollectionConfig,
    req,
  })

  for (const filename of filenames) {
    await assert.rejects(fs.stat(path.join(directory, filename)))
  }
  assert.equal(deleted.length, 3)
  assert.equal(
    deleted.every((args) => !(args as { req?: unknown }).req),
    true,
  )
  await fs.rm(directory, { recursive: true, force: true })
})

test('leaves a retryable job when immediate local deletion fails', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'compass-local-cleanup-failure-'))
  const blockedPath = path.join(directory, 'blocked.png')
  await fs.mkdir(blockedPath)
  const { req, deleted, logs } = makeRequest()
  ;(req.context as Record<string, unknown>)[contextKey] = {
    files: [{ filename: 'blocked.png', cleanupJobId: 'cleanup-blocked' }],
    staticDir: directory,
    transactionActive: true,
  }

  await cleanupFailedMediaUpload({
    collection: {
      slug: 'media',
      upload: { staticDir: directory },
    } as SanitizedCollectionConfig,
    req,
  })

  assert.equal(deleted.length, 0)
  assert.equal(logs.length, 1)
  assert.equal(
    JSON.stringify(logs[0]).includes('Immediate local media cleanup failed'),
    true,
  )
  await fs.rm(directory, { recursive: true, force: true })
})

test('local cleanup job refuses to delete when the storage configuration has changed', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'compass-local-cleanup-config-'))
  const filename = 'orphan.png'
  const filePath = path.join(directory, filename)
  await fs.writeFile(filePath, 'synthetic-media')
  const req = {
    payload: {
      collections: {
        media: { config: { upload: { adapter: 's3', staticDir: directory } } },
      },
      find: async () => ({ docs: [] }),
    },
  } as unknown as PayloadRequest

  const result = await runLocalMediaCleanup({
    input: { filename, staticDir: directory },
    req,
  })

  assert.deepEqual(result, { status: 'storage-config-changed' })
  assert.equal((await fs.readFile(filePath, 'utf8')), 'synthetic-media')
  await fs.rm(directory, { recursive: true, force: true })
})

test('local cleanup job rejects path traversal filenames', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'compass-local-cleanup-path-'))
  const req = {
    payload: {
      collections: {
        media: { config: { upload: { staticDir: directory } } },
      },
      find: async () => ({ docs: [] }),
    },
  } as unknown as PayloadRequest

  await assert.rejects(
    runLocalMediaCleanup({
      input: { filename: '../outside.png', staticDir: directory },
      req,
    }),
    /Unsafe media filename/,
  )
  await fs.rm(directory, { recursive: true, force: true })
})

test('local cleanup job skips referenced files and deletes only unreferenced safe paths', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'compass-local-cleanup-job-'))
  const filename = 'orphan.png'
  const filePath = path.join(directory, filename)
  await fs.writeFile(filePath, 'synthetic-media')
  const req = {
    payload: {
      collections: {
        media: { config: { upload: { staticDir: directory } } },
      },
      find: async () => ({ docs: [] }),
    },
  } as unknown as PayloadRequest

  const deleted = await runLocalMediaCleanup({
    input: { filename, staticDir: directory },
    req,
  })
  assert.deepEqual(deleted, { status: 'deleted' })
  await assert.rejects(fs.stat(filePath))

  await fs.writeFile(filePath, 'synthetic-media')
  const referencedReq = {
    payload: {
      collections: {
        media: { config: { upload: { staticDir: directory } } },
      },
      find: async () => ({ docs: [{ id: 'live-media', filename }] }),
    },
  } as unknown as PayloadRequest
  const referenced = await runLocalMediaCleanup({
    input: { filename, staticDir: directory },
    req: referencedReq,
  })
  assert.deepEqual(referenced, { status: 'referenced' })
  assert.equal((await fs.readFile(filePath, 'utf8')), 'synthetic-media')

  await fs.rm(directory, { recursive: true, force: true })
})
