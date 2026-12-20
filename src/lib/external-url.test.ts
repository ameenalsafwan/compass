import assert from 'node:assert/strict'
import test from 'node:test'
import { toSafeHttpUrl } from './external-url'

test('accepts absolute HTTP and HTTPS source URLs', () => {
  assert.equal(toSafeHttpUrl('https://example.com/reference'), 'https://example.com/reference')
  assert.equal(toSafeHttpUrl('http://example.com/reference'), 'http://example.com/reference')
})

test('rejects non-web, relative, malformed, and credential-bearing URLs', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,unsafe', 'ftp://example.com/file', '/relative/path', 'https://user:password@example.com/private', 'not a URL', '', null, 42]) {
    assert.equal(toSafeHttpUrl(value), null)
  }
})
