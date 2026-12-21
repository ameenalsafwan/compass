import config from '../src/payload.config'
import { getPayload } from 'payload'
import { assertBootstrapCredentials } from '../src/lib/runtime-env'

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
  payload = await getPayload({ config })
  const existing = await payload.find({
    collection: 'staff-users',
    limit: 1,
    overrideAccess: true,
  })

  if (existing.totalDocs > 0) {
    console.log('A staff user already exists. No bootstrap account was created.')
  } else {
    const credentials = assertBootstrapCredentials(bootstrapEnvironment)
    const email = credentials.email
    let password = credentials.password
    credentials.password = ''

    try {
      await payload.create({
        collection: 'staff-users',
        data: {
          email,
          password,
          name: 'COMPASS Administrator',
          role: 'administrator',
        },
        overrideAccess: true,
      })
      console.log('Initial COMPASS administrator created.')
    } finally {
      password = ''
    }
  }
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
