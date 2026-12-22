import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'

import { decryptBackupFile, encryptBackupFile } from '../src/lib/backup-envelope.js'

type FileDigest = { bytes: number; sha256: string }

export type BackupManifest = {
  createdAt: string
  databaseDumpFormat: 'custom'
  environmentReferences: string[]
  files: {
    databaseDump: FileDigest
    mediaArchive: FileDigest
    migrationsArchive: FileDigest
  }
  formatVersion: 1
  mediaMode: 'local'
  pgDumpVersion: string
  postgresServerVersion: string
  releaseSha: string
}

export type PgConnection = {
  args: string[]
  env: NodeJS.ProcessEnv
}

type CommandResult = { stderr: string; stdout: string }

function requiredEnv(name: string, value = process.env[name]): string {
  if (!value) throw new Error(`${name} is required.`)
  return value
}

export function parsePgConnection(databaseUrl: string): PgConnection {
  const url = new URL(databaseUrl)
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('Database URL must use the postgres or postgresql protocol.')
  }

  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!url.hostname || !database) {
    throw new Error('Database URL must include a host and database name.')
  }

  const env: NodeJS.ProcessEnv = { ...process.env }
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password)

  const pgOptions: Record<string, string> = {
    sslmode: 'PGSSLMODE',
    sslrootcert: 'PGSSLROOTCERT',
    sslcert: 'PGSSLCERT',
    sslkey: 'PGSSLKEY',
    connect_timeout: 'PGCONNECT_TIMEOUT',
    application_name: 'PGAPPNAME',
  }
  for (const [parameter, variable] of Object.entries(pgOptions)) {
    const value = url.searchParams.get(parameter)
    if (value) env[variable] = value
  }

  return {
    args: [
      '--host',
      url.hostname,
      '--port',
      url.port || '5432',
      '--username',
      decodeURIComponent(url.username),
      '--dbname',
      database,
    ],
    env,
  }
}

export function runCommand(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []

    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('error', (error) => reject(new Error(`Unable to start ${command}: ${error.message}`)))
    child.on('close', (code) => {
      const result = {
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      }
      if (code !== 0) {
        reject(new Error(`${command} exited with code ${code}: ${result.stderr.slice(-3000)}`))
        return
      }
      resolve(result)
    })
  })
}

async function inspectCommandLines(
  command: string,
  args: string[],
  inspect: (line: string) => void,
): Promise<number> {
  const child = spawn(command, args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
  const stderr: Buffer[] = []
  let lineCount = 0
  let inspectionError: unknown

  child.stderr.on('data', (chunk: Buffer) => {
    if (Buffer.concat(stderr).length < 4096) stderr.push(chunk)
  })

  const closePromise = new Promise<number | null>((resolve, reject) => {
    child.on('error', (error) => reject(new Error(`Unable to start ${command}: ${error.message}`)))
    child.on('close', resolve)
  })

  for await (const line of createInterface({ input: child.stdout })) {
    if (inspectionError) continue
    lineCount += 1
    try {
      inspect(line)
    } catch (error) {
      inspectionError = error
      child.kill()
    }
  }

  const code = await closePromise
  if (inspectionError) throw inspectionError
  if (code !== 0) {
    throw new Error(`${command} exited with code ${code}: ${Buffer.concat(stderr).toString('utf8').slice(-3000)}`)
  }
  return lineCount
}

async function digestFile(filePath: string): Promise<FileDigest> {
  const hash = createHash('sha256')
  let bytes = 0

  for await (const chunk of createReadStream(filePath)) {
    const buffer = chunk as Buffer
    bytes += buffer.length
    hash.update(buffer)
  }

  return { bytes, sha256: hash.digest('hex') }
}

async function requireDirectory(sourceDirectory: string, variableName: string): Promise<void> {
  const info = await lstat(sourceDirectory).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`${variableName} must point to an existing directory; create an empty directory if there are no files to back up.`)
    }
    throw error
  })
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`${variableName} must point to a regular directory.`)
  }
}

async function archiveDirectory(sourceDirectory: string, archivePath: string): Promise<void> {
  let directory = sourceDirectory
  let temporaryEmptyDirectory: string | undefined

  try {
    const info = await lstat(sourceDirectory)
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`Backup source is not a regular directory: ${sourceDirectory}`)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    temporaryEmptyDirectory = await mkdtemp(path.join(tmpdir(), 'compass-empty-backup-source-'))
    directory = temporaryEmptyDirectory
  }

  try {
    await runCommand('tar', ['-czf', archivePath, '-C', directory, '.'])
    await validateArchiveEntries(archivePath)
  } finally {
    if (temporaryEmptyDirectory) {
      await rm(temporaryEmptyDirectory, { recursive: true, force: true })
    }
  }
}

async function getReleaseSha(): Promise<string> {
  if (process.env.RELEASE_SHA) return process.env.RELEASE_SHA
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA

  const result = await runCommand('git', ['rev-parse', 'HEAD'])
  const sha = result.stdout.trim()
  if (!/^[0-9a-f]{40}$/i.test(sha)) {
    throw new Error('Unable to determine the release commit. Set RELEASE_SHA explicitly.')
  }
  return sha
}

function assertLocalStorageOnly(): void {
  const s3Variables = [
    'S3_BUCKET',
    'S3_REGION',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'S3_ENDPOINT',
  ]
  const configured = s3Variables.filter((name) => Boolean(process.env[name]))
  if (configured.length > 0) {
    throw new Error(
      'This backup command supports local media only. S3 configuration is present; refusing to create an incomplete backup.',
    )
  }
}

function databaseIdentity(databaseUrl: string): string {
  const url = new URL(databaseUrl)
  return [
    url.protocol,
    url.hostname.toLowerCase(),
    url.port || '5432',
    decodeURIComponent(url.pathname.replace(/^\//, '')),
  ].join('|')
}

async function ensureDirectoryDoesNotExist(directory: string): Promise<void> {
  try {
    await stat(directory)
    throw new Error(`Restore output already exists: ${directory}`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function validateArchiveEntries(archivePath: string, allowed?: Set<string>): Promise<void> {
  const entries = await inspectCommandLines('tar', ['-tzf', archivePath], (entry) => {
    const normalized = path.posix.normalize(entry.trim())
    if (
      !entry ||
      path.posix.isAbsolute(entry) ||
      normalized === '..' ||
      normalized.startsWith('../') ||
      entry.includes('\\') ||
      (allowed !== undefined && !allowed.has(normalized))
    ) {
      throw new Error(`Backup archive contains an unexpected path: ${entry}`)
    }
  })

  if (entries === 0) throw new Error('Backup archive is empty.')

  await inspectCommandLines('tar', ['-tvzf', archivePath], (line) => {
    if (line && !['-', 'd'].includes(line[0] ?? '')) {
      throw new Error('Backup archive contains a non-regular or link entry, which is not permitted.')
    }
  })
}

async function assertDatabaseIsEmpty(connection: PgConnection): Promise<void> {
  const result = await runCommand('psql', [
    ...connection.args,
    '--no-psqlrc',
    '--tuples-only',
    '--no-align',
    '--set',
    'ON_ERROR_STOP=1',
    '--command',
    `WITH required_catalogs(relname) AS (
      VALUES
        ('pg_class'), ('pg_namespace'), ('pg_proc'), ('pg_type'), ('pg_extension'),
        ('pg_operator'), ('pg_opclass'), ('pg_opfamily'), ('pg_conversion'),
        ('pg_collation'), ('pg_statistic_ext'), ('pg_ts_config'), ('pg_ts_dict'),
        ('pg_ts_parser'), ('pg_ts_template'), ('pg_event_trigger'), ('pg_default_acl'),
        ('pg_publication'), ('pg_foreign_data_wrapper'), ('pg_foreign_server'),
        ('pg_largeobject_metadata'), ('pg_transform'), ('pg_am'), ('pg_subscription'),
        ('pg_cast'), ('pg_language')
    ),
    missing_catalogs AS (
      SELECT relname FROM required_catalogs
      WHERE NOT has_table_privilege(current_user, format('pg_catalog.%I', relname), 'SELECT')
    )
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM missing_catalogs) THEN 'insufficient-privileges'
      WHEN
        EXISTS (SELECT 1 FROM pg_class AS relation JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema') AND namespace.nspname NOT LIKE 'pg_toast%')
        OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public') AND nspname NOT LIKE 'pg_toast%')
        OR EXISTS (SELECT 1 FROM pg_proc AS p JOIN pg_namespace AS namespace ON namespace.oid = p.pronamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_type AS t JOIN pg_namespace AS namespace ON namespace.oid = t.typnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema') AND (t.typtype IN ('b', 'c', 'd', 'e', 'r', 'm') OR NOT t.typisdefined))
        OR EXISTS (SELECT 1 FROM pg_extension AS e JOIN pg_namespace AS namespace ON namespace.oid = e.extnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_operator AS o JOIN pg_namespace AS namespace ON namespace.oid = o.oprnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_opclass AS oc JOIN pg_namespace AS namespace ON namespace.oid = oc.opcnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_opfamily AS ofam JOIN pg_namespace AS namespace ON namespace.oid = ofam.opfnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_conversion AS conv JOIN pg_namespace AS namespace ON namespace.oid = conv.connamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_collation AS coll JOIN pg_namespace AS namespace ON namespace.oid = coll.collnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_statistic_ext AS statistics JOIN pg_namespace AS namespace ON namespace.oid = statistics.stxnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_ts_config AS config JOIN pg_namespace AS namespace ON namespace.oid = config.cfgnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_ts_dict AS dictionary JOIN pg_namespace AS namespace ON namespace.oid = dictionary.dictnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_ts_parser AS parser JOIN pg_namespace AS namespace ON namespace.oid = parser.prsnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_ts_template AS template JOIN pg_namespace AS namespace ON namespace.oid = template.tmplnamespace WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema'))
        OR EXISTS (SELECT 1 FROM pg_event_trigger)
        OR EXISTS (SELECT 1 FROM pg_default_acl)
        OR EXISTS (SELECT 1 FROM pg_publication)
        OR EXISTS (SELECT 1 FROM pg_foreign_data_wrapper)
        OR EXISTS (SELECT 1 FROM pg_foreign_server)
        OR EXISTS (SELECT 1 FROM pg_largeobject_metadata)
        OR EXISTS (SELECT 1 FROM pg_transform)
        OR EXISTS (SELECT 1 FROM pg_am WHERE amname NOT IN ('heap', 'btree', 'hash', 'gist', 'gin', 'spgist', 'brin'))
        OR EXISTS (SELECT 1 FROM pg_subscription WHERE subdbid = (SELECT oid FROM pg_database WHERE datname = current_database()))
        OR EXISTS (SELECT 1 FROM pg_cast WHERE oid > 16383)
        OR EXISTS (SELECT 1 FROM pg_language WHERE lanispl AND oid > 16383)
      THEN 'not-empty' ELSE 'empty' END`,
  ], connection.env)

  const state = result.stdout.trim()
  if (state === 'insufficient-privileges') {
    throw new Error('Restore target database user must have SELECT on the PostgreSQL catalogs used by the emptiness check; refusing to assume the target is empty.')
  }
  if (state !== 'empty') {
    throw new Error('Restore target database must be empty; refusing to merge backup data into an existing database.')
  }
}

async function verifyDigest(filePath: string, expected: FileDigest): Promise<void> {
  const actual = await digestFile(filePath)
  if (actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
    throw new Error(`Backup integrity check failed for ${path.basename(filePath)}.`)
  }
}

export async function createBackup(options: {
  backupEncryptionKey: string
  databaseUrl: string
  mediaDirectory: string
  migrationsDirectory: string
  outputFile: string
  releaseSha?: string
}): Promise<{ bytes: number; manifest: BackupManifest; outputFile: string }> {
  assertLocalStorageOnly()

  const temporaryRoot = process.env.BACKUP_TMP_DIR || tmpdir()
  const temporaryDirectory = await mkdtemp(path.join(temporaryRoot, 'compass-backup-'))
  const databaseDump = path.join(temporaryDirectory, 'database.dump')
  const mediaArchive = path.join(temporaryDirectory, 'media.tar.gz')
  const migrationsArchive = path.join(temporaryDirectory, 'migrations.tar.gz')
  const bundleDirectory = path.join(temporaryDirectory, 'bundle')
  const bundleArchive = path.join(temporaryDirectory, 'bundle.tar.gz')

  try {
    await mkdir(bundleDirectory)
    await requireDirectory(options.mediaDirectory, 'MEDIA_DIR')
    const connection = parsePgConnection(options.databaseUrl)
    const [dumpVersionResult, serverVersionResult] = await Promise.all([
      runCommand('pg_dump', ['--version']),
      runCommand('psql', [...connection.args, '--no-psqlrc', '--tuples-only', '--no-align', '--command', 'SHOW server_version'], connection.env),
    ])
    const pgDumpVersion = dumpVersionResult.stdout.trim()
    const clientMajor = Number(pgDumpVersion.match(/PostgreSQL\) (\d+)/)?.[1])
    const postgresServerVersion = serverVersionResult.stdout.trim()
    const serverMajor = Number(postgresServerVersion.split('.')[0])
    if (!clientMajor || !serverMajor || clientMajor < serverMajor) {
      throw new Error(`pg_dump must be the same major version as or newer than PostgreSQL ${postgresServerVersion}.`)
    }

    await runCommand('pg_dump', [
      ...connection.args,
      '--format=custom',
      '--no-owner',
      '--no-acl',
      '--file',
      databaseDump,
    ], connection.env)

    await archiveDirectory(options.mediaDirectory, mediaArchive)
    await archiveDirectory(options.migrationsDirectory, migrationsArchive)

    const manifest: BackupManifest = {
      createdAt: new Date().toISOString(),
      databaseDumpFormat: 'custom',
      environmentReferences: [
        'DATABASE_URL',
        'PAYLOAD_SECRET',
        'CRON_SECRET',
        'BACKUP_ENCRYPTION_KEY',
      ],
      files: {
        databaseDump: await digestFile(databaseDump),
        mediaArchive: await digestFile(mediaArchive),
        migrationsArchive: await digestFile(migrationsArchive),
      },
      formatVersion: 1,
      mediaMode: 'local',
      pgDumpVersion,
      postgresServerVersion,
      releaseSha: options.releaseSha ?? (await getReleaseSha()),
    }

    await writeFile(path.join(bundleDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2), {
      flag: 'wx',
      mode: 0o600,
    })
    await Promise.all([
      rename(databaseDump, path.join(bundleDirectory, 'database.dump')),
      rename(mediaArchive, path.join(bundleDirectory, 'media.tar.gz')),
      rename(migrationsArchive, path.join(bundleDirectory, 'migrations.tar.gz')),
    ])
    await runCommand('tar', [
      '-czf',
      bundleArchive,
      '-C',
      bundleDirectory,
      'manifest.json',
      'database.dump',
      'media.tar.gz',
      'migrations.tar.gz',
    ])

    await mkdir(path.dirname(path.resolve(options.outputFile)), { recursive: true })
    await encryptBackupFile(bundleArchive, options.outputFile, options.backupEncryptionKey)
    const outputStats = await stat(options.outputFile)

    return { bytes: outputStats.size, manifest, outputFile: options.outputFile }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

export async function restoreBackup(options: {
  backupEncryptionKey: string
  backupFile: string
  confirmIsolatedTarget: boolean
  restoreDatabaseUrl: string
  restoreRoot: string
}): Promise<{ manifest: BackupManifest; restoreRoot: string }> {
  if (!options.confirmIsolatedTarget) {
    throw new Error('Set RESTORE_CONFIRM_ISOLATED_TARGET=YES only for a disposable isolated database.')
  }
  if (
    process.env.DATABASE_URL &&
    databaseIdentity(options.restoreDatabaseUrl) === databaseIdentity(process.env.DATABASE_URL)
  ) {
    throw new Error('Restore target must be a different database from DATABASE_URL.')
  }

  const temporaryRoot = process.env.BACKUP_TMP_DIR || tmpdir()
  const temporaryDirectory = await mkdtemp(path.join(temporaryRoot, 'compass-restore-'))
  const bundleArchive = path.join(temporaryDirectory, 'bundle.tar.gz')
  const extractedBundle = path.join(temporaryDirectory, 'bundle')
  const outputRoot = path.resolve(options.restoreRoot)

  let restoreRootCreated = false

  try {
    await decryptBackupFile(options.backupFile, bundleArchive, options.backupEncryptionKey)
    await validateArchiveEntries(
      bundleArchive,
      new Set(['manifest.json', 'database.dump', 'media.tar.gz', 'migrations.tar.gz']),
    )
    await mkdir(extractedBundle)
    await runCommand('tar', [
      '-xzf',
      bundleArchive,
      '-C',
      extractedBundle,
      '--no-same-owner',
      '--no-same-permissions',
    ])

    const manifest = JSON.parse(
      await readFile(path.join(extractedBundle, 'manifest.json'), 'utf8'),
    ) as BackupManifest
    if (manifest.formatVersion !== 1 || manifest.mediaMode !== 'local') {
      throw new Error('Unsupported backup manifest or media storage mode.')
    }

    const databaseDump = path.join(extractedBundle, 'database.dump')
    const mediaArchive = path.join(extractedBundle, 'media.tar.gz')
    const migrationsArchive = path.join(extractedBundle, 'migrations.tar.gz')
    await Promise.all([
      verifyDigest(databaseDump, manifest.files.databaseDump),
      verifyDigest(mediaArchive, manifest.files.mediaArchive),
      verifyDigest(migrationsArchive, manifest.files.migrationsArchive),
    ])
    await validateArchiveEntries(mediaArchive)
    await validateArchiveEntries(migrationsArchive)

    const connection = parsePgConnection(options.restoreDatabaseUrl)
    await ensureDirectoryDoesNotExist(outputRoot)
    await assertDatabaseIsEmpty(connection)

    await mkdir(path.dirname(outputRoot), { recursive: true })
    await mkdir(outputRoot)
    restoreRootCreated = true
    await mkdir(path.join(outputRoot, 'media'))
    await mkdir(path.join(outputRoot, 'migrations'))

    await Promise.all([
      runCommand('tar', [
        '-xzf',
        mediaArchive,
        '-C',
        path.join(outputRoot, 'media'),
        '--no-same-owner',
        '--no-same-permissions',
      ]),
      runCommand('tar', [
        '-xzf',
        migrationsArchive,
        '-C',
        path.join(outputRoot, 'migrations'),
        '--no-same-owner',
        '--no-same-permissions',
      ]),
    ])

    await writeFile(path.join(outputRoot, 'manifest.json'), JSON.stringify(manifest, null, 2), {
      flag: 'wx',
      mode: 0o600,
    })

    await runCommand('pg_restore', [
      ...connection.args,
      '--no-owner',
      '--no-acl',
      '--exit-on-error',
      '--single-transaction',
      databaseDump,
    ], connection.env)

    return { manifest, restoreRoot: outputRoot }
  } catch (error) {
    if (restoreRootCreated) await rm(outputRoot, { recursive: true, force: true })
    throw error
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const mode = process.argv[2]
  const backupEncryptionKey = requiredEnv('BACKUP_ENCRYPTION_KEY')

  if (mode === 'backup') {
    const result = await createBackup({
      backupEncryptionKey,
      databaseUrl: requiredEnv('DATABASE_URL'),
      mediaDirectory: path.resolve(process.env.MEDIA_DIR ?? 'media'),
      migrationsDirectory: path.resolve(process.env.MIGRATIONS_DIR ?? 'src/migrations'),
      outputFile: path.resolve(requiredEnv('BACKUP_OUTPUT')),
    })
    process.stdout.write(
      `Encrypted backup created: ${result.outputFile} (${result.bytes} bytes), release ${result.manifest.releaseSha}.\n`,
    )
    return
  }

  if (mode === 'restore') {
    const result = await restoreBackup({
      backupEncryptionKey,
      backupFile: path.resolve(requiredEnv('BACKUP_FILE')),
      confirmIsolatedTarget: process.env.RESTORE_CONFIRM_ISOLATED_TARGET === 'YES',
      restoreDatabaseUrl: requiredEnv('RESTORE_DATABASE_URL'),
      restoreRoot: path.resolve(requiredEnv('RESTORE_ROOT')),
    })
    process.stdout.write(
      `Backup restored to isolated target ${result.restoreRoot}, release ${result.manifest.releaseSha}. Run application checks before any cutover.\n`,
    )
    return
  }

  throw new Error('Usage: tsx scripts/backup-restore.ts <backup|restore>')
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Backup operation failed.'}\n`)
    process.exitCode = 1
  })
}
