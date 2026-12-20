/**
 * Returns a language-switch target only when the other locale is actually
 * published and has a complete public identity.
 *
 * Payload's localized findByID result is intentionally accepted as unknown:
 * its generated JSON type is not structurally compatible with our local
 * article shape, so validate the public fields at this boundary.
 */
export const getPublishedTranslationSlug = (article: unknown): string | null => {
  if (typeof article !== 'object' || article === null || Array.isArray(article)) {
    return null
  }

  const localized = article as Record<string, unknown>
  if (localized._status !== 'published') return null
  if (typeof localized.title !== 'string' || !localized.title.trim()) return null
  if (typeof localized.slug !== 'string' || !localized.slug.trim()) return null

  return localized.slug
}
