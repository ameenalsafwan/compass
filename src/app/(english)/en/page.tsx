import Link from 'next/link'
import { getPayload } from 'payload'
import config from '@payload-config'
import { parsePositivePage } from '@/lib/url-params'
import { createImageSrcSet } from '@/lib/image-srcset'

type ImageVariant = { url?: string | null; width?: number | null }
type CoverImage = { url?: string | null; alt?: string | null; width?: number | null; height?: number | null; sizes?: { card?: ImageVariant | null; wide?: ImageVariant | null } | null }
type CategoryLink = { id: string | number; name: string; slug: string }
type ArticleCard = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
  publishedAt?: string | null
  coverImage?: CoverImage | string | number | null
}
type Props = { searchParams: Promise<{ page?: string | string[] }> }

export const dynamic = 'force-dynamic'

export default async function EnglishHome({ searchParams }: Props) {
  const params = await searchParams
  const page = parsePositivePage(params.page)
  const payload = await getPayload({ config })
  const [articlesResult, categoriesResult] = await Promise.all([
    payload.find({
      collection: 'articles',
      where: { _status: { equals: 'published' } },
      limit: 12,
      page,
      sort: '-publishedAt',
      locale: 'en',
      fallbackLocale: false,
      depth: 1,
    }),
    payload.find({
      collection: 'categories',
      limit: 30,
      sort: 'name',
      locale: 'en',
      fallbackLocale: false,
      depth: 0,
    }),
  ])
  const articles = articlesResult.docs as unknown as ArticleCard[]
  const categories = categoriesResult.docs as unknown as CategoryLink[]

  return (
    <main className="site-shell" lang="en" dir="ltr">
      <header className="site-header">
        <Link className="brand" href="/en" aria-label="COMPASS">
          <span className="brand-mark">C</span>
          <span><strong>COMPASS</strong><small>KNOWLEDGE MAGAZINE</small></span>
        </Link>
        <div className="header-actions">
          <span className="header-note">A multilingual knowledge magazine</span>
          <form action="/en/search" method="get" className="search-form">
            <label className="visually-hidden" htmlFor="english-header-search">Search the library</label>
            <input id="english-header-search" type="search" name="q" placeholder="Search the library..." maxLength={100} />
            <button type="submit" aria-label="Search">⌕</button>
          </form>
          <Link className="back-link" href="/">العربية</Link>
        </div>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">Knowledge begins with the right question</p>
        <h1 id="hero-title">A wider view.<br />Deeper knowledge.</h1>
        <p className="hero-copy">
          COMPASS brings ideas, references, and perspectives together in knowledge that is trustworthy, clear, and connected to the world.
        </p>
        <div className="hero-meta">
          <span>Evergreen knowledge</span><span aria-hidden="true">•</span>
          <span>Multilingual</span><span aria-hidden="true">•</span><span>Free for everyone</span>
        </div>
      </section>

      {categories.length > 0 ? (
        <nav className="category-nav" aria-label="Browse categories">
          <span className="category-nav-label">Explore topics</span>
          {categories.map((category) => (
            <Link className="category-chip" href={`/en/categories/${encodeURIComponent(category.slug)}`} key={category.id}>
              {category.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className="articles-section" aria-labelledby="articles-title">
        <div className="section-heading">
          <div><p className="eyebrow">From the COMPASS library</p><h2 id="articles-title">Latest articles</h2></div>
          <span className="article-count">{articlesResult.totalDocs.toLocaleString('en-US')} articles</span>
        </div>
        {articles.length > 0 ? (
          <div className="article-grid">
            {articles.map((article) => {
              const image = typeof article.coverImage === 'object' && article.coverImage !== null ? article.coverImage : null
              const href = `/en/articles/${encodeURIComponent(article.slug)}`
              return (
                <article className="article-card" key={article.id}>
                  {image?.url ? <Link href={href} className="article-image-link"><img className="article-image" src={image.url} alt={image.alt || article.title} width={image.width ?? undefined} height={image.height ?? undefined} srcSet={createImageSrcSet(image)} sizes="(max-width: 560px) calc(100vw - 32px), (max-width: 860px) 50vw, 33vw" loading="lazy" decoding="async" /></Link> : null}
                  <div className="article-card-body">
                    {article.publishedAt ? <time className="article-date" dateTime={article.publishedAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(new Date(article.publishedAt))}</time> : null}
                    <h3><Link href={href}>{article.title}</Link></h3>
                    {article.summary ? <p>{article.summary}</p> : null}
                    <Link className="read-link" href={href}>Read article <span aria-hidden="true">→</span></Link>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty-library"><span className="empty-number">01</span><div><h3>The English library is growing.</h3><p>English articles will appear here after translation, editorial review, and publication.</p></div></div>
        )}
        {articlesResult.totalPages > 1 ? (
          <nav className="pagination" aria-label="Article pages">
            {articlesResult.hasPrevPage ? <Link href={`/en?page=${articlesResult.prevPage}`}>Newer</Link> : <span aria-disabled="true">Newer</span>}
            <span>Page {articlesResult.page} of {articlesResult.totalPages}</span>
            {articlesResult.hasNextPage ? <Link href={`/en?page=${articlesResult.nextPage}`}>Older</Link> : <span aria-disabled="true">Older</span>}
          </nav>
        ) : null}
      </section>
      <footer className="site-footer"><span>COMPASS</span><span>Knowledge for everyone</span></footer>
    </main>
  )
}
