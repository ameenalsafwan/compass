import type { Payload } from 'payload'
import { extractInlineMediaIds } from './inline-media'

const relationshipID = (value: unknown): string | number | undefined => {
  if (typeof value === 'string' || typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    if (typeof id === 'string' || typeof id === 'number') return id
  }
  return undefined
}

export const articleUsesMedia = (
  article: unknown,
  mediaID: string | number,
): boolean => {
  if (!article || typeof article !== 'object') return false

  const document = article as Record<string, unknown>
  if (relationshipID(document.coverImage) === mediaID) return true
  return extractInlineMediaIds(document.content).includes(mediaID)
}

export const hasPublishedArticleUsingMedia = async (
  payload: Payload,
  mediaID: string | number,
): Promise<boolean> => {
  for (const locale of ['ar', 'en'] as const) {
    let page = 1

    while (true) {
      const result = await payload.find({
        collection: 'articles',
        where: { _status: { equals: 'published' } },
        locale,
        fallbackLocale: false,
        depth: 0,
        limit: 100,
        page,
        overrideAccess: true,
      })

      if (result.docs.some((article) => articleUsesMedia(article, mediaID))) {
        return true
      }

      if (!result.hasNextPage) break
      page += 1
    }
  }

  return false
}
