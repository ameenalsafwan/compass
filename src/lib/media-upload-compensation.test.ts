import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CollectionConfig, PayloadRequest, SanitizedCollectionConfig } from 'payload'
import test from 'node:test'
import {
  captureMediaUploadForCompensation,
  cleanupFailedMediaUpload,
} from './media-upload-compensation'

const makeRequest = (directory: string, transactionID: unknown = 'transaction-1') => {
  const errors: unknown[] = []
  const req = {
    context: {},
    file: { name: 'local-api-upload' },
    headers: new Headers({ 'content-type': 'application/json' }),
    payload: { logger: { error: (entry: unknown) => errors.push(entry) } },
    transactionID,
  } as unknown as PayloadRequest

  return { req, errors, directory }
}

test('captures Local API upload artifacts without an HTTP multipart content type', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'compass-local-api-upload-'))
  try {
    const { req } = makeRequest(directory)
    const collection: CollectionConfig = {
      slug: 'media',
      upload: { staticDir: directory },
      fields: [],
    }

    await captureMediaUploadForCompensation({
      collection,
      data: {
        filename: 'original.png',
        sizes: {
          card: { filename: 'card.png' },
          wide: { filename: 'wide.png' },
        },
      },
      req,
    })

    const captured = Object.values(req.context as Record<string, unknown>).find(
      (value) => typeof value === 'object' && value !== null,
    ) as { filenames?: string[]; staticDir?: string } | undefined

    assert.deepEqual(captured?.filenames, ['original.png', 'card.png', 'wide.png'])
    assert.equal(captured?.staticDir, directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('cleans captured Local API files after a transaction rollback', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'compass-local-api-cleanup-'))
  try {
    const { req, errors } = makeRequest(directory)
    const collection: CollectionConfig = {
      slug: 'media',
      upload: { staticDir: directory },
      fields: [],
    }
    const filenames = ['original.png', 'card.png', 'wide.png']

    for (const filename of filenames) {
      await writeFile(path.join(directory, filename), filename)
    }

    await captureMediaUploadForCompensation({
      collection,
      data: {
        filename: filenames[0],
        sizes: {
          card: { filename: filenames[1] },
          wide: { filename: filenames[2] },
        },
      },
      req,
    })

    await cleanupFailedMediaUpload({
      collection: collection as SanitizedCollectionConfig,
      req,
    })

    for (const filename of filenames) {
      await assert.rejects(readFile(path.join(directory, filename)))
    }
    assert.equal(errors.length, 0)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('does not capture Local API files without an active transaction', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'compass-local-api-no-tx-'))
  try {
    const { req } = makeRequest(directory, null)
    const collection: CollectionConfig = {
      slug: 'media',
      upload: { staticDir: directory },
      fields: [],
    }

    await captureMediaUploadForCompensation({
      collection,
      data: { filename: 'uncommitted.png' },
      req,
    })

    assert.deepEqual(Object.keys(req.context as Record<string, unknown>), [])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
