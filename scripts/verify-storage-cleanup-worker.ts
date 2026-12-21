import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'

import config from '../src/payload.config'

const staticDir = 'media'
const filename = `cleanup-worker-${randomUUID()}.tmp`
const directory = path.resolve(staticDir)
const filePath = path.join(directory, filename)

const payload = await getPayload({ config })

try {
  await fs.mkdir(directory, { recursive: true })
  await fs.writeFile(filePath, 'storage-cleanup-worker-verification')

  await payload.jobs.queue({
    task: 'cleanupLocalMediaFile',
    input: {
      filename,
      staticDir,
    },
    queue: 'storage-cleanup',
    overrideAccess: true,
  })

  await payload.jobs.run({
    queue: 'storage-cleanup',
    limit: 1,
    overrideAccess: true,
  })

  try {
    await fs.access(filePath)
    throw new Error('The storage-cleanup worker did not remove its queued local file.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  }

  console.log('Storage-cleanup worker processed and removed the queued local file.')
} finally {
  await fs.rm(filePath, { force: true })
  await payload.destroy()
}
