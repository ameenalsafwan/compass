import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

test('esbuild-kit core utils transform works with the patched esbuild dependency', async () => {
  const projectRequire = createRequire(import.meta.url)
  const payloadDatabaseEntry = projectRequire.resolve('@payloadcms/db-postgres')
  const payloadDatabaseRequire = createRequire(payloadDatabaseEntry)
  const drizzleKitEntry = payloadDatabaseRequire.resolve('drizzle-kit')
  const drizzleKitRequire = createRequire(drizzleKitEntry)
  const esmLoaderEntry = drizzleKitRequire.resolve('@esbuild-kit/esm-loader')
  const esmLoaderRequire = createRequire(esmLoaderEntry)
  const coreUtilsEntry = esmLoaderRequire.resolve('@esbuild-kit/core-utils')
  const coreUtils = await import(pathToFileURL(coreUtilsEntry).href)
  const transform = coreUtils.transform ?? coreUtils.default?.transform

  assert.equal(typeof transform, 'function')

  const result = await transform('const value: number = 42', '/tmp/compass-esbuild-override-fixture.ts')

  assert.match(result.code, /const value\\s*=\\s*42/)
})
