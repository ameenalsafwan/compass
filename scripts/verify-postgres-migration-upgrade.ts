import { getPayload, type Migration } from 'payload'

import { bootstrapInitialAdministrator } from '../src/lib/bootstrap-admin'
import { migrations } from '../src/migrations'

const bootstrapEnvironment = { ...process.env }
const email = bootstrapEnvironment.BOOTSTRAP_ADMIN_EMAIL

delete process.env.BOOTSTRAP_ADMIN_EMAIL
delete process.env.BOOTSTRAP_ADMIN_PASSWORD

if (!email) {
  throw new Error('BOOTSTRAP_ADMIN_EMAIL is required for the PostgreSQL migration upgrade test.')
}

const initialMigration = migrations[0]
const upgradeMigration = migrations[1]

if (!initialMigration || !upgradeMigration) {
  throw new Error('The PostgreSQL migration upgrade test requires at least two registered migrations.')
}

let payload: Awaited<ReturnType<typeof getPayload>> | undefined

try {
  const { default: config } = await import('../src/payload.config')
  payload = await getPayload({ config })

  await payload.db.migrate({ migrations: [initialMigration as unknown as Migration] })

  const created = await bootstrapInitialAdministrator({
    environment: bootstrapEnvironment,
    payload,
  })

  if (!created) {
    throw new Error('The initial migration did not produce an empty staff-users collection for the upgrade test.')
  }

  await payload.db.migrate({ migrations: [upgradeMigration as unknown as Migration] })

  const existingAdministrator = await payload.find({
    collection: 'staff-users',
    where: {
      email: {
        equals: email,
      },
    },
    limit: 1,
    overrideAccess: true,
  })

  if (existingAdministrator.totalDocs !== 1) {
    throw new Error('The existing administrator record did not survive the subsequent PostgreSQL migration.')
  }

  await payload.db.migrateStatus()
  console.log('PostgreSQL migration upgrade preserved the existing administrator record.')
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
