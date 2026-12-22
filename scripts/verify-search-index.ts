import { getPayload } from 'payload'

import { assertSearchIndexVerificationEnvironment } from '../src/lib/search-index-rebuild-guards'
import { buildArticleSearchText } from '../src/lib/article-search-text'

assertSearchIndexVerificationEnvironment({
  args: process.argv.slice(2),
  nodeEnv: process.env.NODE_ENV,
})

const locales = ['ar', 'en'] as const
const mismatches: Array<{ id: string | number; locale: (typeof locales)[number] }> = []

const main = async (): Promise<void> => {
  const { default: config } = await import('../src/payload.config')
  const payload = await getPayload({ config })

  try {
    for (const locale of locales) {
      let page = 1

      while (true) {
        const result = await payload.find({
          collection: 'articles',
          draft: false,
          where: { _status: { equals: 'published' } },
          depth: 0,
          fallbackLocale: false,
          limit: 100,
          locale,
          overrideAccess: true,
          page,
        })

        for (const article of result.docs) {
          const record = article as unknown as Record<string, unknown>
          const expected = buildArticleSearchText(record)
          const actual = typeof record.searchText === 'string' ? record.searchText : ''

          if (actual !== expected) {
            mismatches.push({ id: article.id, locale })
          }
        }

        if (page >= result.totalPages) break
        page += 1
      }
    }
  } finally {
    await payload.destroy()
  }

  if (mismatches.length > 0) {
    console.error(
      JSON.stringify({
        message: 'Stored article search text is inconsistent with canonical localized content.',
        mismatchCount: mismatches.length,
        examples: mismatches.slice(0, 20),
      }),
    )
    process.exitCode = 1
    return
  }

  console.info('Localized article search text is consistent for Arabic and English.')
}

await main()
