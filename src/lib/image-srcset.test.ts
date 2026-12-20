import assert from 'node:assert/strict'
import test from 'node:test'
import { createImageSrcSet } from './image-srcset'

test('builds a width-sorted srcset from generated sizes and the original image', () => {
  assert.equal(
    createImageSrcSet({
      url: '/media/original.jpg',
      width: 1600,
      sizes: {
        wide: { url: '/media/wide.jpg', width: 1280 },
        card: { url: '/media/card.jpg', width: 640 },
      },
    }),
    '/media/card.jpg 640w, /media/wide.jpg 1280w, /media/original.jpg 1600w',
  )
})

test('ignores missing, invalid, and duplicate-width variants', () => {
  assert.equal(
    createImageSrcSet({
      url: '/media/original.jpg',
      width: 1280,
      sizes: {
        card: { url: '/media/card.jpg', width: 640 },
        wide: { url: '/media/duplicate.jpg', width: 1280 },
      },
    }),
    '/media/card.jpg 640w, /media/duplicate.jpg 1280w',
  )
  assert.equal(createImageSrcSet({ url: '/media/unknown.jpg' }), undefined)
  assert.equal(createImageSrcSet({ sizes: { card: { url: '/media/card.jpg', width: -1 } } }), undefined)
})
