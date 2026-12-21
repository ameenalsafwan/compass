import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'

import { decryptBackup, encryptBackup } from './backup-envelope.js'

const key = randomBytes(32).toString('hex')

test('encrypts and decrypts an opaque backup bundle', () => {
  const plaintext = Buffer.from('COMPASS backup payload\u0000with binary bytes')
  const encrypted = encryptBackup(plaintext, key)

  assert.notDeepEqual(encrypted, plaintext)
  assert.deepEqual(decryptBackup(encrypted, key), plaintext)
})

test('uses a fresh nonce for each encryption', () => {
  const plaintext = Buffer.from('same input')
  const first = encryptBackup(plaintext, key)
  const second = encryptBackup(plaintext, key)

  assert.notDeepEqual(first, second)
  assert.deepEqual(decryptBackup(first, key), plaintext)
  assert.deepEqual(decryptBackup(second, key), plaintext)
})

test('rejects malformed encryption keys', () => {
  assert.throws(() => encryptBackup(Buffer.from('data'), 'short'), /64 hexadecimal/)
  assert.throws(() => decryptBackup(Buffer.from('CMPBK001'), 'z'.repeat(64)), /64 hexadecimal/)
})

test('rejects an incorrect key without returning plaintext', () => {
  const encrypted = encryptBackup(Buffer.from('sensitive backup data'), key)
  const wrongKey = randomBytes(32).toString('hex')

  assert.throws(() => decryptBackup(encrypted, wrongKey))
})

test('rejects modified ciphertext and authentication metadata', () => {
  const encrypted = encryptBackup(Buffer.from('sensitive backup data'), key)
  const modifiedCiphertext = Buffer.from(encrypted)
  modifiedCiphertext[modifiedCiphertext.length - 1] ^= 1

  const modifiedTag = Buffer.from(encrypted)
  modifiedTag[modifiedTag.length - 1] ^= 1

  assert.throws(() => decryptBackup(modifiedCiphertext, key))
  assert.throws(() => decryptBackup(modifiedTag, key))
})

test('rejects unknown format and unsupported version', () => {
  const encrypted = encryptBackup(Buffer.from('data'), key)
  const unknownFormat = Buffer.from(encrypted)
  unknownFormat[0] ^= 1

  const unknownVersion = Buffer.from(encrypted)
  unknownVersion[8] = 2

  assert.throws(() => decryptBackup(unknownFormat, key), /unknown format/)
  assert.throws(() => decryptBackup(unknownVersion, key), /Unsupported backup envelope version/)
  assert.throws(() => decryptBackup(Buffer.from('short'), key), /truncated/)
})
