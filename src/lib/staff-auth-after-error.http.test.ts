import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { REST_POST } from '@payloadcms/next/routes'
import { getPayload } from 'payload'
import config from '../payload.config'

test('Payload root afterError hook classifies staff login failures without collecting credentials', async () => {
  const payload = await getPayload({ config })
  const suffix = randomUUID()
  const email = `compass-after-error-${suffix}@example.test`
  const password = `Compass-test-${randomUUID()}-A9!`
  const observed: Array<{ errorName: string; status?: number; actorPresent: boolean }> = []
  const originalHooks = payload.config.hooks.afterError ?? []

  const observeAuthenticationFailure = ({
    collection,
    error,
    req,
    result,
  }: {
    collection?: { slug: string }
    error: Error
    req: { user?: unknown }
    result?: { status?: number }
  }) => {
    if (collection?.slug !== 'staff-users') return
    if (error.name !== 'AuthenticationError' && error.name !== 'LockedAuth') return

    observed.push({
      errorName: error.name,
      status: result?.status,
      actorPresent: Boolean(req.user),
    })
  }

  payload.config.hooks.afterError = [...originalHooks, observeAuthenticationFailure]

  const login = (candidateEmail: string, candidatePassword: string) =>
    REST_POST(payload.config)(
      new Request('http://localhost:3000/api/staff-users/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: candidateEmail, password: candidatePassword }),
      }),
      { params: Promise.resolve({ slug: ['staff-users', 'login'] }) },
    )

  let userID: string | number | undefined

  try {
    const user = await payload.create({
      collection: 'staff-users',
      overrideAccess: true,
      data: {
        name: 'Compass afterError integration test',
        email,
        password,
        role: 'administrator',
      },
    })
    userID = user.id

    const knownAccountFailure = await login(email, `incorrect-${randomUUID()}`)
    assert.equal(knownAccountFailure.status, 401)

    const unknownAccountFailure = await login(`missing-${suffix}@example.test`, `incorrect-${randomUUID()}`)
    assert.equal(unknownAccountFailure.status, 401)

    await payload.update({
      collection: 'staff-users',
      id: user.id,
      overrideAccess: true,
      data: {
        loginAttempts: 5,
        lockUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      },
    })

    const lockedAccountFailure = await login(email, password)
    assert.equal(lockedAccountFailure.status, 401)

    assert.deepEqual(
      observed.map(({ errorName, status, actorPresent }) => ({ errorName, status, actorPresent })),
      [
        { errorName: 'AuthenticationError', status: 401, actorPresent: false },
        { errorName: 'AuthenticationError', status: 401, actorPresent: false },
        { errorName: 'LockedAuth', status: 401, actorPresent: false },
      ],
    )
  } finally {
    payload.config.hooks.afterError = originalHooks

    if (userID !== undefined) {
      await payload.delete({
        collection: 'staff-users',
        id: userID,
        overrideAccess: true,
      }).catch(() => undefined)
    }

    await payload.destroy()
  }
})
