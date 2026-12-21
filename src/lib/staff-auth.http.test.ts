import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { REST_POST } from '@payloadcms/next/routes'
import { getPayload } from 'payload'
import config from '../payload.config'

test('staff accounts are locked after five consecutive failed REST login attempts', async () => {
  const payload = await getPayload({ config })
  const suffix = randomUUID()
  const email = `compass-lockout-${suffix}@example.test`
  const password = `Compass-test-${randomUUID()}-A9!`
  const missingEmail = `compass-missing-${suffix}@example.test`
  const logger = payload.logger as unknown as { warn: (...args: unknown[]) => void }
  const originalWarn = logger.warn
  const warnings: unknown[] = []
  logger.warn = (...args: unknown[]) => {
    warnings.push(args[0])
  }

  try {
    const user = await payload.create({
      collection: 'staff-users',
      overrideAccess: true,
      data: {
        name: 'Compass lockout integration test',
        email,
        password,
        role: 'administrator',
      },
    })

    const login = (candidateEmail: string, candidatePassword: string) =>
      REST_POST(config)(
        new Request('http://localhost:3000/api/staff-users/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: candidateEmail, password: candidatePassword }),
        }),
        { params: Promise.resolve({ slug: ['staff-users', 'login'] }) },
      )

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login(email, `incorrect-${attempt}-${randomUUID()}`)
      assert.equal(response.status, 401, await response.clone().text())
    }

    const unknownAccount = await login(missingEmail, `incorrect-${randomUUID()}`)
    assert.equal(unknownAccount.status, 401)

    const correctPasswordAfterLockout = await login(email, password)
    assert.equal(correctPasswordAfterLockout.status, 401)

    const failureEvents = warnings.filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry && typeof entry === 'object' && 'event' in entry && entry.event === 'staff.login_failed'),
    )
    assert.deepEqual(
      failureEvents.map((event) => event.category).sort(),
      ['invalid_credentials', 'locked_account'],
    )
    const serializedEvents = JSON.stringify(failureEvents)
    assert.equal(serializedEvents.includes(email), false)
    assert.equal(serializedEvents.includes(missingEmail), false)
    assert.equal(serializedEvents.includes(password), false)

    const storedUser = await payload.findByID({
      collection: 'staff-users',
      id: user.id,
      overrideAccess: true,
      showHiddenFields: true,
    }) as unknown as { loginAttempts?: number; lockUntil?: string | null }

    assert.ok((storedUser.loginAttempts ?? 0) >= 5)
    assert.ok(storedUser.lockUntil)
    assert.ok(Date.parse(storedUser.lockUntil) > Date.now())
  } finally {
    logger.warn = originalWarn
    const users = await payload.find({
      collection: 'staff-users',
      where: { email: { equals: email } },
      limit: 1,
      overrideAccess: true,
    })
    for (const user of users.docs) {
      await payload.delete({
        collection: 'staff-users',
        id: user.id,
        overrideAccess: true,
      }).catch(() => undefined)
    }
    await payload.destroy()
  }
})
