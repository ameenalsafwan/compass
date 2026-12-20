import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import { parsePositivePage } from '@/lib/url-params'

type CategoryDocument = {
  id: string | number
  name: string
  slug: string
  description?: string | null
}

type ArticleCardData = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
  publishedAt?: string | null
}

type PageProps = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string | string[] }>
}

export const dynamic = 'force-dynamic'

async function findCategory(slug: string): Promise<CategoryDocument | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'categories',
    where: { slug: { equals: slug } },
    limit: 1,
    locale: 'ar',
    depth: 0,
  })

  return (result.docs[0] as unknown as CategoryDocument | undefined) ?? null
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const category = await findCategory(slug)

  if (!category) return { title: 'التصنيف غير موجود' }
  const payload = await getPayload({ config })
  const englishVersion = await payload.findByID({ collection: 'categories', id: category.id, locale: 'en', fallbackLocale: false, depth: 0 })
  const englishSlug = typeof englishVersion.slug === 'string' && englishVersion.slug && typeof englishVersion.name === 'string' && englishVersion.name ? englishVersion.slug : null

  const title = category.name
  const description = category.description || `مقالات ${category.name} من مكتبة البوصلة.`
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const base = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL
  const canonical = `${base}/categories/${encodeURIComponent(category.slug)}`

  return {
    title,
    description,
    alternates: { canonical, languages: { ar: canonical, ...(englishSlug ? { en: `${base}/en/categories/${encodeURIComponent(englishSlug)}` } : {}) } },
    openGraph: { title, description, type: 'website', url: canonical },
    twitter: { card: 'summary', title, description },
  }
}

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const { slug } = await params
  const queryParams = await searchParams
  const currentPage = parsePositivePage(queryParams.page)
  const category = await findCategory(slug)

  if (!category) notFound()

  const payload = await getPayload({ config })
  const englishVersion = await payload.findByID({ collection: 'categories', id: category.id, locale: 'en', fallbackLocale: false, depth: 0 })
  const englishSlug = typeof englishVersion.slug === 'string' && englishVersion.slug && typeof englishVersion.name === 'string' && englishVersion.name ? englishVersion.slug : null
  const result = await payload.find({
    collection: 'articles',
    where: {
      and: [
        { _status: { equals: 'published' } },
        { categories: { contains: category.id } },
      ],
    },
    limit: 30,
    page: currentPage,
    sort: '-publishedAt',
    locale: 'ar',
    depth: 0,
  })
  const articles = result.docs as unknown as ArticleCardData[]

  return (
    <main className="site-shell search-shell">
      <header className="site-header">
        <Link className="brand" href="/" aria-label="البوصلة COMPASS">
          <span className="brand-mark">C</span>
          <span>
            <strong>البوصلة</strong>
            <small>COMPASS</small>
          </span>
        </Link>
        <div className="header-actions"><Link className="back-link" href="/">العودة إلى المكتبة</Link><Link className="back-link" href={englishSlug ? `/en/categories/${encodeURIComponent(englishSlug)}` : "/en"}>English</Link></div>
      </header>

      <section className="search-page">
        <p className="eyebrow">تصفح حسب الموضوع</p>
        <h1>{category.name}</h1>
        {category.description ? <p className="category-description">{category.description}</p> : null}
        <p className="search-summary">
          {result.totalDocs.toLocaleString('ar-SA')} مقالاً في هذا التصنيف
        </p>

        {articles.length ? (
          <div className="search-results">
            {articles.map((article) => (
              <article className="search-result" key={article.id}>
                {article.publishedAt ? (
                  <time className="article-date" dateTime={article.publishedAt}>
                    {new Intl.DateTimeFormat('ar-SA', { dateStyle: 'long' }).format(
                      new Date(article.publishedAt),
                    )}
                  </time>
                ) : null}
                <h2>
                  <Link href={`/articles/${encodeURIComponent(article.slug)}`}>
                    {article.title}
                  </Link>
                </h2>
                {article.summary ? <p>{article.summary}</p> : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-library">
            <div>
              <h3>لا توجد مقالات منشورة في هذا التصنيف بعد.</h3>
              <p>ستظهر المقالات هنا بعد مراجعتها واعتمادها للنشر.</p>
            </div>
          </div>
        )}

        {result.totalPages > 1 ? (
          <nav className="pagination" aria-label="صفحات التصنيف">
            {result.hasPrevPage ? (
              <Link href={`/categories/${encodeURIComponent(category.slug)}?page=${result.prevPage}`}>الأحدث</Link>
            ) : <span aria-disabled="true">الأحدث</span>}
            <span>صفحة {result.page} من {result.totalPages}</span>
            {result.hasNextPage ? (
              <Link href={`/categories/${encodeURIComponent(category.slug)}?page=${result.nextPage}`}>الأقدم</Link>
            ) : <span aria-disabled="true">الأقدم</span>}
          </nav>
        ) : null}
      </section>

      <footer className="site-footer">
        <span>البوصلة COMPASS</span>
        <Link href="/">العودة إلى المكتبة</Link>
      </footer>
    </main>
  )
}
