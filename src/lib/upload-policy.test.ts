import assert from 'node:assert/strict'
import test from 'node:test'
import { uploadPolicy } from './upload-policy'

test('pins the Payload multipart file, request, and field limits', () => {
  assert.deepEqual(uploadPolicy.limits, {
    fields: 20,
    fieldSize: 1024 * 1024,
    files: 3,
    fileSize: 20 * 1024 * 1024,
  })
  assert.equal(uploadPolicy.requestSizeLimit, 50 * 1024 * 1024)
})

test('rejects uploads that exceed limits instead of accepting truncated files', () => {
  assert.equal(uploadPolicy.abortOnLimit, true)
  assert.equal(uploadPolicy.responseOnLimit, 'File size limit has been reached')
})

test('keeps the existing memory-buffering behavior explicit until deployment storage is selected', () => {
  assert.equal(uploadPolicy.useTempFiles, false)
  assert.equal(uploadPolicy.uploadTimeout, 60_000)
})
