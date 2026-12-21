import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  decryptBackup,
  decryptBackupFile,
  encryptBackup,
  encryptBackupFile,
} from './backup-envelope.js'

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


test('streams encrypted backup files without exposing plaintext', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'compass-backup-envelope-test-'))
  const source = path.join(directory, 'source.bundle')
  const encrypted = path.join(directory, 'source.backup.enc')
  const restored = path.join(directory, 'restored.bundle')
  const plaintext = Buffer.from('database-row-and-media-content')

  try {
    await writeFile(source, plaintext)
    await encryptBackupFile(source, encrypted, key)

    const encryptedBytes = await readFile(encrypted)
    assert.equal(encryptedBytes.includes(plaintext), false)

    await decryptBackupFile(encrypted, restored, key)
    assert.deepEqual(await readFile(restored), plaintext)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('streaming encryption refuses to overwrite an existing backup', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'compass-backup-envelope-test-'))
  const source = path.join(directory, 'source.bundle')
  const existing = path.join(directory, 'existing.backup.enc')
  const marker = Buffer.from('keep-existing-backup')

  try {
    await writeFile(source, Buffer.from('new backup'))
    await writeFile(existing, marker)

    await assert.rejects(encryptBackupFile(source, existing, key))
    assert.deepEqual(await readFile(existing), marker)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('streaming decryption removes partial plaintext after authentication failure', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'compass-backup-envelope-test-'))
  const source = path.join(directory, 'source.bundle')
  const encrypted = path.join(directory, 'source.backup.enc')
  const restored = path.join(directory, 'restored.bundle')

  try {
    await writeFile(source, Buffer.from('authenticated backup'))
    await encryptBackupFile(source, encrypted, key)

    const encryptedBytes = await readFile(encrypted)
    encryptedBytes[encryptedBytes.length - 1] ^= 1
    await writeFile(encrypted, encryptedBytes)

    await assert.rejects(decryptBackupFile(encrypted, restored, key))
    await assert.rejects(readFile(restored), { code: 'ENOENT' })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
