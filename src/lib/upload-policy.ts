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
