import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createBackup, parsePgConnection, restoreBackup, runCommand } from './backup-restore.js'

async function main(): Promise<void> {
  if (process.env.BACKUP_RESTORE_SMOKE !== 'YES') {
    throw new Error('Set BACKUP_RESTORE_SMOKE=YES only in the isolated CI restore drill.')
  }

  const databaseUrl = process.env.DATABASE_URL
  const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY
  if (!databaseUrl || !encryptionKey) {
    throw new Error('DATABASE_URL and BACKUP_ENCRYPTION_KEY are required.')
  }

  const targetDatabase = 'compass_backup_restore_smoke'
  const adminUrl = new URL(databaseUrl)
  adminUrl.pathname = '/postgres'
  const targetUrl = new URL(databaseUrl)
  targetUrl.pathname = `/${targetDatabase}`
  const admin = parsePgConnection(adminUrl.toString())
  const source = parsePgConnection(databaseUrl)
  const target = parsePgConnection(targetUrl.toString())
  const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'compass-backup-restore-smoke-'))
  const mediaDirectory = path.join(temporaryDirectory, 'media-source')
  const backupFile = path.join(temporaryDirectory, 'compass.backup.enc')
  const restoreRoot = path.join(temporaryDirectory, 'restored')
  const tamperedFile = path.join(temporaryDirectory, 'tampered.backup.enc')
  const protectedRoot = path.join(temporaryDirectory, 'protected-output')
  const mediaPayload = Buffer.from('synthetic-media-object-for-restore-integrity')
  let targetDatabaseCreated = false

  try {
    await runCommand('psql', [
      ...admin.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      `DROP DATABASE IF EXISTS ${targetDatabase}`,
    ], admin.env)
    await runCommand('psql', [
      ...admin.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      `CREATE DATABASE ${targetDatabase}`,
    ], admin.env)
    targetDatabaseCreated = true

    await runCommand('psql', [
      ...source.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      'DROP TABLE IF EXISTS backup_restore_smoke; CREATE TABLE backup_restore_smoke (id integer PRIMARY KEY, marker text NOT NULL); INSERT INTO backup_restore_smoke (id, marker) VALUES (1, \'restored-row\')',
    ], source.env)

    await mkdir(mediaDirectory)
    await writeFile(path.join(mediaDirectory, 'synthetic-media.bin'), mediaPayload)

    const previousBucket = process.env.S3_BUCKET
    process.env.S3_BUCKET = 'synthetic-backup-test'
    try {
      await assert.rejects(
        createBackup({
          backupEncryptionKey: encryptionKey,
          databaseUrl,
          mediaDirectory,
          migrationsDirectory: path.resolve('src/migrations'),
          outputFile: path.join(temporaryDirectory, 'must-not-create.backup.enc'),
          releaseSha: 'ci-backup-restore-smoke',
        }),
        /supports local media only/,
      )
    } finally {
      if (previousBucket === undefined) delete process.env.S3_BUCKET
      else process.env.S3_BUCKET = previousBucket
    }

    const backup = await createBackup({
      backupEncryptionKey: encryptionKey,
      databaseUrl,
      mediaDirectory,
      migrationsDirectory: path.resolve('src/migrations'),
      outputFile: backupFile,
      releaseSha: 'ci-backup-restore-smoke',
    })
    assert.equal(backup.manifest.releaseSha, 'ci-backup-restore-smoke')
    assert.equal(backup.manifest.mediaMode, 'local')
    assert.equal(backup.manifest.postgresServerVersion.split('.')[0], '18')

    const encryptedBytes = await readFile(backupFile)
    assert.equal(encryptedBytes.subarray(0, 8).toString('ascii'), 'CMPBK001')
    assert.equal(encryptedBytes.includes(mediaPayload), false)

    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile,
        confirmIsolatedTarget: false,
        restoreDatabaseUrl: targetUrl.toString(),
        restoreRoot: path.join(temporaryDirectory, 'unconfirmed-restore'),
      }),
      /RESTORE_CONFIRM_ISOLATED_TARGET=YES/,
    )
    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile,
        confirmIsolatedTarget: true,
        restoreDatabaseUrl: databaseUrl,
        restoreRoot: path.join(temporaryDirectory, 'same-database-restore'),
      }),
      /different database from DATABASE_URL/,
    )

    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "CREATE TABLE restore_sentinel (id integer PRIMARY KEY, marker text NOT NULL); INSERT INTO restore_sentinel (id, marker) VALUES (1, 'must-survive-rejected-restore')",
    ], target.env)
    const nonEmptyRestoreRoot = path.join(temporaryDirectory, 'non-empty-restore')
    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile,
        confirmIsolatedTarget: true,
        restoreDatabaseUrl: targetUrl.toString(),
        restoreRoot: nonEmptyRestoreRoot,
      }),
      /Restore target database must be empty/,
    )
    await assert.rejects(stat(nonEmptyRestoreRoot), { code: 'ENOENT' })
    const sentinelQuery = await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      'SELECT marker FROM restore_sentinel WHERE id = 1',
    ], target.env)
    assert.equal(sentinelQuery.stdout.trim(), 'must-survive-rejected-restore')
    const shellTypeRestoreRoot = path.join(temporaryDirectory, 'shell-type-restore')
    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      'DROP TABLE restore_sentinel; CREATE TYPE public.restore_sentinel_shell',
    ], target.env)
    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile,
        confirmIsolatedTarget: true,
        restoreDatabaseUrl: targetUrl.toString(),
        restoreRoot: shellTypeRestoreRoot,
      }),
      /Restore target database must be empty/,
    )
    await assert.rejects(stat(shellTypeRestoreRoot), { code: 'ENOENT' })
    const preservedShellType = await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "SELECT (NOT typisdefined)::text || ':' || typtype::text FROM pg_type WHERE typname = 'restore_sentinel_shell' AND typnamespace = 'public'::regnamespace",
    ], target.env)
    assert.equal(preservedShellType.stdout.trim(), 'true:p')
    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      'DROP TYPE public.restore_sentinel_shell',
    ], target.env)
    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "CREATE FUNCTION public.restore_sentinel_function() RETURNS integer LANGUAGE SQL IMMUTABLE AS 'SELECT 7'; CREATE TYPE public.restore_sentinel_type AS ENUM ('must-survive'); CREATE TABLE public.restore_sentinel_stats_table (marker integer, marker_text text); CREATE STATISTICS public.restore_sentinel_stats (dependencies) ON marker, marker_text FROM public.restore_sentinel_stats_table; CREATE TEXT SEARCH DICTIONARY public.restore_sentinel_dictionary (TEMPLATE = pg_catalog.simple); CREATE FUNCTION public.restore_sentinel_date_to_uuid(date) RETURNS uuid LANGUAGE SQL IMMUTABLE AS 'SELECT ''00000000-0000-0000-0000-000000000001''::uuid'; CREATE CAST (date AS uuid) WITH FUNCTION public.restore_sentinel_date_to_uuid(date); CREATE PROCEDURAL LANGUAGE restore_sentinel_language HANDLER plpgsql_call_handler",
    ], target.env)
    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile,
        confirmIsolatedTarget: true,
        restoreDatabaseUrl: targetUrl.toString(),
        restoreRoot: path.join(temporaryDirectory, 'non-empty-objects-restore'),
      }),
      /Restore target database must be empty/,
    )
    const preservedObjects = await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "SELECT public.restore_sentinel_function()::text || ':' || enum_range(NULL::public.restore_sentinel_type)::text || ':' || EXISTS (SELECT 1 FROM pg_statistic_ext WHERE stxname = 'restore_sentinel_stats')::text || ':' || EXISTS (SELECT 1 FROM pg_ts_dict WHERE dictname = 'restore_sentinel_dictionary')::text || ':' || EXISTS (SELECT 1 FROM pg_cast WHERE oid > 16383 AND castsource = 'date'::regtype AND casttarget = 'uuid'::regtype)::text || ':' || EXISTS (SELECT 1 FROM pg_language WHERE lanname = 'restore_sentinel_language' AND lanispl AND oid > 16383)::text",
    ], target.env)
    assert.equal(preservedObjects.stdout.trim(), '7:{must-survive}:true:true:true:true')
    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      'DROP FUNCTION public.restore_sentinel_function(); DROP TYPE public.restore_sentinel_type; DROP STATISTICS public.restore_sentinel_stats; DROP TABLE public.restore_sentinel_stats_table; DROP TEXT SEARCH DICTIONARY public.restore_sentinel_dictionary; DROP LANGUAGE restore_sentinel_language; DROP CAST (date AS uuid); DROP FUNCTION public.restore_sentinel_date_to_uuid(date)',
    ], target.env)
    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "CREATE FUNCTION public.restore_sentinel_event_handler() RETURNS event_trigger LANGUAGE plpgsql AS $event$ BEGIN RETURN; END $event$; CREATE EVENT TRIGGER restore_sentinel_event_trigger ON ddl_command_start EXECUTE FUNCTION public.restore_sentinel_event_handler(); ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO PUBLIC; CREATE PUBLICATION restore_sentinel_publication; CREATE FOREIGN DATA WRAPPER restore_sentinel_fdw; CREATE SERVER restore_sentinel_server FOREIGN DATA WRAPPER restore_sentinel_fdw; SELECT lo_create(424242)",
    ], target.env)
    const nonEmptyCatalogRestoreRoot = path.join(temporaryDirectory, 'non-empty-catalog-objects-restore')
    await assert.rejects(restoreBackup({ backupEncryptionKey: encryptionKey, backupFile, confirmIsolatedTarget: true, restoreDatabaseUrl: targetUrl.toString(), restoreRoot: nonEmptyCatalogRestoreRoot }), /Restore target database must be empty/)
    await assert.rejects(stat(nonEmptyCatalogRestoreRoot), { code: 'ENOENT' })
    const preservedCatalogObjects = await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "SELECT (SELECT count(*) FROM pg_event_trigger WHERE evtname = 'restore_sentinel_event_trigger')::text || ':' || (SELECT count(*) FROM pg_default_acl WHERE defaclnamespace = 'public'::regnamespace AND defaclobjtype = 'r')::text || ':' || (SELECT count(*) FROM pg_publication WHERE pubname = 'restore_sentinel_publication')::text || ':' || (SELECT count(*) FROM pg_foreign_data_wrapper WHERE fdwname = 'restore_sentinel_fdw')::text || ':' || (SELECT count(*) FROM pg_foreign_server WHERE srvname = 'restore_sentinel_server')::text || ':' || (SELECT count(*) FROM pg_largeobject_metadata WHERE oid = 424242)::text",
    ], target.env)
    assert.equal(preservedCatalogObjects.stdout.trim(), '1:1:1:1:1:1')
    await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      "DROP EVENT TRIGGER restore_sentinel_event_trigger; DROP FUNCTION public.restore_sentinel_event_handler(); ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM PUBLIC; DROP PUBLICATION restore_sentinel_publication; DROP SERVER restore_sentinel_server; DROP FOREIGN DATA WRAPPER restore_sentinel_fdw; SELECT lo_unlink(424242)",
    ], target.env)

    const restored = await restoreBackup({
      backupEncryptionKey: encryptionKey,
      backupFile,
      confirmIsolatedTarget: true,
      restoreDatabaseUrl: targetUrl.toString(),
      restoreRoot,
    })
    assert.equal(restored.manifest.releaseSha, 'ci-backup-restore-smoke')

    const restoredRows = await runCommand('psql', [
      ...target.args,
      '--no-psqlrc',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      'SELECT marker FROM backup_restore_smoke WHERE id = 1',
    ], target.env)
    assert.equal(restoredRows.stdout.trim(), 'restored-row')
    assert.deepEqual(await readFile(path.join(restoreRoot, 'media', 'synthetic-media.bin')), mediaPayload)
    await stat(path.join(restoreRoot, 'manifest.json'))

    const tampered = Buffer.from(encryptedBytes)
    tampered[tampered.length - 1] ^= 1
    await writeFile(tamperedFile, tampered)
    const tamperedRoot = path.join(temporaryDirectory, 'tampered-restore')
    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile: tamperedFile,
        confirmIsolatedTarget: true,
        restoreDatabaseUrl: targetUrl.toString(),
        restoreRoot: tamperedRoot,
      }),
    )
    await assert.rejects(stat(tamperedRoot), { code: 'ENOENT' })

    await mkdir(protectedRoot)
    const sentinelPath = path.join(protectedRoot, 'keep.txt')
    await writeFile(sentinelPath, 'existing-data-must-not-be-deleted')
    await assert.rejects(
      restoreBackup({
        backupEncryptionKey: encryptionKey,
        backupFile,
        confirmIsolatedTarget: true,
        restoreDatabaseUrl: targetUrl.toString(),
        restoreRoot: protectedRoot,
      }),
      /Restore output already exists/,
    )
    assert.equal(await readFile(sentinelPath, 'utf8'), 'existing-data-must-not-be-deleted')

    process.stdout.write(
      'Backup/restore smoke passed: encrypted PostgreSQL dump, media archive, manifest integrity, isolated restore, tamper rejection, non-empty catalog rejection, and non-destructive output guard.\n',
    )
  } finally {
    if (targetDatabaseCreated) {
      await runCommand('psql', [
        ...admin.args,
        '--no-psqlrc',
        '--set',
        'ON_ERROR_STOP=1',
        '--command',
        `DROP DATABASE IF EXISTS ${targetDatabase}`,
      ], admin.env).catch(() => undefined)
    }
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Backup restore smoke failed.'}\n`)
  process.exitCode = 1
})
