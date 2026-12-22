import assert from 'node:assert/strict'
import test from 'node:test'
import { assertUploadFileSize, uploadPolicy } from './upload-policy'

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

test('accepts the exact per-file limit and rejects oversized or unverifiable file sizes', () => {
  assert.doesNotThrow(() => assertUploadFileSize(uploadPolicy.limits.fileSize))
  assert.doesNotThrow(() => assertUploadFileSize(1024, 1024))
  assert.doesNotThrow(() => assertUploadFileSize('1024', 1024))
  assert.doesNotThrow(() => assertUploadFileSize(undefined, 1024))
  assert.doesNotThrow(() => assertUploadFileSize(null, 1024))
  assert.throws(() => assertUploadFileSize(undefined), /verifiable declared size or buffer length/)
  assert.throws(() => assertUploadFileSize(uploadPolicy.limits.fileSize + 1), /20 MiB limit/)
  assert.throws(() => assertUploadFileSize(1, uploadPolicy.limits.fileSize + 1), /20 MiB limit/)
  assert.throws(() => assertUploadFileSize(1024, 1025), /does not match its buffer length/)
  for (const invalidBufferLength of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1024']) {
    assert.throws(() => assertUploadFileSize(1024, invalidBufferLength), /buffer length must be a non-negative safe integer/)
  }
  for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 'not-a-size']) {
    assert.throws(() => assertUploadFileSize(invalid), /non-negative safe integer/)
  }
})
