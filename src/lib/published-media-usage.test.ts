import assert from 'node:assert/strict'
import test from 'node:test'
import { articleUsesMedia } from './published-media-usage'

test('detects a media item used as a cover image', () => {
  assert.equal(articleUsesMedia({ coverImage: { id: 'asset-1' } }, 'asset-1'), true)
  assert.equal(articleUsesMedia({ coverImage: 'asset-1' }, 'asset-1'), true)
})

test('detects a media item used inside Lexical content', () => {
  assert.equal(
    articleUsesMedia(
      {
        content: {
          root: {
            children: [
              { type: 'upload', relationTo: 'media', value: { id: 'asset-2' } },
            ],
          },
        },
      },
      'asset-2',
    ),
    true,
  )
})

test('does not match unrelated or malformed media references', () => {
  assert.equal(articleUsesMedia({ coverImage: 'asset-1' }, 'asset-2'), false)
  assert.equal(
    articleUsesMedia(
      {
        content: {
          root: {
            children: [
              { type: 'upload', relationTo: 'users', value: { id: 'asset-2' } },
            ],
          },
        },
      },
      'asset-2',
    ),
    false,
  )
})
