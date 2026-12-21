import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createLocalReq, getPayload } from 'payload'

import config from '../payload.config'

test('cleanup job deletion follows the surrounding Payload transaction', async () => {
  const payload = await getPayload({ config })
  const suffix = randomUUID()
  const makeJob = () =>
    payload.jobs.queue({
      task: 'cleanupCloudStorageObject',
      input: {
        filename: `transaction-test-${suffix}.png`,
        mediaId: `media-${suffix}`,
        storageFilePath: `media/transaction-test-${suffix}.png`,
      },
      queue: 'storage-cleanup',
      waitUntil: new Date(Date.now() + 60 * 60 * 1000),
      overrideAccess: true,
    })

  const rollbackJob = await makeJob()
  let rollbackTransactionID: string | number | null | undefined

  try {
    rollbackTransactionID = await payload.db.beginTransaction()
    assert.ok(rollbackTransactionID)
    const rollbackReq = await createLocalReq(
      { req: { transactionID: String(rollbackTransactionID) } },
      payload,
    )
    await payload.delete({
      collection: 'payload-jobs',
      id: rollbackJob.id,
      depth: 0,
      overrideAccess: true,
      req: rollbackReq,
    })
    await payload.db.rollbackTransaction(rollbackTransactionID)
    rollbackTransactionID = undefined

    const restoredJob = await payload.findByID({
      collection: 'payload-jobs',
      id: rollbackJob.id,
      depth: 0,
      overrideAccess: true,
    })
    assert.equal(restoredJob.id, rollbackJob.id)
  } finally {
    if (rollbackTransactionID) {
      try {
        await payload.db.rollbackTransaction(rollbackTransactionID)
      } catch {
        // The transaction may already have been rolled back by the database adapter.
      }
    }
    await payload.delete({
      collection: 'payload-jobs',
      id: rollbackJob.id,
      depth: 0,
      overrideAccess: true,
    }).catch(() => undefined)
  }

  const commitJob = await makeJob()
  try {
    const commitTransactionID = await payload.db.beginTransaction()
    assert.ok(commitTransactionID)
    const commitReq = await createLocalReq(
      { req: { transactionID: String(commitTransactionID) } },
      payload,
    )
    await payload.delete({
      collection: 'payload-jobs',
      id: commitJob.id,
      depth: 0,
      overrideAccess: true,
      req: commitReq,
    })
    await payload.db.commitTransaction(commitTransactionID)

    await assert.rejects(
      payload.findByID({
        collection: 'payload-jobs',
        id: commitJob.id,
        depth: 0,
        overrideAccess: true,
      }),
    )
  } finally {
    await payload.delete({
      collection: 'payload-jobs',
      id: commitJob.id,
      depth: 0,
      overrideAccess: true,
    }).catch(() => undefined)
  }
})
