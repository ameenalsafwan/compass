import assert from 'node:assert/strict'
import test from 'node:test'
import { extractInlineMediaIds } from './inline-media'

test('extracts unique media IDs from nested Lexical upload nodes', () => {
  const ids = extractInlineMediaIds({
    root: {
      children: [
        { type: 'upload', relationTo: 'media', value: { id: 'media-1' } },
        {
          type: 'paragraph',
          children: [
            { type: 'upload', relationTo: 'media', value: { id: 42 } },
            { type: 'upload', relationTo: 'media', value: { id: 'media-1' } },
          ],
        },
      ],
    },
  })

  assert.deepEqual(ids, ['media-1', 42])
})

test('ignores uploads from other collections and malformed upload nodes', () => {
  const ids = extractInlineMediaIds({
    root: {
      children: [
        { type: 'upload', relationTo: 'users', value: { id: 'user-1' } },
        { type: 'upload', relationTo: 'media', value: {} },
        { type: 'paragraph', children: [{ text: 'No media' }] },
      ],
    },
  })

  assert.deepEqual(ids, [])
})

test('supports primitive relationship values', () => {
  assert.deepEqual(
    extractInlineMediaIds({
      type: 'upload',
      relationTo: 'media',
      value: 'media-2',
    }),
    ['media-2'],
  )
})
