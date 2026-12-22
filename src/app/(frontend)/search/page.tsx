import type { Metadata } from 'next'
import Link from 'next/link'
import { getPayload } from 'payload'
import config from '@payload-config'
import { buildArticleSearchQueryVariants } from '@/lib/article-search-text'
import { normalizeSearchQuery, parsePositivePage } from '@/lib/url-params'

type SearchArticle = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
  publishedAt?: string | null
}

type SearchPageProps = {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>
}

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: true } }

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams
  const query = normalizeSearchQuery(params.q)
  const searchVariants = buildArticleSearchQueryVariants(query)
  const currentPage = parsePositivePage(params.page)

  const payload = await getPayload({ config })
  const result = searchVariants.length > 0
    ? await payload.find({
        collection: 'articles',
        where: {
          and: [
            { _status: { equals: 'published' } },
            { or: searchVariants.map((variant) => ({ searchText: { like: variant } })) },
          ],
        },
        limit: 30,
        page: currentPage,
        sort: '-publishedAt',
        locale: 'ar',
        fallbackLocale: false,
        depth: 0,
      })
    : null

  const articles = (result?.docs || []) as unknown as SearchArticle[]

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
        <div className="header-actions"><Link className="back-link" href="/">العودة إلى المكتبة</Link><Link className="back-link" href="/en">English</Link></div>
      </header>

      <section className="search-page">
        <p className="eyebrow">اكتشف المعرفة</p>
        <h1>البحث في مكتبة البوصلة</h1>
        <form action="/search" method="get" className="search-form search-form-large">
          <label className="visually-hidden" htmlFor="site-search">عبارة البحث</label>
          <input
            id="site-search"
            type="search"
            name="q"
            defaultValue={query}
            placeholder="ابحث عن موضوع أو فكرة..."
            maxLength={100}
          />
          <button type="submit">بحث</button>
        </form>

        {query ? (
          <>
            <p className="search-summary">
              {result?.totalDocs.toLocaleString('ar-SA') || '0'} نتيجة لعبارة «{query}»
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
                  <h3>لم نعثر على نتائج مطابقة.</h3>
                  <p>جرّب عبارة أقصر أو كلمات مختلفة.</p>
                </div>
              </div>
            )}
            {result && result.totalPages > 1 ? (
              <nav className="pagination" aria-label="صفحات نتائج البحث">
                {result.hasPrevPage ? (
                  <Link href={`/search?q=${encodeURIComponent(query)}&page=${result.prevPage}`}>السابقة</Link>
                ) : <span aria-disabled="true">السابقة</span>}
                <span>صفحة {result.page} من {result.totalPages}</span>
                {result.hasNextPage ? (
                  <Link href={`/search?q=${encodeURIComponent(query)}&page=${result.nextPage}`}>التالية</Link>
                ) : <span aria-disabled="true">التالية</span>}
              </nav>
            ) : null}
          </>
        ) : (
          <p className="search-summary">أدخل عبارة للبحث في المقالات المنشورة.</p>
        )}
      </section>

      <footer className="site-footer">
        <span>البوصلة COMPASS</span>
        <Link href="/">العودة إلى المكتبة</Link>
      </footer>
    </main>
  )
}
