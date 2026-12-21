import assert from 'node:assert/strict'
import test from 'node:test'
import type { Payload } from 'payload'
import { bootstrapInitialAdministrator } from './bootstrap-admin'

const validEnvironment = {
  BOOTSTRAP_ADMIN_EMAIL: 'admin@compass.com',
  BOOTSTRAP_ADMIN_PASSWORD: 'a-unique-bootstrap-password-with-strong-randomness-0123456789',
  PAYLOAD_SECRET: 'a-different-payload-secret-with-more-than-32-characters',
  CRON_SECRET: 'a-different-cron-secret-with-more-than-32-characters',
}

test('is safely repeatable without bootstrap credentials when a staff user already exists', async () => {
  let createCalls = 0
  const payload = {
    find: async () => ({ totalDocs: 1 }),
    create: async () => {
      createCalls += 1
    },
  } as unknown as Pick<Payload, 'create' | 'find'>

  const created = await bootstrapInitialAdministrator({
    environment: {},
    payload,
  })

  assert.equal(created, false)
  assert.equal(createCalls, 0)
})

test('creates the first administrator only with validated credentials', async () => {
  let createdData: Record<string, unknown> | undefined
  const payload = {
    find: async () => ({ totalDocs: 0 }),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      createdData = data
    },
  } as unknown as Pick<Payload, 'create' | 'find'>

  const created = await bootstrapInitialAdministrator({
    environment: { ...validEnvironment },
    payload,
  })

  assert.equal(created, true)
  assert.deepEqual(createdData, {
    email: validEnvironment.BOOTSTRAP_ADMIN_EMAIL,
    password: validEnvironment.BOOTSTRAP_ADMIN_PASSWORD,
    name: 'COMPASS Administrator',
    role: 'administrator',
  })
})

test('does not create an administrator when bootstrap credentials are placeholders', async () => {
  let createCalls = 0
  const payload = {
    find: async () => ({ totalDocs: 0 }),
    create: async () => {
      createCalls += 1
    },
  } as unknown as Pick<Payload, 'create' | 'find'>

  await assert.rejects(
    bootstrapInitialAdministrator({
      environment: {
        BOOTSTRAP_ADMIN_EMAIL: 'admin@example.com',
        BOOTSTRAP_ADMIN_PASSWORD: 'replace-with-a-unique-strong-password',
      },
      payload,
    }),
    /Invalid bootstrap credentials/,
  )
  assert.equal(createCalls, 0)
})
