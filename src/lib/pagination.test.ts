import assert from 'node:assert/strict'
import test from 'node:test'
import { collectPaginatedDocs } from './pagination'

test('collects every page in order until hasNextPage is false', async () => {
  const requestedPages: number[] = []
  const documents = await collectPaginatedDocs(async (page) => {
    requestedPages.push(page)
    if (page === 1) return { docs: ['a', 'b'], hasNextPage: true }
    if (page === 2) return { docs: ['c'], hasNextPage: true }
    return { docs: ['d'], hasNextPage: false }
  })
  assert.deepEqual(requestedPages, [1, 2, 3])
  assert.deepEqual(documents, ['a', 'b', 'c', 'd'])
})

test('returns an empty result when the first page has no documents', async () => {
  const documents = await collectPaginatedDocs(async () => ({ docs: [], hasNextPage: false }))
  assert.deepEqual(documents, [])
})
