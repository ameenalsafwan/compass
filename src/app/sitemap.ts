import type { MetadataRoute } from 'next'
import { getPayload } from 'payload'
import config from '@payload-config'

type PublishedArticle = {
  slug: string
  updatedAt?: string | null
  publishedAt?: string | null
}

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const baseURL = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'articles',
    where: {
      _status: {
        equals: 'published',
      },
    },
    limit: 1000,
    depth: 0,
    locale: 'ar',
  })

  const articles = result.docs as unknown as PublishedArticle[]

  return [
    {
      url: `${baseURL}/`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1,
    },
    ...articles.map((article) => ({
      url: `${baseURL}/articles/${encodeURIComponent(article.slug)}`,
      lastModified: article.updatedAt
        ? new Date(article.updatedAt)
        : article.publishedAt
          ? new Date(article.publishedAt)
          : new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
  ]
}
