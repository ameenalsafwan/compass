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
type RelatedArticle = { id: string | number; title: string; slug: string; summary?: string | null }
type ArticleSource = { label?: string | null; url?: string | null; accessedAt?: string | null }
type Article = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
  content?: SerializedEditorState | null
  publishedAt?: string | null
  updatedAt?: string | null
  categories?: CategoryReference[] | null
  sources?: ArticleSource[] | null
  coverImage?: { url?: string | null; alt?: string | null; width?: number | null; height?: number | null; sizes?: { card?: { url?: string | null; width?: number | null } | null; wide?: { url?: string | null; width?: number | null } | null } | null } | string | number | null
  seo?: { title?: string | null; description?: string | null }
}
type Props = { params: Promise<{ slug: string }> }

export const dynamic = 'force-dynamic'

async function findArticle(slug: string): Promise<Article | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'articles',
    where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
    limit: 1,
    locale: 'en',
    fallbackLocale: false,
    depth: 1,
  })
  return (result.docs[0] as unknown as Article | undefined) ?? null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const article = await findArticle(slug)
  if (!article) return { title: 'Article not found' }
  const title = article.seo?.title || article.title
  const description = article.seo?.description || article.summary || undefined
  const image = typeof article.coverImage === 'object' && article.coverImage !== null ? article.coverImage : null
  const payload = await getPayload({ config })
  const arabicVersion = await payload.findByID({
    collection: 'articles',
    id: article.id,
    locale: 'ar',
    fallbackLocale: false,
    depth: 0,
  })
  const arabicSlug = getPublishedTranslationSlug(arabicVersion)
  const base = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/$/, '')
  const canonical = `${base}/en/articles/${encodeURIComponent(article.slug)}`
  return {
    title,
    description,
    alternates: { canonical, languages: { en: canonical, ...(arabicSlug ? { ar: `${base}/articles/${encodeURIComponent(arabicSlug)}` } : {}) } },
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

export default async function EnglishArticlePage({ params }: Props) {
  const { slug } = await params
  const article = await findArticle(slug)
  if (!article) notFound()
  const payload = await getPayload({ config })
  const arabicVersion = await payload.findByID({
    collection: 'articles',
    id: article.id,
    locale: 'ar',
    fallbackLocale: false,
    depth: 0,
  })
  const arabicSlug = getPublishedTranslationSlug(arabicVersion)
  const categoryIDs = (article.categories || [])
    .map((category) => typeof category === 'object' && category !== null ? category.id : category)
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
        locale: 'en',
        fallbackLocale: false,
        depth: 0,
      })
    : null
  const relatedArticles = (relatedResult?.docs || []) as unknown as RelatedArticle[]
  const sources = (article.sources || []).map((source) => ({ ...source, safeUrl: toSafeHttpUrl(source.url) }))
  const image = typeof article.coverImage === 'object' && article.coverImage !== null ? article.coverImage : null
  const base = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/$/, '')
  const canonical = `${base}/en/articles/${encodeURIComponent(article.slug)}`
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    inLanguage: 'en',
    headline: article.title,
    description: article.seo?.description || article.summary || undefined,
    datePublished: article.publishedAt || undefined,
    dateModified: article.updatedAt || article.publishedAt || undefined,
    image: image?.url ? [image.url] : undefined,
    mainEntityOfPage: canonical,
    publisher: { '@type': 'Organization', name: 'COMPASS' },
  }

  return (
    <main className="site-shell article-shell" lang="en" dir="ltr">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }} />
      <header className="site-header">
        <Link className="brand" href="/en"><span className="brand-mark">C</span><span><strong>COMPASS</strong><small>KNOWLEDGE MAGAZINE</small></span></Link>
        <div className="header-actions"><Link className="back-link" href="/en">Back to library</Link><Link className="back-link" href={arabicSlug ? `/articles/${encodeURIComponent(arabicSlug)}` : "/"}>العربية</Link></div>
      </header>
      <article className="article-page">
        <header className="article-header">
          <p className="eyebrow">From the COMPASS library</p>
          <h1>{article.title}</h1>
          {article.summary ? <p className="article-lead">{article.summary}</p> : null}
          {article.publishedAt ? <time className="article-date" dateTime={article.publishedAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(new Date(article.publishedAt))}</time> : null}
        </header>
        {image?.url ? <figure className="article-cover"><img src={image.url} alt={image.alt || article.title} width={image.width ?? undefined} height={image.height ?? undefined} srcSet={createImageSrcSet(image)} sizes="(max-width: 640px) calc(100vw - 32px), (max-width: 968px) calc(100vw - 48px), 920px" decoding="async" fetchPriority="high" /></figure> : null}
        {article.content ? <div className="rich-content"><RichText data={article.content} /></div> : null}
        {relatedArticles.length > 0 ? (
          <section className="related-articles" aria-labelledby="related-title">
            <h2 id="related-title">You may also like</h2>
            <div className="related-list">
              {relatedArticles.map((related) => (
                <article className="related-item" key={related.id}>
                  <h3><Link href={`/en/articles/${encodeURIComponent(related.slug)}`}>{related.title}</Link></h3>
                  {related.summary ? <p>{related.summary}</p> : null}
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {sources.length > 0 ? (
          <section className="related-articles" aria-labelledby="sources-title">
            <h2 id="sources-title">Sources and references</h2>
            <ol className="related-list">
              {sources.map((source, index) => (
                <li className="related-item" key={`${source.label || 'source'}-${index}`}>
                  {source.safeUrl ? <a className="article-source-link" href={source.safeUrl} target="_blank" rel="noopener noreferrer">{source.label || source.safeUrl}</a> : <span>{source.label || 'Reference without a valid URL'}</span>}
                  {source.accessedAt ? <time className="article-source-date" dateTime={source.accessedAt}>Accessed: {new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(new Date(source.accessedAt))}</time> : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </article>
      <footer className="site-footer"><span>COMPASS</span><Link href="/en">Back to library</Link></footer>
    </main>
  )
}
