import assert from 'node:assert/strict'
import test from 'node:test'
import type { CollectionConfig, PayloadRequest } from 'payload'

import { runCloudStorageCleanup } from './cleanupCloudStorageObject.js'

const registryKey = Symbol.for('compass.cloudStorageAdapters')

type TestAdapter = {
  handleDelete: (args: Record<string, unknown>) => Promise<void>
}

function registerAdapter(
  adapter?: TestAdapter,
  collection: CollectionConfig = { slug: 'media' } as CollectionConfig,
): void {
  const runtime = globalThis as unknown as Record<PropertyKey, unknown>
  const registry = new Map<string, { adapter: TestAdapter; collection: CollectionConfig }>()
  if (adapter) {
    registry.set('media', {
      adapter,
      collection,
    })
  }
  runtime[registryKey] = registry
}

const input = {
  filename: 'orphaned-image.png',
  mediaId: 'media-123',
  storageFilePath: 'media/orphaned-image.png',
}

function makeRequest(docs: unknown[] = []) {
  const queries: unknown[] = []
  const req = {
    payload: {
      find: async (args: unknown) => {
        queries.push(args)
        return { docs }
      },
    },
  } as unknown as PayloadRequest

  return { req, queries }
}

test('does not delete an object when any live media record references its filename', async () => {
  const deleteCalls: unknown[] = []
  registerAdapter({
    handleDelete: async (args) => {
      deleteCalls.push(args)
    },
  })
  const { req, queries } = makeRequest([{ id: 'another-media-record', filename: input.filename }])

  const result = await runCloudStorageCleanup({ input, req })

  assert.deepEqual(result, { status: 'referenced' })
  assert.deepEqual(deleteCalls, [])
  assert.equal(queries.length, 1)
  const query = queries[0] as {
    collection: string
    depth: number
    limit: number
    overrideAccess: boolean
    where: { or: unknown[] }
  }
  assert.equal(query.collection, 'media')
  assert.equal(query.depth, 0)
  assert.equal(query.limit, 1)
  assert.equal(query.overrideAccess, true)
  assert.equal(query.where.or.length, 3)
})

test('deletes an unreferenced object using the registered provider adapter and exact storage key', async () => {
  const deleteCalls: Record<string, unknown>[] = []
  const adapter = {
    handleDelete: async (args: Record<string, unknown>) => {
      deleteCalls.push(args)
    },
  }
  const collection = { slug: 'media' } as CollectionConfig
  registerAdapter(adapter, collection)
  const { req } = makeRequest([])

  const result = await runCloudStorageCleanup({ input, req })

  assert.deepEqual(result, { status: 'deleted' })
  assert.equal(deleteCalls.length, 1)
  assert.equal(deleteCalls[0].filename, input.filename)
  assert.equal(deleteCalls[0].storageFilePath, input.storageFilePath)
  assert.deepEqual(deleteCalls[0].doc, { id: input.mediaId })
  assert.equal(deleteCalls[0].req, req)
  assert.equal(deleteCalls[0].collection, collection)
})

test('fails and leaves the durable job retryable when the adapter is not registered', async () => {
  registerAdapter()
  const { req } = makeRequest([])

  await assert.rejects(
    runCloudStorageCleanup({ input, req }),
    /adapter is not registered/,
  )
})
