import type { Payload } from 'payload'
import { assertBootstrapCredentials } from './runtime-env'

type BootstrapPayload = Pick<Payload, 'create' | 'find'>

export const bootstrapInitialAdministrator = async ({
  environment,
  payload,
}: {
  environment: Record<string, string | undefined>
  payload: BootstrapPayload
}): Promise<boolean> => {
  const existing = await payload.find({
    collection: 'staff-users',
    limit: 1,
    overrideAccess: true,
  })

  if (existing.totalDocs > 0) {
    return false
  }

  const credentials = assertBootstrapCredentials(environment)
  let password = credentials.password
  credentials.password = ''

  try {
    await payload.create({
      collection: 'staff-users',
      data: {
        email: credentials.email,
        password,
        name: 'COMPASS Administrator',
        role: 'administrator',
      },
      overrideAccess: true,
    })
    return true
  } finally {
    password = ''
  }
}
