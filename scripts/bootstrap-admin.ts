import config from '../src/payload.config'
import { getPayload } from 'payload'

const email = process.env.BOOTSTRAP_ADMIN_EMAIL
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD

if (!email || !password) {
  throw new Error('BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required.')
}

const payload = await getPayload({ config })

try {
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
  await payload.destroy()
}
