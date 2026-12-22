import type { Metadata } from 'next'
import Link from 'next/link'
import { getPayload } from 'payload'
import config from '@payload-config'
import { buildArticleSearchQueryVariants } from '@/lib/article-search-text'
import { normalizeSearchQuery, parsePositivePage } from '@/lib/url-params'

type Article = { id: string | number; title: string; slug: string; summary?: string | null; publishedAt?: string | null }
type Props = { searchParams: Promise<{ q?: string | string[]; page?: string | string[] }> }

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: true } }

export default async function EnglishSearchPage({ searchParams }: Props) {
  const params = await searchParams
  const query = normalizeSearchQuery(params.q)
  const searchVariants = buildArticleSearchQueryVariants(query)
  const page = parsePositivePage(params.page)
  const payload = await getPayload({ config })
  const result = searchVariants.length ? await payload.find({
    collection: 'articles',
    where: { and: [{ _status: { equals: 'published' } }, { or: searchVariants.map((variant) => ({ searchText: { like: variant } })) }] },
    limit: 30, page, sort: '-publishedAt', locale: 'en', fallbackLocale: false, depth: 0,
  }) : null
  const articles = (result?.docs || []) as unknown as Article[]

  return (
    <main className="site-shell search-shell" lang="en" dir="ltr">
      <header className="site-header">
        <Link className="brand" href="/en"><span className="brand-mark">C</span><span><strong>COMPASS</strong><small>KNOWLEDGE MAGAZINE</small></span></Link>
        <div className="header-actions"><Link className="back-link" href="/en">Back to library</Link><Link className="back-link" href="/">العربية</Link></div>
      </header>
      <section className="search-page">
        <p className="eyebrow">Discover knowledge</p>
        <h1>Search the COMPASS library</h1>
        <form action="/en/search" method="get" className="search-form search-form-large">
          <label className="visually-hidden" htmlFor="english-site-search">Search phrase</label>
          <input id="english-site-search" type="search" name="q" defaultValue={query} placeholder="Search a topic or idea..." maxLength={100} />
          <button type="submit">Search</button>
        </form>
        {query ? <>
          <p className="search-summary">{result?.totalDocs.toLocaleString('en-US') || '0'} results for “{query}”</p>
          {articles.length ? <div className="search-results">{articles.map((article) => <article className="search-result" key={article.id}>
            {article.publishedAt ? <time className="article-date" dateTime={article.publishedAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(new Date(article.publishedAt))}</time> : null}
            <h2><Link href={`/en/articles/${encodeURIComponent(article.slug)}`}>{article.title}</Link></h2>
            {article.summary ? <p>{article.summary}</p> : null}
          </article>)}</div> : <div className="empty-library"><div><h3>No matching results found.</h3><p>Try a shorter phrase or different keywords.</p></div></div>}
          {result && result.totalPages > 1 ? <nav className="pagination" aria-label="Search result pages">
            {result.hasPrevPage ? <Link href={`/en/search?q=${encodeURIComponent(query)}&page=${result.prevPage}`}>Previous</Link> : <span aria-disabled="true">Previous</span>}
            <span>Page {result.page} of {result.totalPages}</span>
            {result.hasNextPage ? <Link href={`/en/search?q=${encodeURIComponent(query)}&page=${result.nextPage}`}>Next</Link> : <span aria-disabled="true">Next</span>}
          </nav> : null}
        </> : <p className="search-summary">Enter a phrase to search published English articles.</p>}
      </section>
      <footer className="site-footer"><span>COMPASS</span><Link href="/en">Back to library</Link></footer>
    </main>
  )
}
