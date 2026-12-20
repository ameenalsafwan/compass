import { createHash } from 'node:crypto'

type ReviewableArticle = Record<string, unknown>

const relationID = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(relationID)
  if (value && typeof value === 'object' && 'id' in value) {
    return (value as { id: unknown }).id
  }
  return value ?? null
}

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, stableValue(entry)]),
    )
  }
  return value ?? null
}

export const getArticleReviewHash = (article: ReviewableArticle): string => {
  const reviewedContent = {
    title: article.title ?? null,
    slug: article.slug ?? null,
    summary: article.summary ?? null,
    content: stableValue(article.content),
    coverImage: relationID(article.coverImage),
    categories: relationID(article.categories),
    authors: relationID(article.authors),
    publishedAt: article.publishedAt ?? null,
    sources: stableValue(article.sources),
    seo: stableValue(article.seo),
  }

  return createHash('sha256').update(JSON.stringify(reviewedContent)).digest('hex')
}
