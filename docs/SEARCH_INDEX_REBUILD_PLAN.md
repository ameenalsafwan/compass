# Search Index Rebuild and Repair Plan

## Purpose

Define a deterministic, repeatable way to rebuild the localized keyword-search field without changing editorial content, review decisions, publication dates, document timestamps, or version history.

The read-only verifier and guarded rebuild command are implemented but have not yet been executed. The rebuild defaults to dry-run; writes require explicit environment gates. No production backfill is authorized by this document.

## Confirmed application behavior

- The public Arabic and English search routes query the `articles` collection, require `_status = published`, select their own locale, and explicitly disable locale fallback.
- `searchText` is a localized field. `Articles.beforeChange` derives it from the effective article title, summary, and Lexical body using `buildArticleSearchText`.
- The collection enables versions and drafts, including autosave and scheduled publishing.
- The PostgreSQL schema stores live article data in `articles` and localized fields in `articles_locales`. Version history is separate in `_articles_v` and `_articles_v_locales`; the versioned localized search field is `version_search_text`.
- Therefore, updating a document through the ordinary Local API is not a neutral field repair: it enters collection lifecycle behavior and, depending on the draft option, can write live data and/or create another version. A rebuild must not casually use `payload.update` as a field-only shortcut.

## Scope of the public search index

The rebuild target is the live localized search value for published articles only:

- Include one row for each existing published article locale (`ar` and `en`) that has its own localized source content.
- Derive the value from that same locale with fallback disabled.
- Exclude draft-only documents from the public index.
- For an already-published article with a newer unpublished draft, rebuild only the published live row. Do not rewrite the draft/version snapshot or erase the editor's in-progress work.
- Do not rewrite historical rows in `_articles_v_locales`. They are editorial/version history, not the public search index. When a draft is later published, verify that the normal publish operation recalculates the live `searchText` from the content being published.

## Required implementation design

1. **Inventory and dry run**
   - Read the published live article records separately for `ar` and `en`, with `fallbackLocale: false` and explicit live-document selection (`draft: false`).
   - Recompute the canonical text using the exact production `buildArticleSearchText` function.
   - Report counts by locale, missing locale rows, mismatches, and a bounded sample of document IDs only. Never print article content.
   - Keep this phase read-only and repeatable.

2. **Supported database write path**
   - The exact `@payloadcms/db-postgres@3.97.0` source was inspected: it exposes Drizzle on `payload.db.drizzle`, and exports Drizzle's parameterized `sql` tag. The rebuild script uses this supported adapter surface rather than a transitive `pg` dependency.
   - Prefer a narrowly scoped, parameterized SQL update of only `articles_locales.search_text`, joined to `articles` and restricted to `_status = 'published'` plus the exact locale and parent ID.
   - Do not update `articles.updated_at`, `articles.created_at`, review columns, publication status, relation rows, audit events, or any `_articles_v*` table.
   - The implemented script locks both the parent article and localized row with `FOR UPDATE` in each write batch, then recomputes the value from the locked database content and updates only `articles_locales.search_text` in the same transaction. Dry-run batches do not acquire row locks. If this cannot be guaranteed, require a controlled maintenance window rather than silently racing editors.
   - Do not rely on undocumented adapter internals or a transitive `pg` dependency. The implementation uses the documented Drizzle surface and parameterized SQL.

3. **Safety controls**
   - Require an explicit apply flag; default to dry-run.
   - Refuse to run against production unless a separately approved operational procedure is in place.
   - Capture pre-run counts and a bounded list of target IDs; do not export source content.
   - Process in bounded batches, use parameterized values, and make reruns idempotent.
   - Record changed-row counts per locale and fail if rows unexpectedly disappear or the affected set differs from the dry-run plan.
   - Provide a post-run read-only verification using the same canonical function.
   - Both maintenance commands must require `NODE_ENV=production` before calling `getPayload`. The Payload configuration enables schema push outside production, so even a read-only verifier must not initialize Payload against a development/test database.

4. **Lifecycle tests before enabling repair**
   - Published article with Arabic and English locales.
   - Published article with a newer unpublished draft: the rebuild changes only live locale search text and leaves draft version rows byte-for-byte unchanged.
   - Draft-only article: excluded from public index and from the published rebuild.
   - Publishing a previously saved draft: live localized search text is recalculated from the newly published content.
   - Unpublishing and deleting: public search stops returning the article.
   - Concurrent editorial update during rebuild: stale derived text must not overwrite the newer content.
   - Review status, reviewed hash, reviewer identity/time, `publishedAt`, `updatedAt`, and audit-event counts remain unchanged by the repair itself.

## Current implementation checkpoint

- `pnpm search:index:verify` is a read-only drift detector. It now refuses to initialize Payload unless `NODE_ENV=production`, and rejects all command-line arguments.
- `pnpm search:index:rebuild` defaults to dry-run. The command refuses to initialize Payload unless `NODE_ENV=production`, preventing the project's non-production schema-push configuration from running during maintenance. To write, both `--apply`, `COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE=true`, and `COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION=true` are required.
- The rebuild processes published live locale rows in batches of 100, locks the article and locale rows during writes, changes only `articles_locales.search_text`, and runs a post-write verification. It does not write version tables or invoke collection hooks.
- `src/lib/search-index-rebuild-guards.ts` refuses non-production initialization before `getPayload` is called. Unit tests cover both maintenance commands, unsupported arguments, and the independent write gates.
- The verifier explicitly selects live documents (`draft: false`) and published articles only, matching the public search index boundary.
- It checks Arabic and English independently with locale fallback disabled.
- No backfill, database write, migration, or production data change has been performed. Neither maintenance command has been run.
- CI, typecheck, build, and database integration tests remain pending the consolidated validation window.

## Operator invocation

Run the read-only verification only in the production runtime context:

```sh
NODE_ENV=production pnpm search:index:verify
```

The scan-only rebuild dry-run is also restricted to production runtime context:

```sh
NODE_ENV=production pnpm search:index:rebuild
```

A dry-run that finds mismatches reports the counts and exits non-zero so automation cannot mistake index drift for a clean verification.

The write path is intentionally harder to invoke and must be used only after the isolated PostgreSQL lifecycle/concurrency suite passes and the maintenance window is approved:

```sh
NODE_ENV=production COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE=true COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION=true pnpm search:index:rebuild --apply
```

Never copy production credentials into a local or shared test environment. The write flags are not authorization to run against production until the operational exit criteria above have been met.

## Exit criteria

The rebuild command is not ready for production use until dry-run and apply paths are tested against an isolated PostgreSQL database, the lifecycle and concurrency cases above pass, and a post-run verification proves that all published localized live rows match the canonical derived text.


## Automated isolated PostgreSQL smoke test

`pnpm exec tsx scripts/search-index-rebuild-postgres-smoke.ts` is part of Application CI after the migration-upgrade step. It refuses to run outside GitHub Actions CI, and also refuses any non-loopback database host, non-`compass` database/user, or non-5432 service port, creates 105 published articles in both locales to cross the 100-row batch boundary, adds a draft-only article and a newer draft version, first invokes the default dry-run without write gates, expects drift to be reported without changing any row, then invokes the actual apply CLI with both explicit write gates against the disposable CI database, and finally runs the independent read-only verifier CLI in a separate process to confirm the Local API view matches the rebuilt live index. It verifies canonical localized values, keyset pagination, draft exclusion, a concurrent, approved publication update while the rebuild is blocked on row locks, unchanged article timestamps/review metadata after that edit, unchanged version snapshots, and unchanged audit-event count. The test cleans up its uniquely marked fixture articles in a `finally` block. It has been added but not yet executed; its first CI result must be reviewed before considering the rebuild tool validated.
