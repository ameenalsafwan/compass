type Environment = Record<string, string | undefined>

export const isStrongSecret = (value: string): boolean =>
  value.length >= 32 && !/^(replace-with|change-me|example)/i.test(value)

export const getProductionEnvironmentErrors = (
  env: Environment,
  isProduction: boolean,
): string[] => {
  if (!isProduction) return []

  const errors: string[] = []
  const databaseURL = env.DATABASE_URL?.trim()
  const payloadSecret = env.PAYLOAD_SECRET?.trim()
  const publicServerURL = env.NEXT_PUBLIC_SERVER_URL?.trim()
  const cronSecret = env.CRON_SECRET?.trim()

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
  } else if (!isStrongSecret(payloadSecret)) {
    errors.push('PAYLOAD_SECRET must be a non-placeholder value of at least 32 characters')
  }

  if (!publicServerURL) {
    errors.push('NEXT_PUBLIC_SERVER_URL is required')
  } else {
    try {
      const parsed = new URL(publicServerURL)
      if (
        parsed.protocol !== 'https:' ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password ||
        parsed.pathname !== '/' ||
        parsed.search ||
        parsed.hash
      ) {
        errors.push('NEXT_PUBLIC_SERVER_URL must be an HTTPS origin without credentials, path, query, or fragment')
      }
    } catch {
      errors.push('NEXT_PUBLIC_SERVER_URL must be an HTTPS origin without credentials, path, query, or fragment')
    }
  }

  if (!cronSecret) {
    errors.push('CRON_SECRET is required')
  } else if (!isStrongSecret(cronSecret)) {
    errors.push('CRON_SECRET must be a non-placeholder value of at least 32 characters')
  }

  const s3Values = [
    env.S3_BUCKET?.trim(),
    env.S3_REGION?.trim(),
    env.S3_ACCESS_KEY_ID?.trim(),
    env.S3_SECRET_ACCESS_KEY?.trim(),
  ]
  const configuredS3Values = s3Values.filter(Boolean).length
  if (configuredS3Values > 0 && configuredS3Values !== s3Values.length) {
    errors.push('S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY must be configured together')
  }

  const s3Endpoint = env.S3_ENDPOINT?.trim()
  if (s3Endpoint) {
    try {
      const parsed = new URL(s3Endpoint)
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
        errors.push('S3_ENDPOINT must be an HTTPS URL without embedded credentials')
      }
    } catch {
      errors.push('S3_ENDPOINT must be an HTTPS URL without embedded credentials')
    }
    if (configuredS3Values !== s3Values.length) {
      errors.push('S3_ENDPOINT cannot be configured without complete S3 credentials')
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


export const getBootstrapCredentialErrors = (env: Environment): string[] => {
  const email = env.BOOTSTRAP_ADMIN_EMAIL?.trim()
  const password = env.BOOTSTRAP_ADMIN_PASSWORD
  const errors: string[] = []
  let databasePassword: string | undefined

  try {
    const encodedPassword = env.DATABASE_URL ? new URL(env.DATABASE_URL).password : ''
    try {
      databasePassword = decodeURIComponent(encodedPassword)
    } catch {
      databasePassword = encodedPassword
    }
  } catch {
    databasePassword = undefined
  }

  if (!email) {
    errors.push('BOOTSTRAP_ADMIN_EMAIL is required')
  } else {
    const domain = email.split('@').at(-1)?.toLowerCase()
    if (
      domain === 'example.com' ||
      domain === 'example.net' ||
      domain === 'example.org' ||
      domain === 'example.test' ||
      domain === 'test' ||
      domain?.endsWith('.test') ||
      domain?.endsWith('.example') ||
      domain?.endsWith('.invalid')
    ) {
      errors.push('BOOTSTRAP_ADMIN_EMAIL must not use a reserved example domain')
    }
  }

  if (!password) {
    errors.push('BOOTSTRAP_ADMIN_PASSWORD is required')
  } else if (!isStrongSecret(password)) {
    errors.push('BOOTSTRAP_ADMIN_PASSWORD must be a non-placeholder value of at least 32 characters')
  } else if (
    [
      env.PAYLOAD_SECRET,
      env.CRON_SECRET,
      env.POSTGRES_PASSWORD,
      env.S3_SECRET_ACCESS_KEY,
      databasePassword,
    ].some((secret) => Boolean(secret) && secret === password)
  ) {
    errors.push('BOOTSTRAP_ADMIN_PASSWORD must not reuse another application or infrastructure secret')
  }

  return errors
}

export const assertBootstrapCredentials = (
  env: Environment,
): { email: string; password: string } => {
  const errors = getBootstrapCredentialErrors(env)
  if (errors.length > 0) {
    throw new Error(`Invalid bootstrap credentials: ${errors.join('; ')}`)
  }

  return {
    email: env.BOOTSTRAP_ADMIN_EMAIL!.trim(),
    password: env.BOOTSTRAP_ADMIN_PASSWORD!,
  }
}
