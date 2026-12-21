import { getPayload } from 'payload'

const databaseURL = process.env.DATABASE_URL

if (process.env.CI !== 'true' || process.env.E2E_SCHEMA_PUSH !== '1' || process.env.NODE_ENV !== 'development') {
  throw new Error('E2E schema preparation is restricted to an explicitly enabled CI development process')
}

if (!databaseURL) {
  throw new Error('DATABASE_URL is required for E2E schema preparation')
}

const databaseHost = new URL(databaseURL).hostname
if (!['localhost', '127.0.0.1', '::1'].includes(databaseHost)) {
  throw new Error('E2E schema preparation is restricted to a loopback database')
}

let payload: Awaited<ReturnType<typeof getPayload>> | undefined

try {
  const { default: config } = await import('../src/payload.config')
  payload = await getPayload({ config })
  console.log('Isolated E2E database schema prepared')
} finally {
  await payload?.destroy()
}
