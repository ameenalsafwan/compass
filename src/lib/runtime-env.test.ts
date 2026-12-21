import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertBootstrapCredentials,
  assertProductionEnvironment,
  getBootstrapCredentialErrors,
  getProductionEnvironmentErrors,
} from './runtime-env'

const validEnvironment = {
  DATABASE_URL: 'postgresql://compass:db-password-distinct-0123456789@db.example.test:5432/compass',
  PAYLOAD_SECRET: 'a-secure-production-secret-with-more-than-32-chars',
  NEXT_PUBLIC_SERVER_URL: 'https://compass.example.test',
  CRON_SECRET: 'a-separate-cron-secret-with-more-than-32-chars',
}

test('does not require production secrets in development', () => {
  assert.deepEqual(getProductionEnvironmentErrors({}, false), [])
  assert.doesNotThrow(() => assertProductionEnvironment({}, false))
})

test('accepts a complete production environment without optional S3 storage', () => {
  assert.deepEqual(getProductionEnvironmentErrors(validEnvironment, true), [])
  assert.doesNotThrow(() => assertProductionEnvironment(validEnvironment, true))
})

test('reports missing required production configuration without exposing values', () => {
  assert.deepEqual(getProductionEnvironmentErrors({}, true), [
    'DATABASE_URL is required',
    'PAYLOAD_SECRET is required',
    'NEXT_PUBLIC_SERVER_URL is required',
    'CRON_SECRET is required',
  ])
})

test('rejects malformed database URLs and weak or placeholder application secrets', () => {
  const errors = getProductionEnvironmentErrors({
    ...validEnvironment,
    DATABASE_URL: 'mysql://user:password@db.example.test/app',
    PAYLOAD_SECRET: 'replace-with-a-long-but-placeholder-secret-value',
    CRON_SECRET: 'short',
  }, true)

  assert.deepEqual(errors, [
    'DATABASE_URL must be a valid PostgreSQL connection URL',
    'PAYLOAD_SECRET must be a non-placeholder value of at least 32 characters',
    'CRON_SECRET must be a non-placeholder value of at least 32 characters',
  ])
})

test('requires the public application URL to be a clean HTTPS origin', () => {
  for (const url of [
    'http://compass.example.test',
    'https://user:password@compass.example.test',
    'https://compass.example.test/admin',
    'https://compass.example.test?debug=1',
    'javascript:alert(1)',
  ]) {
    assert.deepEqual(
      getProductionEnvironmentErrors({ ...validEnvironment, NEXT_PUBLIC_SERVER_URL: url }, true),
      ['NEXT_PUBLIC_SERVER_URL must be an HTTPS origin without credentials, path, query, or fragment'],
    )
  }
})

test('accepts complete optional S3 configuration', () => {
  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    S3_BUCKET: 'compass-media',
    S3_REGION: 'eu-west-1',
    S3_ACCESS_KEY_ID: 'compass-test-access-id-123456789',
    S3_SECRET_ACCESS_KEY: 's3-secret-credential-distinct-0123456789',
    S3_ENDPOINT: 'https://s3.example.test',
  }, true), [])
})

test('rejects partial S3 configuration and endpoints without credentials', () => {
  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    S3_BUCKET: 'compass-media',
    S3_REGION: 'eu-west-1',
  }, true), [
    'S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY must be configured together',
  ])

  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    S3_ENDPOINT: 'http://s3.example.test',
  }, true), [
    'S3_ENDPOINT must be an HTTPS URL without embedded credentials',
    'S3_ENDPOINT cannot be configured without complete S3 credentials',
  ])
})

test('does not include supplied secret values in validation errors', () => {
  const secret = 'DO_NOT_LEAK_THIS_PRODUCTION_SECRET'
  const result = getProductionEnvironmentErrors({
    ...validEnvironment,
    PAYLOAD_SECRET: secret,
    CRON_SECRET: 'short',
  }, true).join(' ')

  assert.equal(result.includes(secret), false)
})


test('accepts a unique long bootstrap password and a non-placeholder email', () => {
  const env = {
    BOOTSTRAP_ADMIN_EMAIL: 'editor@compass.com',
    BOOTSTRAP_ADMIN_PASSWORD: 'a-unique-bootstrap-password-with-strong-randomness-0123456789',
    PAYLOAD_SECRET: 'a-different-payload-secret-with-more-than-32-characters',
    CRON_SECRET: 'a-different-cron-secret-with-more-than-32-characters',
  }

  assert.deepEqual(getBootstrapCredentialErrors(env), [])
  assert.deepEqual(assertBootstrapCredentials(env), {
    email: env.BOOTSTRAP_ADMIN_EMAIL,
    password: env.BOOTSTRAP_ADMIN_PASSWORD,
  })
})

test('rejects example bootstrap emails, placeholder passwords, and reused secrets', () => {
  assert.deepEqual(getBootstrapCredentialErrors({
    BOOTSTRAP_ADMIN_EMAIL: 'admin@compass.test',
    BOOTSTRAP_ADMIN_PASSWORD: 'a-unique-bootstrap-password-with-strong-randomness-0123456789',
  }), [
    'BOOTSTRAP_ADMIN_EMAIL must not use a reserved example domain',
  ])

  assert.deepEqual(getBootstrapCredentialErrors({
    BOOTSTRAP_ADMIN_EMAIL: 'admin@example.com',
    BOOTSTRAP_ADMIN_PASSWORD: 'replace-with-a-unique-strong-password',
  }), [
    'BOOTSTRAP_ADMIN_EMAIL must not use a reserved example domain',
    'BOOTSTRAP_ADMIN_PASSWORD must be a non-placeholder value of at least 32 characters',
  ])

  const reusedPassword = 'a-shared-secret-that-must-never-be-reused-0123456789'
  assert.deepEqual(getBootstrapCredentialErrors({
    BOOTSTRAP_ADMIN_EMAIL: 'admin@compass.com',
    BOOTSTRAP_ADMIN_PASSWORD: reusedPassword,
    PAYLOAD_SECRET: reusedPassword,
  }), [
    'BOOTSTRAP_ADMIN_PASSWORD must not reuse another application or infrastructure secret',
  ])
})

test('bootstrap validation errors never disclose supplied credentials', () => {
  const email = 'admin@example.com'
  const password = 'replace-with-a-secret-that-must-not-appear'
  const result = getBootstrapCredentialErrors({
    BOOTSTRAP_ADMIN_EMAIL: email,
    BOOTSTRAP_ADMIN_PASSWORD: password,
  }).join(' ')

  assert.equal(result.includes(email), false)
  assert.equal(result.includes(password), false)
  assert.throws(
    () => assertBootstrapCredentials({
      BOOTSTRAP_ADMIN_EMAIL: email,
      BOOTSTRAP_ADMIN_PASSWORD: password,
    }),
    (error: unknown) => error instanceof Error && !error.message.includes(password),
  )
})


test('rejects reuse of the database URL password for the bootstrap administrator', () => {
  const sharedPassword = 'a-shared-bootstrap-database-secret-0123456789'
  assert.deepEqual(getBootstrapCredentialErrors({
    BOOTSTRAP_ADMIN_EMAIL: 'admin@compass.com',
    BOOTSTRAP_ADMIN_PASSWORD: sharedPassword,
    DATABASE_URL: `postgresql://compass:${sharedPassword}@db.example.test:5432/compass`,
  }), [
    'BOOTSTRAP_ADMIN_PASSWORD must not reuse another application or infrastructure secret',
  ])
})


test('detects bootstrap password reuse when the database URL encodes special characters', () => {
  const sharedPassword = 'a-shared-bootstrap-database-secret@0123456789'
  assert.deepEqual(getBootstrapCredentialErrors({
    BOOTSTRAP_ADMIN_EMAIL: 'admin@compass.com',
    BOOTSTRAP_ADMIN_PASSWORD: sharedPassword,
    DATABASE_URL: `postgresql://compass:${encodeURIComponent(sharedPassword)}@db.example.test:5432/compass`,
  }), [
    'BOOTSTRAP_ADMIN_PASSWORD must not reuse another application or infrastructure secret',
  ])
})


test('rejects local and placeholder database credentials in production', () => {
  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    DATABASE_URL: 'postgresql://compass:compass_dev_only@db.example.test:5432/compass',
  }, true), [
    'DATABASE_URL password must not be a local-development or placeholder value',
  ])

  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    POSTGRES_PASSWORD: 'compass_dev_only',
  }, true), [
    'POSTGRES_PASSWORD must not be a local-development or placeholder value',
  ])
})

test('rejects reused production credentials', () => {
  const shared = 'a-shared-production-secret-with-sufficient-length-012345'
  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    PAYLOAD_SECRET: shared,
    CRON_SECRET: shared,
  }, true), [
    'PAYLOAD_SECRET and CRON_SECRET must be different values',
  ])

  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    DATABASE_URL: `postgresql://compass:${encodeURIComponent(validEnvironment.PAYLOAD_SECRET)}@db.example.test:5432/compass`,
  }, true), [
    'Database credentials must not reuse PAYLOAD_SECRET or CRON_SECRET',
  ])

  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    S3_BUCKET: 'compass-media',
    S3_REGION: 'eu-west-1',
    S3_ACCESS_KEY_ID: 'compass-test-access-id-123456789',
    S3_SECRET_ACCESS_KEY: validEnvironment.CRON_SECRET,
  }, true), [
    'S3_SECRET_ACCESS_KEY must not reuse another production secret',
  ])
})

test('rejects placeholder S3 configuration values', () => {
  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    S3_BUCKET: 'compass-media',
    S3_REGION: 'eu-west-1',
    S3_ACCESS_KEY_ID: 'replace-with-access-key',
    S3_SECRET_ACCESS_KEY: 's3-secret-credential-distinct-0123456789',
  }, true), [
    'S3 configuration must not contain placeholder values',
  ])
})

test('rejects one-time bootstrap credentials left in production runtime', () => {
  assert.deepEqual(getProductionEnvironmentErrors({
    ...validEnvironment,
    BOOTSTRAP_ADMIN_EMAIL: 'admin@compass.com',
    BOOTSTRAP_ADMIN_PASSWORD: 'a-temporary-bootstrap-secret-with-sufficient-length',
  }, true), [
    'BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must not remain in the production application environment',
  ])
})


test('production secret validation errors never disclose database or storage secrets', () => {
  const sharedSecret = 'database-secret-that-must-not-appear-0123456789'
  const errors = getProductionEnvironmentErrors({
    ...validEnvironment,
    DATABASE_URL: 'postgresql://compass:' + sharedSecret + '@db.example.test:5432/compass',
    PAYLOAD_SECRET: sharedSecret,
    S3_BUCKET: 'compass-media',
    S3_REGION: 'eu-west-1',
    S3_ACCESS_KEY_ID: 'compass-test-access-id-123456789',
    S3_SECRET_ACCESS_KEY: sharedSecret,
  }, true).join(' ')

  assert.equal(errors.includes(sharedSecret), false)
})
