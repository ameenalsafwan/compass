import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import { parsePositivePage } from '@/lib/url-params'

type Category = { id: string | number; name: string; slug: string; description?: string | null }
type ArticleCard = { id: string | number; title: string; slug: string; summary?: string | null; publishedAt?: string | null }
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string | string[] }> }

export const dynamic = 'force-dynamic'

async function findCategory(slug: string): Promise<Category | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({ collection: 'categories', where: { slug: { equals: slug } }, limit: 1, locale: 'en', fallbackLocale: false, depth: 0 })
  return (result.docs[0] as unknown as Category | undefined) ?? null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const category = await findCategory(slug)
  if (!category) return { title: 'Category not found' }
  const payload = await getPayload({ config })
  const arabicVersion = await payload.findByID({ collection: 'categories', id: category.id, locale: 'ar', fallbackLocale: false, depth: 0 })
  const arabicSlug = typeof arabicVersion.slug === 'string' && arabicVersion.slug && typeof arabicVersion.name === 'string' && arabicVersion.name ? arabicVersion.slug : null
  const title = category.name
  const description = category.description || `Articles about ${category.name} from the COMPASS library.`
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const base = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL
  const canonical = `${base}/en/categories/${encodeURIComponent(category.slug)}`

  return {
    title,
    description,
    alternates: { canonical, languages: { en: canonical, ...(arabicSlug ? { ar: `${base}/categories/${encodeURIComponent(arabicSlug)}` } : {}) } },
    openGraph: { title, description, type: 'website', url: canonical },
    twitter: { card: 'summary', title, description },
  }
}

export default async function EnglishCategoryPage({ params, searchParams }: Props) {
  const { slug } = await params
  const query = await searchParams
  const page = parsePositivePage(query.page)
  const category = await findCategory(slug)
  if (!category) notFound()
  const payload = await getPayload({ config })
  const arabicVersion = await payload.findByID({ collection: 'categories', id: category.id, locale: 'ar', fallbackLocale: false, depth: 0 })
  const arabicSlug = typeof arabicVersion.slug === 'string' && arabicVersion.slug && typeof arabicVersion.name === 'string' && arabicVersion.name ? arabicVersion.slug : null
  const result = await payload.find({
    collection: 'articles',
    where: { and: [{ _status: { equals: 'published' } }, { categories: { contains: category.id } }] },
    limit: 30, page, sort: '-publishedAt', locale: 'en', fallbackLocale: false, depth: 0,
  })
  const articles = result.docs as unknown as ArticleCard[]
  return (
    <main className="site-shell search-shell" lang="en" dir="ltr">
      <header className="site-header">
        <Link className="brand" href="/en"><span className="brand-mark">C</span><span><strong>COMPASS</strong><small>KNOWLEDGE MAGAZINE</small></span></Link>
        <div className="header-actions"><Link className="back-link" href="/en">Back to library</Link><Link className="back-link" href={arabicSlug ? `/categories/${encodeURIComponent(arabicSlug)}` : "/"}>العربية</Link></div>
      </header>
      <section className="search-page">
        <p className="eyebrow">Explore by topic</p>
        <h1>{category.name}</h1>
        {category.description ? <p className="category-description">{category.description}</p> : null}
        <p className="search-summary">{result.totalDocs.toLocaleString('en-US')} articles in this category</p>
        {articles.length ? (
          <div className="search-results">
            {articles.map((article) => <article className="search-result" key={article.id}>
              {article.publishedAt ? <time className="article-date" dateTime={article.publishedAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(new Date(article.publishedAt))}</time> : null}
              <h2><Link href={`/en/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link></h2>
              {article.summary ? <p>{article.summary}</p> : null}
            </article>)}
          </div>
        ) : <div className="empty-library"><div><h3>No published articles in this category yet.</h3><p>Articles will appear here after editorial review and publication.</p></div></div>}
        {result.totalPages > 1 ? <nav className="pagination" aria-label="Category pages">
          {result.hasPrevPage ? <Link href={`/en/categories/${encodeURIComponent(category.slug)}?page=${result.prevPage}`}>Newer</Link> : <span aria-disabled="true">Newer</span>}
          <span>Page {result.page} of {result.totalPages}</span>
          {result.hasNextPage ? <Link href={`/en/categories/${encodeURIComponent(category.slug)}?page=${result.nextPage}`}>Older</Link> : <span aria-disabled="true">Older</span>}
        </nav> : null}
      </section>
      <footer className="site-footer"><span>COMPASS</span><Link href="/en">Back to library</Link></footer>
    </main>
  )
}
