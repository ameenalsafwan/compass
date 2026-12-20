import Link from 'next/link'
import { getPayload } from 'payload'
import config from '@payload-config'
import { parsePositivePage } from '@/lib/url-params'
import { createImageSrcSet } from '@/lib/image-srcset'

type ImageVariant = { url?: string | null; width?: number | null }
type CoverImage = {
  url?: string | null
  alt?: string | null
  width?: number | null
  height?: number | null
  sizes?: { card?: ImageVariant | null; wide?: ImageVariant | null } | null
}

type CategoryLink = {
  id: string | number
  name: string
  slug: string
}

type ArticleCardData = {
  id: string | number
  title: string
  slug: string
  summary?: string | null
  publishedAt?: string | null
  coverImage?: CoverImage | string | number | null
}

type HomePageProps = {
  searchParams: Promise<{ page?: string | string[] }>
}

export const dynamic = 'force-dynamic'

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams
  const currentPage = parsePositivePage(params.page)

  const payload = await getPayload({ config })
  const [result, categoryResult] = await Promise.all([
    payload.find({
      collection: 'articles',
      where: { _status: { equals: 'published' } },
      limit: 12,
      page: currentPage,
      sort: '-publishedAt',
      locale: 'ar',
      depth: 1,
    }),
    payload.find({
      collection: 'categories',
      limit: 30,
      sort: 'name',
      locale: 'ar',
      depth: 0,
    }),
  ])

  const articles = result.docs as ArticleCardData[]
  const categories = categoryResult.docs as CategoryLink[]

  return (
    <main className="site-shell">
      <header className="site-header">
        <Link className="brand" href="/" aria-label="البوصلة COMPASS">
          <span className="brand-mark">C</span>
          <span>
            <strong>البوصلة</strong>
            <small>COMPASS</small>
          </span>
        </Link>
        <div className="header-actions">
          <span className="header-note">مجلة معرفية متعددة اللغات</span>
          <Link className="back-link" href="/en">English</Link>
          <form action="/search" method="get" className="search-form">
            <label className="visually-hidden" htmlFor="header-search">البحث في المكتبة</label>
            <input id="header-search" type="search" name="q" placeholder="ابحث في المكتبة..." maxLength={100} />
            <button type="submit" aria-label="بحث">⌕</button>
          </form>
        </div>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">المعرفة تبدأ من السؤال الصحيح</p>
        <h1 id="hero-title">رؤية أوسع.<br />معرفة أعمق.</h1>
        <p className="hero-copy">
          البوصلة مساحة معرفية تجمع الأفكار والمراجع والرؤى في محتوى موثوق، واضح، ومتصل بالعالم.
        </p>
        <div className="hero-meta">
          <span>محتوى معرفي دائم</span>
          <span aria-hidden="true">•</span>
          <span>متعدد اللغات</span>
          <span aria-hidden="true">•</span>
          <span>مجاني للجميع</span>
        </div>
      </section>

      {categories.length > 0 ? (
        <nav className="category-nav" aria-label="تصفح التصنيفات">
          <span className="category-nav-label">تصفح حسب الموضوع</span>
          {categories.map((category) => (
            <Link
              className="category-chip"
              href={`/categories/${encodeURIComponent(category.slug)}`}
              key={category.id}
            >
              {category.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className="articles-section" aria-labelledby="articles-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">من مكتبة البوصلة</p>
            <h2 id="articles-title">أحدث المقالات</h2>
          </div>
          <span className="article-count">{result.totalDocs.toLocaleString('ar-SA')} مقالات</span>
        </div>

        {articles.length > 0 ? (
          <div className="article-grid">
            {articles.map((article) => {
              const image =
                typeof article.coverImage === 'object' && article.coverImage !== null
                  ? article.coverImage
                  : null
              const articleHref = `/articles/${encodeURIComponent(article.slug)}`

              return (
                <article className="article-card" key={article.id}>
                  {image?.url ? (
                    <Link href={articleHref} className="article-image-link">
                      <img
                        className="article-image"
                        src={image.url}
                        alt={image.alt || article.title}
                        width={image.width ?? undefined}
                        height={image.height ?? undefined}
                        srcSet={createImageSrcSet(image)}
                        sizes="(max-width: 560px) calc(100vw - 32px), (max-width: 860px) 50vw, 33vw"
                        loading="lazy"
                        decoding="async"
                      />
                    </Link>
                  ) : null}
                  <div className="article-card-body">
                    {article.publishedAt ? (
                      <time className="article-date" dateTime={article.publishedAt}>
                        {new Intl.DateTimeFormat('ar-SA', { dateStyle: 'long' }).format(
                          new Date(article.publishedAt),
                        )}
                      </time>
                    ) : null}
                    <h3><Link href={articleHref}>{article.title}</Link></h3>
                    {article.summary ? <p>{article.summary}</p> : null}
                    <Link className="read-link" href={articleHref}>
                      اقرأ المقال <span aria-hidden="true">←</span>
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty-library">
            <span className="empty-number">01</span>
            <div>
              <h3>المكتبة قيد التأسيس.</h3>
              <p>ستظهر المقالات هنا بعد مراجعتها واعتمادها للنشر.</p>
            </div>
          </div>
        )}

        {result.totalPages > 1 ? (
          <nav className="pagination" aria-label="صفحات المقالات">
            {result.hasPrevPage ? (
              <Link href={`/?page=${result.prevPage}`}>الأحدث</Link>
            ) : <span aria-disabled="true">الأحدث</span>}
            <span>صفحة {result.page} من {result.totalPages}</span>
            {result.hasNextPage ? (
              <Link href={`/?page=${result.nextPage}`}>الأقدم</Link>
            ) : <span aria-disabled="true">الأقدم</span>}
          </nav>
        ) : null}
      </section>

      <footer className="site-footer">
        <span>البوصلة COMPASS</span>
        <span>المعرفة للجميع</span>
      </footer>
    </main>
  )
}
