import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, type WriteStream } from 'node:fs'
import { open, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

const MAGIC = Buffer.from('CMPBK001', 'ascii')
const VERSION = 1
const IV_BYTES = 12
const TAG_BYTES = 16
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES + TAG_BYTES

async function createExclusiveWriteStream(outputPath: string): Promise<WriteStream> {
  const output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 })
  await new Promise<void>((resolve, reject) => {
    output.once('open', () => resolve())
    output.once('error', reject)
  })
  return output
}

function parseKey(keyHex: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(keyHex)) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters.')
  }

  return Buffer.from(keyHex, 'hex')
}

function parseHeader(envelope: Buffer): { aad: Buffer; iv: Buffer; tag: Buffer } {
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

  return {
    aad: envelope.subarray(0, ivEnd),
    iv: envelope.subarray(ivStart, ivEnd),
    tag: envelope.subarray(ivEnd, tagEnd),
  }
}

/**
 * Encrypts a small in-memory backup bundle with AES-256-GCM.
 * Prefer encryptBackupFile for production-sized backups.
 */
export function encryptBackup(plaintext: Buffer, keyHex: string): Buffer {
  const key = parseKey(keyHex)
  const iv = randomBytes(IV_BYTES)
  const aad = Buffer.concat([MAGIC, Buffer.from([VERSION]), iv])
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
  cipher.setAAD(aad)

  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return Buffer.concat([aad, cipher.getAuthTag(), ciphertext])
}

/**
 * Decrypts and authenticates a small in-memory backup bundle.
 * No plaintext is returned unless the GCM tag validates.
 */
export function decryptBackup(envelope: Buffer, keyHex: string): Buffer {
  const key = parseKey(keyHex)
  const { aad, iv, tag } = parseHeader(envelope)
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)

  return Buffer.concat([decipher.update(envelope.subarray(HEADER_BYTES)), decipher.final()])
}

/**
 * Streams a backup bundle through AES-256-GCM without loading the database/media archive into
 * memory. The temporary ciphertext is removed on both success and failure.
 */
export async function encryptBackupFile(
  inputPath: string,
  outputPath: string,
  keyHex: string,
): Promise<void> {
  const key = parseKey(keyHex)
  const iv = randomBytes(IV_BYTES)
  const aad = Buffer.concat([MAGIC, Buffer.from([VERSION]), iv])
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
  cipher.setAAD(aad)

  const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'compass-backup-encrypt-'))
  const ciphertextPath = path.join(temporaryDirectory, 'ciphertext')
  let outputCreated = false

  try {
    await pipeline(
      createReadStream(inputPath),
      cipher,
      createWriteStream(ciphertextPath, { flags: 'wx', mode: 0o600 }),
    )

    const output = await createExclusiveWriteStream(outputPath)
    outputCreated = true
    output.write(Buffer.concat([aad, cipher.getAuthTag()]))
    await pipeline(createReadStream(ciphertextPath), output)
  } catch (error) {
    if (outputCreated) await rm(outputPath, { force: true })
    throw error
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

/**
 * Authenticates and decrypts a backup file to a new path. GCM authentication completes before
 * pipeline resolves; a failed tag removes the partial plaintext file.
 */
export async function decryptBackupFile(
  inputPath: string,
  outputPath: string,
  keyHex: string,
): Promise<void> {
  const key = parseKey(keyHex)
  const file = await open(inputPath, 'r')
  let outputCreated = false

  try {
    const header = Buffer.alloc(HEADER_BYTES)
    const { bytesRead } = await file.read(header, 0, HEADER_BYTES, 0)
    if (bytesRead !== HEADER_BYTES) {
      throw new Error('Backup envelope is truncated.')
    }

    const { aad, iv, tag } = parseHeader(header)
    const stats = await file.stat()
    if (stats.size <= HEADER_BYTES) {
      throw new Error('Backup envelope does not contain ciphertext.')
    }

    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
    decipher.setAAD(aad)
    decipher.setAuthTag(tag)

    const output = await createExclusiveWriteStream(outputPath)
    outputCreated = true
    await pipeline(createReadStream(inputPath, { start: HEADER_BYTES }), decipher, output)
  } catch (error) {
    if (outputCreated) await rm(outputPath, { force: true })
    throw error
  } finally {
    await file.close()
  }
}
