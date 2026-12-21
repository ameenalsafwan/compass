import assert from 'node:assert/strict'
import test from 'node:test'
import { hasBlockingProductionVulnerabilities } from './production-audit'

test('allows an audit report with no production vulnerabilities', () => {
  assert.equal(hasBlockingProductionVulnerabilities({}), false)
})

test('allows moderate findings while preserving the existing CI threshold', () => {
  assert.equal(hasBlockingProductionVulnerabilities({ moderate: 1 }), false)
})

test('blocks high severity production findings', () => {
  assert.equal(hasBlockingProductionVulnerabilities({ high: 1 }), true)
})

test('blocks critical severity production findings', () => {
  assert.equal(hasBlockingProductionVulnerabilities({ critical: 1 }), true)
})
