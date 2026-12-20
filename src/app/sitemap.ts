import type { MetadataRoute } from 'next'
import { getPayload } from 'payload'
import config from '@payload-config'

type PublishedArticle = {
  slug?: string | null
  title?: string | null
  updatedAt?: string | null
  publishedAt?: string | null
}

type PublishedCategory = { slug?: string | null; name?: string | null }

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const baseURL = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL
  const payload = await getPayload({ config })
  const [arabicResult, englishResult, arabicCategories, englishCategories] = await Promise.all([
    payload.find({
      collection: 'articles',
      where: { _status: { equals: 'published' } },
      limit: 1000,
      depth: 0,
      locale: 'ar',
    }),
    payload.find({
      collection: 'articles',
      where: { _status: { equals: 'published' } },
      limit: 1000,
      depth: 0,
      locale: 'en',
      fallbackLocale: false,
    }),
    payload.find({
      collection: 'categories',
      limit: 1000,
      depth: 0,
      locale: 'ar',
      fallbackLocale: false,
    }),
    payload.find({
      collection: 'categories',
      limit: 1000,
      depth: 0,
      locale: 'en',
      fallbackLocale: false,
    }),
  ])

  const arabicArticles = arabicResult.docs as unknown as PublishedArticle[]
  const englishArticles = (englishResult.docs as unknown as PublishedArticle[]).filter(
    (article) => typeof article.slug === 'string' && article.slug.length > 0 && typeof article.title === 'string' && article.title.length > 0,
  )
  const arabicCategoryDocs = (arabicCategories.docs as unknown as PublishedCategory[]).filter(
    (category) => typeof category.slug === 'string' && category.slug.length > 0 && typeof category.name === 'string' && category.name.length > 0,
  )\n  const categories = (englishCategories.docs as unknown as PublishedCategory[]).filter(
    (category) => typeof category.slug === 'string' && category.slug.length > 0 && typeof category.name === 'string' && category.name.length > 0,
  )

  return [
    {
      url: `${baseURL}/`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${baseURL}/en`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    ...arabicArticles.filter((article) => article.slug).map((article) => ({
      url: `${baseURL}/articles/${encodeURIComponent(article.slug as string)}`,
      lastModified: article.updatedAt
        ? new Date(article.updatedAt)
        : article.publishedAt
          ? new Date(article.publishedAt)
          : new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    ...englishArticles.map((article) => ({
      url: `${baseURL}/en/articles/${encodeURIComponent(article.slug as string)}`,
      lastModified: article.updatedAt
        ? new Date(article.updatedAt)
        : article.publishedAt
          ? new Date(article.publishedAt)
          : new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    ...arabicCategoryDocs.map((category) => ({
      url: `${baseURL}/categories/${encodeURIComponent(category.slug as string)}`,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
    ...categories.map((category) => ({
      url: `${baseURL}/en/categories/${encodeURIComponent(category.slug as string)}`,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
  ]
}
