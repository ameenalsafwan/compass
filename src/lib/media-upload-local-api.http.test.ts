import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import test from 'node:test'
import { getPayload } from 'payload'

import config from '../payload.config'

test('Local API upload rollback leaves durable cleanup jobs for written files', async (t) => {
  const payload = await getPayload({ config })
  const mediaCollection = payload.collections.media.config
  const upload = mediaCollection.upload
  if (!upload || typeof upload !== 'object' || upload.disableLocalStorage || upload.adapter) {
    await payload.destroy()
    t.skip('The integration test requires local media storage.')
    return
  }

  const suffix = randomUUID()
  const filename = `local-api-rollback-${suffix}.png`
  const hooks = mediaCollection.hooks as unknown as {
    afterChange: Array<(args: { req: { context: Record<string, unknown> } }) => Promise<unknown>>
  }
  const originalAfterChange = [...(hooks.afterChange ?? [])]
  const filePaths: string[] = []
  const jobIDs: Array<string | number> = []

  hooks.afterChange = [
    ...originalAfterChange,
    async ({ req }) => {
      if (req.context.forceLocalMediaRollback === true) {
        throw new Error('Synthetic Local API afterChange rollback.')
      }
    },
  ]

  try {
    const png = await sharp({
      create: {
        width: 1600,
        height: 900,
        channels: 3,
        background: { r: 32, g: 96, b: 144 },
      },
    }).png().toBuffer()

    const testStartedAt = Date.now()
    await assert.rejects(
      payload.create({
        collection: 'media',
        data: {
          rightsHolder: 'COMPASS Local API integration test',
          licenseName: 'Synthetic test license',
          licenseEvidence: 'Synthetic fixture for durable Local API cleanup.',
          rightsVerified: false,
        },
        file: {
          data: png,
          mimetype: 'image/png',
          name: filename,
          size: png.length,
        } as never,
        context: { forceLocalMediaRollback: true },
      }),
      /Synthetic Local API afterChange rollback/,
    )

    const queued = await payload.find({
      collection: 'payload-jobs',
      where: { queue: { equals: 'storage-cleanup' } },
      depth: 0,
      limit: 100,
      overrideAccess: true,
    })
    const relevantJobs = queued.docs.filter((job) => {
      const input = job.input as { filename?: string; staticDir?: string } | undefined
      return input?.staticDir === (upload.staticDir || mediaCollection.slug) &&
        new Date(job.createdAt).getTime() >= testStartedAt - 5_000
    })

    assert.equal(
      relevantJobs.length,
      3,
      `Local API rollback should leave original and resized cleanup jobs persisted: ${JSON.stringify(relevantJobs.map((job) => job.input))}`,
    )
    for (const job of relevantJobs) {
      const input = job.input as { filename: string; staticDir: string }
      const filePath = path.resolve(input.staticDir, input.filename)
      filePaths.push(filePath)
      jobIDs.push(job.id)
      await fs.stat(filePath)
    }

    const remainingMedia = await payload.find({
      collection: 'media',
      where: { filename: { equals: filename } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(remainingMedia.docs.length, 0)

    for (const filePath of filePaths) {
      await fs.stat(filePath)
    }
  } finally {
    hooks.afterChange = originalAfterChange
    for (const filePath of filePaths) {
      await fs.rm(filePath, { force: true }).catch(() => undefined)
    }
    for (const jobID of jobIDs) {
      await payload.delete({
        collection: 'payload-jobs',
        id: jobID,
        depth: 0,
        overrideAccess: true,
      }).catch(() => undefined)
    }
    await payload.destroy()
  }
})

test('Local API rejects an oversized file before writing files or queuing cleanup jobs', async (t) => {
  const payload = await getPayload({ config })
  const mediaCollection = payload.collections.media.config
  const upload = mediaCollection.upload
  if (!upload || typeof upload !== 'object' || upload.disableLocalStorage || upload.adapter) {
    await payload.destroy()
    t.skip('The integration test requires local media storage.')
    return
  }

  const filename = `local-api-oversized-${randomUUID()}.png`
  const fileSize = 20 * 1024 * 1024 + 1
  const filePath = path.resolve(upload.staticDir || mediaCollection.slug, filename)

  try {
    await assert.rejects(
      payload.create({
        collection: 'media',
        data: {
          rightsHolder: 'COMPASS Local API limit test',
          licenseName: 'Synthetic test license',
          licenseEvidence: 'Synthetic fixture for the Local API size guard.',
          rightsVerified: false,
        },
        file: {
          data: Buffer.alloc(fileSize),
          mimetype: 'image/png',
          name: filename,
          size: fileSize,
        } as never,
      }),
      /20 MiB limit/,
    )

    const remainingMedia = await payload.find({
      collection: 'media',
      where: { filename: { equals: filename } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(remainingMedia.docs.length, 0)

    const cleanupJobs = await payload.find({
      collection: 'payload-jobs',
      where: { queue: { equals: 'storage-cleanup' } },
      depth: 0,
      limit: 100,
      overrideAccess: true,
    })
    const matchingCleanupJobs = cleanupJobs.docs.filter((job) => {
      const input = job.input as { filename?: string } | undefined
      return input?.filename === filename
    })
    assert.equal(matchingCleanupJobs.length, 0)
    await assert.rejects(fs.stat(filePath), { code: 'ENOENT' })
  } finally {
    await fs.rm(filePath, { force: true }).catch(() => undefined)
    await payload.destroy()
  }
})
