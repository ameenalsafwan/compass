import assert from 'node:assert/strict'
import test from 'node:test'
import { getSecurityHeaders } from './security-headers'

test('returns baseline browser security headers in every environment', () => {
  const headers = getSecurityHeaders(false)
  assert.deepEqual(headers, [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ])
})

test('enables HSTS only for production responses', () => {
  const developmentHeaders = getSecurityHeaders(false)
  const productionHeaders = getSecurityHeaders(true)
  assert.equal(developmentHeaders.some(({ key }) => key === 'Strict-Transport-Security'), false)
  assert.deepEqual(productionHeaders.at(-1), {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000',
  })
})
