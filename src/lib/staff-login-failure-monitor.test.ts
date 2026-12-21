import assert from 'node:assert/strict'
import { AuthenticationError, LockedAuth } from 'payload'
import test from 'node:test'

import { createStaffLoginFailureMonitor, markStaffLoginAttempt } from './staff-login-failure-monitor'

const makeRequest = (marked = true) => {
  const warnings: Record<string, unknown>[] = []
  return {
    warnings,
    req: {
      context: marked ? { staffLoginAttempt: true } : {},
      payload: {
        logger: {
          warn: (entry: Record<string, unknown>) => warnings.push(entry),
        },
      },
    },
  }
}

test('aggregates repeated invalid-credential failures within a fixed window', () => {
  const monitor = createStaffLoginFailureMonitor(60_000)
  const { req, warnings } = makeRequest()

  assert.equal(monitor({ error: new AuthenticationError(), req, now: 1_000 }), true)
  assert.equal(monitor({ error: new AuthenticationError(), req, now: 1_001 }), false)
  assert.equal(monitor({ error: new AuthenticationError(), req, now: 1_002 }), false)
  assert.equal(monitor({ error: new AuthenticationError(), req, now: 1_003 }), false)

  assert.deepEqual(warnings, [
    {
      event: 'staff.login_failed',
      category: 'invalid_credentials',
      suppressedAttempts: 0,
    },
  ])

  assert.equal(monitor({ error: new AuthenticationError(), req, now: 61_000 }), true)
  assert.deepEqual(warnings[1], {
    event: 'staff.login_failed',
    category: 'invalid_credentials',
    suppressedAttempts: 3,
  })
})

test('records locked-account signals separately from invalid credentials', () => {
  const monitor = createStaffLoginFailureMonitor()
  const { req, warnings } = makeRequest()

  assert.equal(monitor({ error: new AuthenticationError(), req, now: 1_000 }), true)
  assert.equal(monitor({ error: new LockedAuth(), req, now: 1_001 }), true)

  assert.deepEqual(
    warnings.map(({ category }) => category),
    ['invalid_credentials', 'locked_account'],
  )
})

test('ignores unmarked requests and errors unrelated to authentication', () => {
  const monitor = createStaffLoginFailureMonitor()
  const marked = makeRequest()
  const unmarked = makeRequest(false)

  assert.equal(monitor({ error: new AuthenticationError(), req: unmarked.req, now: 1_000 }), false)
  assert.equal(monitor({ error: new Error('database unavailable'), req: marked.req, now: 1_000 }), false)
  assert.deepEqual(marked.warnings, [])
  assert.deepEqual(unmarked.warnings, [])
})

test('does not let logger failures alter authentication handling', () => {
  const monitor = createStaffLoginFailureMonitor()
  const req = {
    context: { staffLoginAttempt: true },
    payload: {
      logger: {
        warn: () => {
          throw new Error('logger unavailable')
        },
      },
    },
  }

  assert.doesNotThrow(() => monitor({ error: new AuthenticationError(), req, now: 1_000 }))
})


test('initializes request context before marking a staff login attempt', () => {
  const req = { context: undefined } as unknown as Parameters<typeof markStaffLoginAttempt>[0]

  markStaffLoginAttempt(req)

  assert.deepEqual(req.context, { staffLoginAttempt: true })
})
