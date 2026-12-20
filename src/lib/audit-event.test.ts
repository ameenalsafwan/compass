import assert from 'node:assert/strict'
import test from 'node:test'
import { recordAuditEvent } from './audit-event'

test('records a minimal event for an authenticated staff actor', async () => {
  let captured: Record<string, unknown> | undefined
  const req = {
    user: { id: 'staff-17', role: 'publisher' },
    payload: {
      create: async (args: { collection: string; data: Record<string, unknown>; overrideAccess?: boolean }) => {
        captured = args
        return {} as never
      },
    },
  }

  await recordAuditEvent({
    req: req as never,
    action: 'article.published',
    targetCollection: 'articles',
    targetID: 42,
    previousValue: 'draft',
    nextValue: 'published',
  })

  assert.deepEqual(captured, {
    collection: 'audit-events',
    data: {
      actorID: 'staff-17',
      actorRole: 'publisher',
      action: 'article.published',
      targetCollection: 'articles',
      targetID: '42',
      previousValue: 'draft',
      nextValue: 'published',
    },
    overrideAccess: true,
    req,
  })
})

test('does not create an event without a recognized staff actor', async () => {
  let calls = 0
  const req = {
    user: null,
    payload: {
      create: async () => {
        calls += 1
        return {} as never
      },
    },
  }

  await recordAuditEvent({
    req: req as never,
    action: 'media.rights_verified',
    targetCollection: 'media',
    targetID: 8,
  })

  assert.equal(calls, 0)
})
