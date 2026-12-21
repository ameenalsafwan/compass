import { getPayload } from 'payload'
import { bootstrapInitialAdministrator } from '../src/lib/bootstrap-admin'

const bootstrapEnvironment = {
  BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL,
  BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD,
  PAYLOAD_SECRET: process.env.PAYLOAD_SECRET,
  CRON_SECRET: process.env.CRON_SECRET,
  POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD,
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
  DATABASE_URL: process.env.DATABASE_URL,
}

delete process.env.BOOTSTRAP_ADMIN_EMAIL
delete process.env.BOOTSTRAP_ADMIN_PASSWORD

let payload: Awaited<ReturnType<typeof getPayload>> | undefined

try {
  const { default: config } = await import('../src/payload.config')
  payload = await getPayload({ config })
  const created = await bootstrapInitialAdministrator({
    environment: bootstrapEnvironment,
    payload,
  })

  console.log(
    created
      ? 'Initial COMPASS administrator created.'
      : 'A staff user already exists. No bootstrap account was created.',
  )
} finally {
  bootstrapEnvironment.BOOTSTRAP_ADMIN_EMAIL = undefined
  bootstrapEnvironment.BOOTSTRAP_ADMIN_PASSWORD = undefined
  bootstrapEnvironment.PAYLOAD_SECRET = undefined
  bootstrapEnvironment.CRON_SECRET = undefined
  bootstrapEnvironment.POSTGRES_PASSWORD = undefined
  bootstrapEnvironment.S3_SECRET_ACCESS_KEY = undefined
  bootstrapEnvironment.DATABASE_URL = undefined
  await payload?.destroy()
}
