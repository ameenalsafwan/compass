import assert from 'node:assert/strict'
import test from 'node:test'
import { getPublishedTranslationSlug } from './article-locales'

test('returns the slug for a complete published translation', () => {
  assert.equal(
    getPublishedTranslationSlug({ _status: 'published', title: 'English article', slug: 'english-article' }),
    'english-article',
  )
})

test('does not link to draft or incomplete translations', () => {
  assert.equal(
    getPublishedTranslationSlug({ _status: 'draft', title: 'English article', slug: 'english-article' }),
    null,
  )
  assert.equal(
    getPublishedTranslationSlug({ _status: 'published', title: 'English article', slug: '' }),
    null,
  )
  assert.equal(
    getPublishedTranslationSlug({ _status: 'published', title: '  ', slug: 'english-article' }),
    null,
  )
  assert.equal(getPublishedTranslationSlug(null), null)
})

test('rejects values that are not article objects', () => {
  assert.equal(getPublishedTranslationSlug(undefined), null)
  assert.equal(getPublishedTranslationSlug('published'), null)
  assert.equal(getPublishedTranslationSlug(42), null)
  assert.equal(getPublishedTranslationSlug([]), null)
})
