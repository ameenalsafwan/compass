import assert from 'node:assert/strict'
import fs, { mkdtemp, readFile, rm } from 'fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

test('uploadFiles waits for every parallel write to settle before rejecting', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'compass-upload-race-'))
  const slowPath = join(directory, 'slow.bin')
  const failedPath = join(directory, 'failed.bin')
  const fastPath = join(directory, 'fast.bin')

  let releaseSlowWrite!: () => void
  const slowWriteGate = new Promise<void>((resolveGate) => {
    releaseSlowWrite = resolveGate
  })
  let markSlowWriteStarted!: () => void
  const slowWriteStarted = new Promise<void>((resolveStarted) => {
    markSlowWriteStarted = resolveStarted
  })
  let markFastFailureStarted!: () => void
  const fastFailureStarted = new Promise<void>((resolveStarted) => {
    markFastFailureStarted = resolveStarted
  })

  const originalWriteFile = fs.writeFile
  let slowWriteCompleted = false
  let uploadSettled = false
  let uploadPromise: Promise<unknown> | undefined

  const payloadEntry = fileURLToPath(import.meta.resolve('payload'))
  const uploadFilesURL = pathToFileURL(
    resolve(dirname(payloadEntry), 'uploads/uploadFiles.js'),
  ).href

  try {
    fs.writeFile = async (file, data, options) => {
      const target = String(file)
      if (target === slowPath) {
        markSlowWriteStarted()
        await slowWriteGate
        await originalWriteFile(file, data, options)
        slowWriteCompleted = true
        return
      }

      if (target === failedPath) {
        markFastFailureStarted()
        throw new Error('Controlled sibling write failure')
      }

      return originalWriteFile(file, data, options)
    }

    const { uploadFiles } = await import(uploadFilesURL)
    uploadPromise = uploadFiles(
      { logger: { error: () => undefined } },
      [
        { buffer: Buffer.from('slow'), path: slowPath },
        { buffer: Buffer.from('fail'), path: failedPath },
        { buffer: Buffer.from('fast'), path: fastPath },
      ],
      { t: () => 'Upload failed' },
    ).then(
      () => {
        uploadSettled = true
        return undefined
      },
      (error: unknown) => {
        uploadSettled = true
        return error
      },
    )

    await Promise.all([slowWriteStarted, fastFailureStarted])
    await new Promise<void>((resolveTurn) => setImmediate(resolveTurn))
    assert.equal(
      uploadSettled,
      false,
      'The upload must not reject while a sibling file write is still running',
    )

    releaseSlowWrite()
    const error = await uploadPromise
    assert.ok(error instanceof Error)
    assert.equal(error.name, 'FileUploadError')
    assert.equal(slowWriteCompleted, true)
    assert.equal(await readFile(slowPath, 'utf8'), 'slow')
    assert.equal(await readFile(fastPath, 'utf8'), 'fast')
    await assert.rejects(readFile(failedPath))
  } finally {
    releaseSlowWrite()
    fs.writeFile = originalWriteFile
    if (uploadPromise) await uploadPromise
    await rm(directory, { recursive: true, force: true })
  }
})
