type Environment = Record<string, string | undefined>

export const getProductionEnvironmentErrors = (
  env: Environment,
  isProduction: boolean,
): string[] => {
  if (!isProduction) return []

  const errors: string[] = []
  const databaseURL = env.DATABASE_URL?.trim()
  const payloadSecret = env.PAYLOAD_SECRET?.trim()
  const publicServerURL = env.NEXT_PUBLIC_SERVER_URL?.trim()

  if (!databaseURL) {
    errors.push('DATABASE_URL is required')
  } else {
    try {
      const parsed = new URL(databaseURL)
      if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
        errors.push('DATABASE_URL must be a valid PostgreSQL connection URL')
      }
    } catch {
      errors.push('DATABASE_URL must be a valid PostgreSQL connection URL')
    }
  }

  if (!payloadSecret) {
    errors.push('PAYLOAD_SECRET is required')
  } else if (payloadSecret.length < 32 || /^(replace-with|change-me|example)/i.test(payloadSecret)) {
    errors.push('PAYLOAD_SECRET must be a non-placeholder value of at least 32 characters')
  }

  if (!publicServerURL) {
    errors.push('NEXT_PUBLIC_SERVER_URL is required')
  } else {
    try {
      const parsed = new URL(publicServerURL)
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
        errors.push('NEXT_PUBLIC_SERVER_URL must be an absolute HTTP or HTTPS URL')
      }
    } catch {
      errors.push('NEXT_PUBLIC_SERVER_URL must be an absolute HTTP or HTTPS URL')
    }
  }

  return errors
}

export const assertProductionEnvironment = (
  env: Environment,
  isProduction: boolean,
): void => {
  const errors = getProductionEnvironmentErrors(env, isProduction)
  if (errors.length > 0) {
    throw new Error(`Invalid production environment configuration: ${errors.join('; ')}`)
  }
}
