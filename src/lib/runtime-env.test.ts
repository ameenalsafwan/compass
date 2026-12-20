import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertProductionEnvironment,
  getProductionEnvironmentErrors,
} from './runtime-env'

const validEnvironment = {
  DATABASE_URL: 'postgresql://compass:secret@db.example.test:5432/compass',
  PAYLOAD_SECRET: 'a-secure-production-secret-with-more-than-32-chars',
  NEXT_PUBLIC_SERVER_URL: 'https://compass.example.test',
}

test('does not require production secrets in development', () => {
  assert.deepEqual(getProductionEnvironmentErrors({}, false), [])
  assert.doesNotThrow(() => assertProductionEnvironment({}, false))
})

test('accepts a complete production environment', () => {
  assert.deepEqual(getProductionEnvironmentErrors(validEnvironment, true), [])
  assert.doesNotThrow(() => assertProductionEnvironment(validEnvironment, true))
})

test('reports missing required production configuration without exposing values', () => {
  const errors = getProductionEnvironmentErrors({}, true)
  assert.deepEqual(errors, [
    'DATABASE_URL is required',
    'PAYLOAD_SECRET is required',
    'NEXT_PUBLIC_SERVER_URL is required',
  ])
})

test('rejects malformed database URLs and weak or placeholder Payload secrets', () => {
  const errors = getProductionEnvironmentErrors({
    ...validEnvironment,
    DATABASE_URL: 'mysql://user:password@db.example.test/app',
    PAYLOAD_SECRET: 'replace-with-a-long-but-placeholder-secret-value',
  }, true)

  assert.deepEqual(errors, [
    'DATABASE_URL must be a valid PostgreSQL connection URL',
    'PAYLOAD_SECRET must be a non-placeholder value of at least 32 characters',
  ])
})

test('rejects relative or unsupported public application URLs', () => {
  const errors = getProductionEnvironmentErrors({
    ...validEnvironment,
    NEXT_PUBLIC_SERVER_URL: 'javascript:alert(1)',
  }, true)

  assert.deepEqual(errors, [
    'NEXT_PUBLIC_SERVER_URL must be an absolute HTTP or HTTPS URL',
  ])
})
