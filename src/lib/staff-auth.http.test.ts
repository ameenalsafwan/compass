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

    const login = (candidatePassword: string) =>
      REST_POST(config)(
        new Request('http://localhost:3000/api/staff-users/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, password: candidatePassword }),
        }),
        { params: Promise.resolve({ slug: ['staff-users', 'login'] }) },
      )

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login(`incorrect-${attempt}-${randomUUID()}`)
      assert.equal(response.status, 401, await response.clone().text())
    }

    const correctPasswordAfterLockout = await login(password)
    assert.equal(correctPasswordAfterLockout.status, 401)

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
