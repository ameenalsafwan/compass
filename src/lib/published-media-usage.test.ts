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

test('checks every page and both locales when locating published media usage', async () => {
  const calls: Array<{ locale: string; page: number; fallbackLocale: boolean }> = []
  const fakePayload = {
    find: async (args: {
      locale: string
      page: number
      fallbackLocale: boolean
    }) => {
      calls.push({
        locale: args.locale,
        page: args.page,
        fallbackLocale: args.fallbackLocale,
      })

      if (args.locale === 'ar' && args.page === 1) {
        return {
          docs: [{ content: { root: { children: [] } } }],
          hasNextPage: true,
        }
      }

      if (args.locale === 'ar') {
        return { docs: [], hasNextPage: false }
      }

      return {
        docs: [
          {
            content: {
              root: {
                children: [
                  { type: 'upload', relationTo: 'media', value: { id: 'asset-en' } },
                ],
              },
            },
          },
        ],
        hasNextPage: false,
      }
    },
  }

  const { hasPublishedArticleUsingMedia } = await import('./published-media-usage')
  assert.equal(
    await hasPublishedArticleUsingMedia(fakePayload as never, 'asset-en'),
    true,
  )
  assert.deepEqual(calls, [
    { locale: 'ar', page: 1, fallbackLocale: false },
    { locale: 'ar', page: 2, fallbackLocale: false },
    { locale: 'en', page: 1, fallbackLocale: false },
  ])
})

test('returns false when no published article in either locale uses the asset', async () => {
  const calls: string[] = []
  const fakePayload = {
    find: async (args: { locale: string }) => {
      calls.push(args.locale)
      return { docs: [], hasNextPage: false }
    },
  }

  const { hasPublishedArticleUsingMedia } = await import('./published-media-usage')
  assert.equal(
    await hasPublishedArticleUsingMedia(fakePayload as never, 'unused-asset'),
    false,
  )
  assert.deepEqual(calls, ['ar', 'en'])
})
