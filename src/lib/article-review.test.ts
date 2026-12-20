import assert from 'node:assert/strict'
import test from 'node:test'
import { getArticleReviewHash } from './article-review'

const article = {
  title: 'A reliable article',
  slug: 'reliable-article',
  summary: 'A concise summary',
  content: { root: { type: 'root', children: [{ type: 'paragraph', text: 'Evidence' }] } },
  coverImage: 12,
  categories: [3, 4],
  authors: [7],
  publishedAt: '2026-12-20T09:00:00.000Z',
  sources: [{ label: 'Reference', url: 'https://example.com' }],
  seo: { title: 'SEO title', description: 'SEO description' },
}

test('review hashes are stable for equivalent relationship representations', () => {
  const populated = {
    ...article,
    coverImage: { id: 12, filename: 'cover.jpg' },
    categories: [{ id: 3, name: 'Science' }, { id: 4, name: 'History' }],
    authors: [{ id: 7, name: 'Author' }],
  }

  assert.equal(getArticleReviewHash(article), getArticleReviewHash(populated))
})

test('review hashes change when editorial content changes', () => {
  assert.notEqual(
    getArticleReviewHash(article),
    getArticleReviewHash({ ...article, title: 'A changed article' }),
  )
  assert.notEqual(
    getArticleReviewHash(article),
    getArticleReviewHash({
      ...article,
      content: { root: { type: 'root', children: [{ type: 'paragraph', text: 'Changed evidence' }] } },
    }),
  )
  assert.notEqual(
    getArticleReviewHash(article),
    getArticleReviewHash({ ...article, coverImage: 13 }),
  )
})
