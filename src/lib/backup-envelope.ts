import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const MAGIC = Buffer.from('CMPBK001', 'ascii')
const VERSION = 1
const IV_BYTES = 12
const TAG_BYTES = 16
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES + TAG_BYTES

function parseKey(keyHex: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(keyHex)) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters.')
  }

  return Buffer.from(keyHex, 'hex')
}

/**
 * Encrypts a backup bundle with AES-256-GCM.
 *
 * The key must be a separately managed random 32-byte key. It must never be derived from
 * PAYLOAD_SECRET or stored inside the backup bundle.
 */
export function encryptBackup(plaintext: Buffer, keyHex: string): Buffer {
  const key = parseKey(keyHex)
  const iv = randomBytes(IV_BYTES)
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION]), iv])
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
  cipher.setAAD(header)

  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()

  return Buffer.concat([header, tag, ciphertext])
}

/**
 * Decrypts and authenticates a backup bundle. No plaintext is returned unless the GCM tag
 * validates, so a wrong key or modified ciphertext fails closed.
 */
export function decryptBackup(envelope: Buffer, keyHex: string): Buffer {
  const key = parseKey(keyHex)

  if (envelope.length < HEADER_BYTES) {
    throw new Error('Backup envelope is truncated.')
  }

  const magic = envelope.subarray(0, MAGIC.length)
  if (!magic.equals(MAGIC)) {
    throw new Error('Backup envelope has an unknown format.')
  }

  const version = envelope[MAGIC.length]
  if (version !== VERSION) {
    throw new Error(`Unsupported backup envelope version: ${version}.`)
  }

  const ivStart = MAGIC.length + 1
  const ivEnd = ivStart + IV_BYTES
  const tagEnd = ivEnd + TAG_BYTES
  const header = envelope.subarray(0, ivEnd)
  const iv = envelope.subarray(ivStart, ivEnd)
  const tag = envelope.subarray(ivEnd, tagEnd)
  const ciphertext = envelope.subarray(tagEnd)

  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
  decipher.setAAD(header)
  decipher.setAuthTag(tag)

  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}
