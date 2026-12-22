import assert from 'node:assert/strict'
import test from 'node:test'

import { assertSearchIndexRebuildEnvironment } from './search-index-rebuild-guards'

const production = {
  args: [],
  nodeEnv: 'production',
  allowWrite: undefined,
  allowProduction: undefined,
}

test('allows a production dry-run without write gates', () => {
  assert.deepEqual(assertSearchIndexRebuildEnvironment(production), { apply: false })
})

test('refuses to initialize Payload outside production before connecting', () => {
  for (const nodeEnv of [undefined, 'development', 'test']) {
    assert.throws(
      () => assertSearchIndexRebuildEnvironment({ ...production, nodeEnv }),
      /non-production configuration may push database schema changes/,
    )
  }
})

test('rejects unknown command-line arguments', () => {
  assert.throws(
    () => assertSearchIndexRebuildEnvironment({ ...production, args: ['--force'] }),
    /Unsupported argument/,
  )
})

test('requires the explicit write gate for apply mode', () => {
  assert.throws(
    () => assertSearchIndexRebuildEnvironment({ ...production, args: ['--apply'] }),
    /COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE=true/,
  )
})

test('requires the separate production gate for apply mode', () => {
  assert.throws(
    () => assertSearchIndexRebuildEnvironment({
      ...production,
      args: ['--apply'],
      allowWrite: 'true',
    }),
    /COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION=true/,
  )
})

test('allows apply only when both independent gates are explicit', () => {
  assert.deepEqual(
    assertSearchIndexRebuildEnvironment({
      ...production,
      args: ['--apply'],
      allowWrite: 'true',
      allowProduction: 'true',
    }),
    { apply: true },
  )
})
