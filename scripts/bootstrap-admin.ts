import config from '../src/payload.config'
import { getPayload } from 'payload'
import { assertBootstrapCredentials } from '../src/lib/runtime-env'

const bootstrapEnvironment = {
  ...process.env,
  BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL,
  BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD,
}

delete process.env.BOOTSTRAP_ADMIN_EMAIL
delete process.env.BOOTSTRAP_ADMIN_PASSWORD

const credentials = assertBootstrapCredentials(bootstrapEnvironment)
const email = credentials.email
let password = credentials.password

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
  }
} finally {
  password = ''
  await payload?.destroy()
}
