import assert from 'node:assert/strict'
import test from 'node:test'
import { buildArticleSearchQueryVariants, buildArticleSearchText, normalizeArticleSearchText } from './article-search-text'

test('combines title, summary, and nested Lexical text', () => {
  const result = buildArticleSearchText({
    title: 'عنوان المقال',
    summary: 'ملخص المقال',
    content: {
      root: {
        children: [
          { type: 'paragraph', children: [{ text: 'النص الأول' }] },
          { type: 'paragraph', children: [{ text: 'النص الثاني' }] },
        ],
      },
    },
  })

  assert.equal(result, 'عنوان المقال ملخص المقال النص الأول النص الثاني')
})

test('normalizes whitespace, compatibility characters, and English case', () => {
  const result = buildArticleSearchText({
    title: '  ＣＯＭＰＡＳＳ   Search ',
    summary: ' A   Better   Library ',
    content: 'TEXT',
  })

  assert.equal(result, 'compass search a better library text')
})

test('normalizes Arabic diacritics, tatweel, alef variants, and Persian keyboard forms', () => {
  assert.equal(
    normalizeArticleSearchText('إِسْتِخْدَامُ الـبُوصْلَة آفاق ى ی ک'),
    'استخدام البوصلة افاق ي ي ك',
  )
})

test('searches both legacy and normalized forms during the index migration window', () => {
  assert.deepEqual(buildArticleSearchQueryVariants('إِسْتِخْدَامُ البُوصْلَة'), [
    'إِسْتِخْدَامُ البُوصْلَة',
    'استخدام البوصلة',
  ])
  assert.deepEqual(buildArticleSearchQueryVariants('COMPASS'), ['COMPASS', 'compass'])
})

test('removes Quranic annotation marks from the normalized search representation', () => {
  assert.equal(normalizeArticleSearchText('عَلَم\\u06E1'), 'علم')
})

test('keeps Arabic source text unchanged outside the derived search representation', () => {
  const source = 'إِسْتِخْدَامُ البُوصْلَة'
  const result = buildArticleSearchText({ title: source })

  assert.equal(source, 'إِسْتِخْدَامُ البُوصْلَة')
  assert.equal(result, 'استخدام البوصلة')
})

test('ignores missing and unsupported content values', () => {
  const result = buildArticleSearchText({
    title: 'Only title',
    summary: null,
    content: null,
  })

  assert.equal(result, 'only title')
})
