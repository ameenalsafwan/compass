type LocalizedArticle = {
  _status?: unknown
  title?: unknown
  slug?: unknown
}

/**
 * Returns a language-switch target only when the other locale is actually
 * published and has a complete public identity.
 */
export const getPublishedTranslationSlug = (
  article: LocalizedArticle | null | undefined,
): string | null => {
  if (!article || article._status !== 'published') return null
  if (typeof article.title !== 'string' || !article.title.trim()) return null
  if (typeof article.slug !== 'string' || !article.slug.trim()) return null
  return article.slug
}
