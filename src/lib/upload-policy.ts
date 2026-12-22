import type { Config } from 'payload'

// Pin Payload 3.97.0 multipart defaults so upload limits remain reviewable and testable.
export const uploadPolicy = {
  abortOnLimit: true,
  limits: {
    fields: 20,
    fieldSize: 1024 * 1024,
    files: 3,
    fileSize: 20 * 1024 * 1024,
  },
  requestSizeLimit: 50 * 1024 * 1024,
  responseOnLimit: 'File size limit has been reached',
  uploadTimeout: 60_000,
  useTempFiles: false,
} satisfies NonNullable<Config['upload']>

export const assertUploadFileSize = (fileSize: unknown, actualByteLength?: unknown): void => {
  if (typeof fileSize !== 'number' || !Number.isSafeInteger(fileSize) || fileSize < 0) {
    throw new Error('Uploaded media file size must be a non-negative safe integer.')
  }

  if (
    actualByteLength !== undefined &&
    (typeof actualByteLength !== 'number' || !Number.isSafeInteger(actualByteLength) || actualByteLength < 0)
  ) {
    throw new Error('Uploaded media buffer length must be a non-negative safe integer.')
  }

  if (
    fileSize > uploadPolicy.limits.fileSize ||
    (typeof actualByteLength === 'number' && actualByteLength > uploadPolicy.limits.fileSize)
  ) {
    throw new Error('Uploaded media file exceeds the 20 MiB limit.')
  }

  if (typeof actualByteLength === 'number' && actualByteLength !== fileSize) {
    throw new Error('Uploaded media file size does not match its buffer length.')
  }
}
