import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSearchQuery, parsePositivePage } from './url-params'

test('normalizes search text and removes wildcard and control characters', () => {
  assert.equal(normalizeSearchQuery('  COMPASS_%  search   terms  '), 'compass search terms')
  assert.equal(normalizeSearchQuery([' First ', 'Second']), 'first')
  assert.equal(normalizeSearchQuery('a' + String.fromCharCode(10) + 'b'), 'a b')
})

test('rejects invalid search values and caps query length', () => {
  assert.equal(normalizeSearchQuery(42), '')
  assert.equal(normalizeSearchQuery(null), '')
  assert.equal(normalizeSearchQuery('x'.repeat(120)).length, 100)
})

test('accepts only complete positive safe-integer page values', () => {
  assert.equal(parsePositivePage('12'), 12)
  assert.equal(parsePositivePage(['3', '9']), 3)
  for (const value of [undefined, null, '', '0', '-1', '2abc', '1.5', '9'.repeat(30), 4]) {
    assert.equal(parsePositivePage(value), 1)
  }
})
