import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { RichText } from '@payloadcms/richtext-lexical/react'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { getPayload } from 'payload'
import config from '@payload-config'
import { getPublishedTranslationSlug } from '@/lib/article-locales'
import { toSafeHttpUrl } from '@/lib/external-url'
import { createImageSrcSet } from '@/lib/image-srcset'

type CategoryReference = string | number | { id: string | number }

type ArticleSource = { label?: string | null; url?: string | null; accessedAt?: string | null }

type RelatedArticle = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
}

type ArticleDocument = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
  content?: SerializedEditorState | null
  publishedAt?: string | null
  updatedAt?: string | null
  categories?: CategoryReference[] | null
  sources?: ArticleSource[] | null
  coverImage?: {
    url?: string | null
    alt?: string | null
    width?: number | null
    height?: number | null
    sizes?: { card?: { url?: string | null; width?: number | null } | null; wide?: { url?: string | null; width?: number | null } | null } | null
  } | string | number | null
  seo?: {
    title?: string | null
    description?: string | null
  }
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ slug: string }>
}

async function findArticle(slug: string): Promise<ArticleDocument | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'articles',
    where: {
      and: [
        { slug: { equals: slug } },
        { _status: { equals: 'published' } },
      ],
    },
    limit: 1,
    locale: 'ar',
    depth: 1,
  })

  return (result.docs[0] as unknown as ArticleDocument | undefined) ?? null
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const article = await findArticle(slug)

  if (!article) return { title: 'المقال غير موجود' }

  const title = article.seo?.title || article.title
  const description = article.seo?.description || article.summary || undefined
  const image = typeof article.coverImage === 'object' && article.coverImage !== null ? article.coverImage : null
  const payload = await getPayload({ config })
  const englishVersion = await payload.findByID({
    collection: 'articles',
    id: article.id,
    locale: 'en',
    fallbackLocale: false,
    depth: 0,
  })
  const englishSlug = getPublishedTranslationSlug(englishVersion)
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const baseURL = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL
  const canonical = `${baseURL}/articles/${encodeURIComponent(article.slug)}`

  return {
    title,
    description,
    alternates: { canonical, languages: { ar: canonical, ...(englishSlug ? { en: `${baseURL}/en/articles/${encodeURIComponent(englishSlug)}` } : {}) } },
    openGraph: {
      title,
      description,
      type: 'article',
      url: canonical,
      images: image?.url ? [{ url: image.url, alt: image.alt || title, width: image.width ?? undefined, height: image.height ?? undefined }] : undefined,
    },
    twitter: {
      card: image?.url ? 'summary_large_image' : 'summary',
      title,
      description,
      images: image?.url ? [image.url] : undefined,
    },
  }
}

export default async function ArticlePage({ params }: PageProps) {
  const { slug } = await params
  const article = await findArticle(slug)

  if (!article) notFound()

  const payload = await getPayload({ config })
  const englishVersion = await payload.findByID({
    collection: 'articles',
    id: article.id,
    locale: 'en',
    fallbackLocale: false,
    depth: 0,
  })
  const englishSlug = getPublishedTranslationSlug(englishVersion)

  const categoryIDs = (article.categories || [])
    .map((category) =>
      typeof category === 'object' && category !== null ? category.id : category,
    )
    .filter((id): id is string | number => typeof id === 'string' || typeof id === 'number')

  const relatedResult = categoryIDs.length
    ? await payload.find({
        collection: 'articles',
        where: {
          and: [
            { _status: { equals: 'published' } },
            { slug: { not_equals: article.slug } },
            { categories: { contains: categoryIDs[0] } },
          ],
        },
        limit: 3,
        sort: '-publishedAt',
        locale: 'ar',
        depth: 0,
      })
    : null
  const relatedArticles = (relatedResult?.docs || []) as unknown as RelatedArticle[]
  const sources = (article.sources || []).map((source) => ({ ...source, safeUrl: toSafeHttpUrl(source.url) }))

  const image =
    typeof article.coverImage === 'object' && article.coverImage !== null
      ? article.coverImage
      : null
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const baseURL = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL
  const canonical = `${baseURL}/articles/${encodeURIComponent(article.slug)}`
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.seo?.description || article.summary || undefined,
    datePublished: article.publishedAt || undefined,
    dateModified: article.updatedAt || article.publishedAt || undefined,
    image: image?.url ? [image.url] : undefined,
    mainEntityOfPage: canonical,
    publisher: {
      '@type': 'Organization',
      name: 'البوصلة COMPASS',
    },
  }

  return (
    <main className="site-shell article-shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, '\\u003c'),
        }}
      />
      <header className="site-header">
        <Link className="brand" href="/" aria-label="البوصلة COMPASS">
          <span className="brand-mark">C</span>
          <span>
            <strong>البوصلة</strong>
            <small>COMPASS</small>
          </span>
        </Link>
        <div className="header-actions"><Link className="back-link" href="/">العودة إلى المكتبة</Link><Link className="back-link" href={englishSlug ? `/en/articles/${encodeURIComponent(englishSlug)}` : "/en"}>English</Link></div>
      </header>

      <article className="article-page">
        <header className="article-header">
          <p className="eyebrow">من مكتبة البوصلة</p>
          <h1>{article.title}</h1>
          {article.summary ? <p className="article-lead">{article.summary}</p> : null}
          {article.publishedAt ? (
            <time className="article-date" dateTime={article.publishedAt}>
              {new Intl.DateTimeFormat('ar-SA', { dateStyle: 'long' }).format(
                new Date(article.publishedAt),
              )}
            </time>
          ) : null}
        </header>

        {image?.url ? (
          <figure className="article-cover">
            <img src={image.url} alt={image.alt || article.title} width={image.width ?? undefined} height={image.height ?? undefined} srcSet={createImageSrcSet(image)} sizes="(max-width: 640px) calc(100vw - 32px), (max-width: 968px) calc(100vw - 48px), 920px" decoding="async" fetchPriority="high" />
          </figure>
        ) : null}

        {article.content ? (
          <div className="rich-content">
            <RichText data={article.content} />
          </div>
        ) : null}

        {relatedArticles.length > 0 ? (
          <section className="related-articles" aria-labelledby="related-title">
            <h2 id="related-title">قد يهمك أيضاً</h2>
            <div className="related-list">
              {relatedArticles.map((related) => (
                <article className="related-item" key={related.id}>
                  <h3>
                    <Link href={`/articles/${encodeURIComponent(related.slug)}`}>
                      {related.title}
                    </Link>
                  </h3>
                  {related.summary ? <p>{related.summary}</p> : null}
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {sources.length > 0 ? (
          <section className="related-articles" aria-labelledby="sources-title">
            <h2 id="sources-title">المصادر والمراجع</h2>
            <ol className="related-list">
              {sources.map((source, index) => (
                <li className="related-item" key={`${source.label || 'source'}-${index}`}>
                  {source.safeUrl ? <a className="article-source-link" href={source.safeUrl} target="_blank" rel="noopener noreferrer">{source.label || source.safeUrl}</a> : <span>{source.label || 'مرجع دون رابط صالح'}</span>}
                  {source.accessedAt ? <time className="article-source-date" dateTime={source.accessedAt}>تاريخ الاطلاع: {new Intl.DateTimeFormat('ar-SA', { dateStyle: 'long' }).format(new Date(source.accessedAt))}</time> : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </article>

      <footer className="site-footer">
        <span>البوصلة COMPASS</span>
        <Link href="/">العودة إلى المكتبة</Link>
      </footer>
    </main>
  )
}
