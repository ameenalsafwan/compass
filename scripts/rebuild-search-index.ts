import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'

import config from '../src/payload.config'
import { buildArticleSearchText } from '../src/lib/article-search-text'

const locales = ['ar', 'en'] as const
const batchSize = 100

type Locale = (typeof locales)[number]

type SearchIndexRow = {
  article_id: number | string
  locale_row_id: number | string
  locale: Locale
  title: string | null
  summary: string | null
  content: unknown
  search_text: string | null
}

type BatchResult = {
  rows: SearchIndexRow[]
  mismatchCount: number
  updatedCount: number
}

const apply = process.argv.includes('--apply')

if (process.argv.some((argument) => argument !== '--apply' && argument !== process.argv[0] && argument !== process.argv[1])) {
  throw new Error('Unsupported argument. Use no arguments for dry-run or --apply to write.')
}

if (apply && process.env.COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE !== 'true') {
  throw new Error('Refusing to write without COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE=true.')
}

if (
  apply &&
  process.env.NODE_ENV === 'production' &&
  process.env.COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION !== 'true'
) {
  throw new Error('Refusing production writes without COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION=true.')
}

const scanLocale = async (
  payload: Awaited<ReturnType<typeof getPayload>>,
  locale: Locale,
  write: boolean,
): Promise<{ scannedCount: number; mismatchCount: number; updatedCount: number }> => {
  let lastArticleID = 0
  let scannedCount = 0
  let mismatchCount = 0
  let updatedCount = 0

  while (true) {
    const batch = await payload.db.drizzle.transaction(async (tx): Promise<BatchResult> => {
      const lockClause = write ? sql`FOR UPDATE OF a, al` : sql``
      const result = await tx.execute(sql`
        SELECT
          a.id AS article_id,
          al.id AS locale_row_id,
          al._locale AS locale,
          al.title,
          al.summary,
          al.content,
          al.search_text
        FROM public.articles AS a
        INNER JOIN public.articles_locales AS al
          ON al._parent_id = a.id
        WHERE a._status = 'published'
          AND al._locale = ${locale}
          AND a.id > ${lastArticleID}
        ORDER BY a.id ASC
        LIMIT ${batchSize}
        ${lockClause}
      `)

      const rows = result.rows as unknown as SearchIndexRow[]
      let batchMismatchCount = 0
      let batchUpdatedCount = 0

      for (const row of rows) {
        const expected = buildArticleSearchText({
          title: row.title,
          summary: row.summary,
          content: row.content,
        })
        const actual = typeof row.search_text === 'string' ? row.search_text : ''

        if (actual === expected) continue
        batchMismatchCount += 1

        if (write) {
          const update = await tx.execute(sql`
            UPDATE public.articles_locales
            SET search_text = ${expected}
            WHERE id = ${row.locale_row_id}
              AND _parent_id = ${row.article_id}
              AND _locale = ${locale}
          `)

          if (update.rowCount !== 1) {
            throw new Error(
              `Expected to update one localized search row for article ${row.article_id} (${locale}); updated ${update.rowCount}.`,
            )
          }

          batchUpdatedCount += 1
        }
      }

      return { rows, mismatchCount: batchMismatchCount, updatedCount: batchUpdatedCount }
    })

    scannedCount += batch.rows.length
    mismatchCount += batch.mismatchCount
    updatedCount += batch.updatedCount

    if (batch.rows.length === 0) break

    const nextID = Number(batch.rows[batch.rows.length - 1].article_id)
    if (!Number.isSafeInteger(nextID) || nextID <= lastArticleID) {
      throw new Error('Database returned an invalid article ID while paging the rebuild.')
    }
    lastArticleID = nextID
  }

  return { scannedCount, mismatchCount, updatedCount }
}

const main = async (): Promise<void> => {
  const payload = await getPayload({ config })

  try {
    const results: Record<Locale, Awaited<ReturnType<typeof scanLocale>>> = {
      ar: await scanLocale(payload, 'ar', apply),
      en: await scanLocale(payload, 'en', apply),
    }

    if (apply) {
      const verification = {
        ar: await scanLocale(payload, 'ar', false),
        en: await scanLocale(payload, 'en', false),
      }
      const remaining = verification.ar.mismatchCount + verification.en.mismatchCount

      console.info(
        JSON.stringify({
          mode: 'apply',
          results,
          postWriteVerification: verification,
          success: remaining === 0,
        }),
      )

      if (remaining > 0) process.exitCode = 1
      return
    }

    console.info(
      JSON.stringify({
        mode: 'dry-run',
        results,
        wouldUpdateCount: results.ar.mismatchCount + results.en.mismatchCount,
      }),
    )

    if (results.ar.mismatchCount + results.en.mismatchCount > 0) process.exitCode = 1
  } finally {
    await payload.destroy()
  }
}

await main()
