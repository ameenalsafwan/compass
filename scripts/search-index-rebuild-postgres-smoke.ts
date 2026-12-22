import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'

import { sql } from '@payloadcms/db-postgres'
import { buildArticleSearchText } from '../src/lib/article-search-text'
import { getArticleReviewHash } from '../src/lib/article-review'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.CI !== 'true') {
  throw new Error('The PostgreSQL rebuild smoke test may run only inside GitHub Actions CI.')
}

const databaseURL = process.env.DATABASE_URL
if (process.env.NODE_ENV !== 'production') {
  throw new Error('The PostgreSQL rebuild smoke test requires NODE_ENV=production.')
}
if (!databaseURL) {
  throw new Error('DATABASE_URL is required for the isolated PostgreSQL rebuild smoke test.')
}

const parsedDatabaseURL = new URL(databaseURL)
if (!['localhost', '127.0.0.1', '::1'].includes(parsedDatabaseURL.hostname)) {
  throw new Error('Refusing to run the rebuild smoke test against a non-local database host.')
}
if (parsedDatabaseURL.username !== 'compass' || parsedDatabaseURL.port !== '5432') {
  throw new Error('Refusing to run the rebuild smoke test outside the dedicated CI PostgreSQL service account and port.')
}
if (parsedDatabaseURL.pathname !== '/compass') {
  throw new Error('Refusing to run the rebuild smoke test against a database other than compass.')
}

const marker = `COMPASS_SEARCH_INDEX_REBUILD_SMOKE_${randomUUID()}`
const fixtureCount = 105
const locales = ['ar', 'en'] as const

type FixtureRow = {
  id: number
  locale: 'ar' | 'en'
  title: string
  summary: string
  content: unknown
  search_text: string | null
  status: string
}

const runRebuildCLI = async (
  args: string[],
  expectedExitCode = 0,
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      'pnpm',
      ['exec', 'tsx', 'scripts/rebuild-search-index.ts', ...args],
      {
        env: {
          ...process.env,
          NODE_ENV: 'production',
          ...(args.includes('--apply')
            ? {
                COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE: 'true',
                COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION: 'true',
              }
            : {}),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )

    let stdout = ''
    let stderr = ''
    const timeout = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Search-index rebuild smoke CLI timed out after 120 seconds.'))
    }, 120_000)

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk
    })
    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timeout)
      if (code !== expectedExitCode) {
        reject(
          new Error(
            `Search-index rebuild CLI failed (code=${code}, signal=${signal}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
          ),
        )
        return
      }
      resolve({ stdout, stderr })
    })
  })

const runVerifierCLI = async (): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      'pnpm',
      ['exec', 'tsx', 'scripts/verify-search-index.ts'],
      {
        env: {
          ...process.env,
          NODE_ENV: 'production',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )

    let stdout = ''
    let stderr = ''
    const timeout = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Search-index verifier timed out after 120 seconds.'))
    }, 120_000)

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk
    })
    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timeout)
      if (code !== 0) {
        reject(
          new Error(
            `Search-index verifier failed (code=${code}, signal=${signal}).\nstdout:\n${stdout}\nstderr:\n${stderr}`,
          ),
        )
        return
      }
      resolve(stdout)
    })
  })

const main = async (): Promise<void> => {
  const { default: config } = await import('../src/payload.config')
  const payload = await getPayload({ config })
  let fixtureArticleIDs: number[] = []

  try {
    const created = await payload.db.drizzle.execute(sql`
      INSERT INTO public.articles (_status, published_at, created_at, updated_at)
      SELECT 'published', now(), now(), now()
      FROM generate_series(1, ${fixtureCount})
      RETURNING id
    `)
    fixtureArticleIDs = created.rows.map((row) => Number((row as { id: number }).id))

    assert.equal(fixtureArticleIDs.length, fixtureCount)
    fixtureArticleIDs.sort((left, right) => left - right)

    await payload.db.drizzle.execute(sql`
      INSERT INTO public.articles_locales (
        _locale, _parent_id, title, slug, summary, content, search_text,
        review_status, review_notes, reviewed_at, reviewed_content_hash
      )
      SELECT
        'ar'::public._locales,
        a.id,
        'إِسْتِخْدَامُ البوصلة ' || a.id::text,
        ${marker} || '_ar_' || a.id::text,
        ${marker} || '_summary_' || a.id::text,
        jsonb_build_object('root', jsonb_build_object('children', jsonb_build_array(jsonb_build_object('text', 'نص عربي ' || a.id::text)))),
        'legacy stale search value',
        'approved'::public.enum_articles_review_status,
        'smoke review note',
        now(),
        'smoke-reviewed-hash'
      FROM public.articles AS a
      WHERE a.id = ANY(ARRAY[${sql.join(fixtureArticleIDs.map((id) => sql`${id}`), sql`, `)}]::integer[])
    `)

    await payload.db.drizzle.execute(sql`
      INSERT INTO public.articles_locales (
        _locale, _parent_id, title, slug, summary, content, search_text,
        review_status, review_notes, reviewed_at, reviewed_content_hash
      )
      SELECT
        'en'::public._locales,
        a.id,
        'Compass Library Search ' || a.id::text,
        ${marker} || '_en_' || a.id::text,
        ${marker} || '_summary_' || a.id::text,
        jsonb_build_object('root', jsonb_build_object('children', jsonb_build_array(jsonb_build_object('text', 'English body ' || a.id::text)))),
        'legacy stale search value',
        'approved'::public.enum_articles_review_status,
        'smoke review note',
        now(),
        'smoke-reviewed-hash'
      FROM public.articles AS a
      WHERE a.id = ANY(ARRAY[${sql.join(fixtureArticleIDs.map((id) => sql`${id}`), sql`, `)}]::integer[])
    `)

    const draftOnly = await payload.db.drizzle.execute(sql`
      INSERT INTO public.articles (_status, created_at, updated_at)
      VALUES ('draft', now(), now())
      RETURNING id
    `)
    const draftOnlyID = Number((draftOnly.rows[0] as { id: number }).id)
    fixtureArticleIDs.push(draftOnlyID)

    await payload.db.drizzle.execute(sql`
      INSERT INTO public.articles_locales (
        _locale, _parent_id, title, slug, summary, content, search_text,
        review_status, review_notes, reviewed_content_hash
      )
      VALUES
        ('ar'::public._locales, ${draftOnlyID}, 'Draft only Arabic', ${marker} || '_draft_ar', ${marker} || '_draft_summary', '{"root":{"children":[{"text":"Draft body"}]}}'::jsonb, 'draft-only-must-stay-unchanged', 'pending'::public.enum_articles_review_status, 'draft note', 'draft-hash'),
        ('en'::public._locales, ${draftOnlyID}, 'Draft only English', ${marker} || '_draft_en', ${marker} || '_draft_summary', '{"root":{"children":[{"text":"Draft body"}]}}'::jsonb, 'draft-only-must-stay-unchanged', 'pending'::public.enum_articles_review_status, 'draft note', 'draft-hash')
    `)

    const version = await payload.db.drizzle.execute(sql`
      INSERT INTO public._articles_v (
        parent_id, version__status, version_created_at, version_updated_at,
        created_at, updated_at, latest, autosave
      )
      VALUES (${fixtureArticleIDs[0]}, 'draft', now(), now(), now(), now(), true, true)
      RETURNING id
    `)
    const versionID = Number((version.rows[0] as { id: number }).id)

    await payload.db.drizzle.execute(sql`
      INSERT INTO public._articles_v_locales (
        _locale, _parent_id, version_title, version_summary,
        version_content, version_search_text
      )
      VALUES (
        'ar'::public._locales,
        ${versionID},
        'Unpublished draft snapshot',
        'Unpublished draft summary',
        '{"root":{"children":[{"text":"Unpublished draft body"}]}}'::jsonb,
        'version-snapshot-must-stay-unchanged'
      )
    `)

    const beforeVersion = await payload.db.drizzle.execute(sql`
      SELECT to_jsonb(v) AS version, to_jsonb(vl) AS localized
      FROM public._articles_v AS v
      INNER JOIN public._articles_v_locales AS vl ON vl._parent_id = v.id
      WHERE v.parent_id = ${fixtureArticleIDs[0]}
      ORDER BY v.id, vl.id
    `)
    const beforeAudit = await payload.db.drizzle.execute(sql`SELECT count(*)::integer AS count FROM public.audit_events`)

    const reviewer = await payload.db.drizzle.execute(sql`
      SELECT id
      FROM public.staff_users
      ORDER BY id ASC
      LIMIT 1
    `)
    assert.ok(reviewer.rows[0], 'The migration-upgrade CI fixture must provide a reviewer account.')
    const reviewerID = Number((reviewer.rows[0] as { id: number }).id)

    const currentArticleDoc = await payload.findByID({
      collection: 'articles',
      id: fixtureArticleIDs[0],
      depth: 0,
      locale: 'ar',
      fallbackLocale: false,
      overrideAccess: true,
    })
    const dryRun = await runRebuildCLI([], 1)
    const dryRunLine = dryRun.stdout
      .split('\n')
      .find((line) => line.startsWith('{') && line.includes('"mode":"dry-run"'))
    assert.ok(dryRunLine, `Expected dry-run result JSON in CLI output.\n${dryRun.stdout}\n${dryRun.stderr}`)
    const dryRunResult = JSON.parse(dryRunLine) as {
      mode: string
      wouldUpdateCount: number
      results: Record<'ar' | 'en', { mismatchCount: number }>
    }
    assert.equal(dryRunResult.mode, 'dry-run')
    assert.equal(dryRunResult.results.ar.mismatchCount, fixtureCount)
    assert.equal(dryRunResult.results.en.mismatchCount, fixtureCount)
    assert.equal(dryRunResult.wouldUpdateCount, fixtureCount * locales.length)

    const unchangedAfterDryRun = await payload.db.drizzle.execute(sql`
      SELECT count(*)::integer AS count
      FROM public.articles_locales
      WHERE left(slug, length(${marker})) = ${marker} AND search_text = 'legacy stale search value'
    `)
    assert.equal((unchangedAfterDryRun.rows[0] as { count: number }).count, fixtureCount * locales.length)

    let concurrentCLI: Promise<{ stdout: string; stderr: string }> | undefined
    let beforeArticle: { article: Record<string, unknown>; localized: Record<string, unknown> } | undefined

    try {
      await payload.db.drizzle.transaction(async (tx) => {
        await tx.execute(sql`
          SELECT a.id, al.id
          FROM public.articles AS a
          INNER JOIN public.articles_locales AS al ON al._parent_id = a.id
          WHERE a.id = ${fixtureArticleIDs[0]} AND al._locale = 'ar'
          FOR UPDATE OF a, al
        `)

        concurrentCLI = runRebuildCLI(['--apply'])

        let waiting = false
        for (let attempt = 0; attempt < 300; attempt += 1) {
          const activity = await payload.db.drizzle.execute(sql`
            SELECT count(*)::integer AS count
            FROM pg_stat_activity
            WHERE datname = current_database()
              AND state = 'active'
              AND wait_event_type = 'Lock'
              AND query ILIKE '%FOR UPDATE OF a, al%'
          `)
          if (Number((activity.rows[0] as { count: number }).count) > 0) {
            waiting = true
            break
          }
          await new Promise((resolve) => setTimeout(resolve, 50))
        }

        if (!waiting) {
          throw new Error('The rebuild CLI did not reach the expected row-lock wait during the concurrency fixture.')
        }

        const concurrentContent = {
          root: {
            children: [{ text: `Concurrent body ${fixtureArticleIDs[0]}` }],
          },
        }
        const concurrentTitle = `Concurrent editorial update ${fixtureArticleIDs[0]}`
        const concurrentSummary = `${marker}_concurrent_summary`
        const concurrentReviewHash = getArticleReviewHash({
          ...(currentArticleDoc as unknown as Record<string, unknown>),
          title: concurrentTitle,
          summary: concurrentSummary,
          content: concurrentContent,
        })

        await tx.execute(sql`
          UPDATE public.articles
          SET _status = 'draft'
          WHERE id = ${fixtureArticleIDs[0]}
        `)
        await tx.execute(sql`
          UPDATE public.articles_locales
          SET
            title = ${concurrentTitle},
            summary = ${concurrentSummary},
            content = ${JSON.stringify(concurrentContent)}::jsonb,
            search_text = 'legacy stale search value',
            review_status = 'approved',
            review_notes = 'concurrent approved publication',
            reviewed_at = now(),
            reviewed_by_id = ${reviewerID},
            reviewed_content_hash = ${concurrentReviewHash}
          WHERE _parent_id = ${fixtureArticleIDs[0]} AND _locale = 'ar'
        `)
        await tx.execute(sql`
          UPDATE public.articles
          SET _status = 'published', updated_at = now()
          WHERE id = ${fixtureArticleIDs[0]}
        `)

        const snapshot = await tx.execute(sql`
          SELECT to_jsonb(a) AS article, to_jsonb(al) AS localized
          FROM public.articles AS a
          INNER JOIN public.articles_locales AS al ON al._parent_id = a.id
          WHERE a.id = ${fixtureArticleIDs[0]} AND al._locale = 'ar'
        `)
        beforeArticle = snapshot.rows[0] as { article: Record<string, unknown>; localized: Record<string, unknown> }
      })
    } catch (error) {
      await concurrentCLI?.catch(() => undefined)
      throw error
    }

    assert.ok(concurrentCLI)
    const cli = await concurrentCLI
    const resultLine = cli.stdout
      .split('\n')
      .find((line) => line.startsWith('{') && line.includes('"mode":"apply"'))
    assert.ok(resultLine, `Expected apply result JSON in CLI output.\n${cli.stdout}\n${cli.stderr}`)
    const result = JSON.parse(resultLine) as {
      success: boolean
      results: Record<'ar' | 'en', { scannedCount: number; mismatchCount: number; updatedCount: number }>
      postWriteVerification: Record<'ar' | 'en', { mismatchCount: number }>
    }

    assert.equal(result.success, true)
    assert.equal(result.results.ar.scannedCount, fixtureCount)
    assert.equal(result.results.en.scannedCount, fixtureCount)
    assert.equal(result.results.ar.updatedCount, fixtureCount)
    assert.equal(result.results.en.updatedCount, fixtureCount)
    assert.equal(result.postWriteVerification.ar.mismatchCount, 0)
    assert.equal(result.postWriteVerification.en.mismatchCount, 0)

    const verifierOutput = await runVerifierCLI()
    assert.ok(
      verifierOutput.includes('Localized article search text is consistent for Arabic and English.'),
      `Expected verifier success output.\n${verifierOutput}`,
    )

    const afterRows = await payload.db.drizzle.execute(sql`
      SELECT
        a.id,
        a._status AS status,
        al._locale AS locale,
        al.title,
        al.summary,
        al.content,
        al.search_text
      FROM public.articles AS a
      INNER JOIN public.articles_locales AS al ON al._parent_id = a.id
      WHERE left(al.slug, length(${marker})) = ${marker}
      ORDER BY a.id, al._locale
    `)
    const rows = afterRows.rows as unknown as FixtureRow[]
    assert.equal(rows.length, fixtureCount * 2 + 2)

    for (const row of rows) {
      if (row.status === 'draft') {
        assert.equal(row.search_text, 'draft-only-must-stay-unchanged')
        continue
      }

      assert.equal(
        row.search_text,
        buildArticleSearchText({
          title: row.title,
          summary: row.summary,
          content: row.content,
        }),
        `Search text mismatch for fixture article ${row.id} (${row.locale}).`,
      )
    }

    const afterArticle = await payload.db.drizzle.execute(sql`
      SELECT to_jsonb(a) AS article, to_jsonb(al) AS localized
      FROM public.articles AS a
      INNER JOIN public.articles_locales AS al ON al._parent_id = a.id
      WHERE a.id = ${fixtureArticleIDs[0]} AND al._locale = 'ar'
    `)
    assert.ok(beforeArticle)
    const beforeArticleRecord = beforeArticle
    const afterArticleRecord = afterArticle.rows[0] as { article: Record<string, unknown>; localized: Record<string, unknown> }
    assert.deepEqual(afterArticleRecord.article, beforeArticleRecord.article)
    const beforeLocalized = { ...beforeArticleRecord.localized }
    const afterLocalized = { ...afterArticleRecord.localized }
    delete beforeLocalized.search_text
    delete afterLocalized.search_text
    assert.deepEqual(afterLocalized, beforeLocalized)

    const afterVersion = await payload.db.drizzle.execute(sql`
      SELECT to_jsonb(v) AS version, to_jsonb(vl) AS localized
      FROM public._articles_v AS v
      INNER JOIN public._articles_v_locales AS vl ON vl._parent_id = v.id
      WHERE v.parent_id = ${fixtureArticleIDs[0]}
      ORDER BY v.id, vl.id
    `)
    assert.deepEqual(afterVersion.rows, beforeVersion.rows)

    const afterAudit = await payload.db.drizzle.execute(sql`SELECT count(*)::integer AS count FROM public.audit_events`)
    assert.equal(
      (afterAudit.rows[0] as { count: number }).count,
      (beforeAudit.rows[0] as { count: number }).count,
    )

    console.info(
      JSON.stringify({
        message: 'Isolated PostgreSQL search-index rebuild smoke passed.',
        publishedArticles: fixtureCount,
        dryRunMismatchCount: dryRunResult.wouldUpdateCount,
        localizedRowsUpdated: fixtureCount * locales.length,
        draftOnlyRowsPreserved: locales.length,
        versionSnapshotsPreserved: true,
        readOnlyVerifierPassed: true,
        concurrentEditorialUpdatePreserved: true,
        articleTimestampsAndReviewMetadataPreserved: true,
        auditEventsUnchanged: true,
      }),
    )
  } finally {
    try {
      if (fixtureArticleIDs.length > 0) {
        await payload.db.drizzle.execute(sql`
          DELETE FROM public.articles
          WHERE id = ANY(ARRAY[${sql.join(fixtureArticleIDs.map((id) => sql`${id}`), sql`, `)}]::integer[])
        `)
      }
    } finally {
      await payload.destroy()
    }
  }
}

await main()
