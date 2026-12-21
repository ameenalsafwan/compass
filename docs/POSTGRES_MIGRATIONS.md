# PostgreSQL migrations

## Baseline

The initial Payload/PostgreSQL schema migration is `src/migrations/20261221_070140_initial.ts`, with its Drizzle snapshot in the matching `.json` file and registration in `src/migrations/index.ts`. It was generated with Payload 3.97.0 using `pnpm payload migrate:create initial` against a fresh PostgreSQL 18 CI database while `NODE_ENV=production` disabled schema push.

The generated baseline contains 23 tables, 13 enums, 27 foreign-key constraints, and 85 indexes. It creates the Payload collections, localized/version tables, relationships, jobs, preferences, locks, and migration history table. The migration is schema-only; it does not seed or transform production records.

No additional PostgreSQL extension is currently required by the application schema; the generated baseline contains no `CREATE EXTENSION` statement. If a future schema change introduces an extension-dependent field or type, provision that extension explicitly in a reviewed migration and in the target database before applying dependent migrations.

A second migration, `20261221_071502_articles_status_published_at_index`, adds compound indexes on article publication status/date and the corresponding version fields. The index supports the public article listing pattern that filters `_status = published` and sorts by `publishedAt`.

The adapter uses an explicit `migrationDir` at `src/migrations`. Schema push is enabled only outside production; production always uses `push: false`.

## Development workflow

- Keep the normal development database isolated and use Payload's schema push for local iteration.
- Do not mix development push mode and migrations against the same database. Payload records development pushes as batch `-1`; a migration run can warn that it is about to reconcile a pushed schema.
- To validate migrations, use a disposable empty PostgreSQL database and run commands with `NODE_ENV=production`, the required production environment values, and schema push disabled.
- Create future migrations only after the corresponding Payload config change is complete. Review both the generated TypeScript SQL and its JSON snapshot before committing them.

## CI and deployment

- `pnpm db:migrate` applies pending migrations; `pnpm db:migrate:status` reports migration state.
- Application CI runs `db:migration-upgrade:verify` on a fresh PostgreSQL service: it applies the initial migration, creates a real administrator record, applies the subsequent index migration, and verifies the same administrator record still exists. It then reports the migration status before type checking, unit tests, and the production build.
- Browser smoke applies all committed migrations and creates its isolated administrator with production schema push disabled before launching the E2E development server.
- In deployment, run `pnpm db:migrate` once against the target database before deploying code that depends on the new schema. Do not run migration commands concurrently from multiple replicas. A migration failure must stop the release.
- Take and verify a database backup before applying migrations to a production database. Keep the backup, migration files, and release commit linked as one recovery point.

## Rollback and data preservation

The generated initial migration's `down` function is destructive: it drops the Payload schema, including application and internal tables. Never use `migrate:down` as a routine production rollback. Prefer a forward-only corrective migration. For recovery, restore a verified backup into an isolated database, validate the restored application and data, and only then follow the approved recovery procedure.

The initial migration and subsequent index migration are generated from the production-mode schema. The upgrade test creates an administrator between the two migrations and checks that the same email record remains after the second migration. This exercises a real schema upgrade without deleting existing content.
