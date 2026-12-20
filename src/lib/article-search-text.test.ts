import assert from 'node:assert/strict'
import test from 'node:test'
import { buildArticleSearchText } from './article-search-text'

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

test('normalizes whitespace and lowercases searchable text', () => {
  const result = buildArticleSearchText({
    title: '  COMPASS   Search ',
    summary: ' A   Better   Library ',
    content: 'TEXT',
  })

  assert.equal(result, 'compass search a better library text')
})

test('ignores missing and unsupported content values', () => {
  const result = buildArticleSearchText({
    title: 'Only title',
    summary: null,
    content: null,
  })

  assert.equal(result, 'only title')
})
