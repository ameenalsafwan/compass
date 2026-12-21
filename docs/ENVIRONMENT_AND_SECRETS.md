# Environment and secret lifecycle — COMPASS

- Status: implementation inventory and operating requirements; not a deployment-specific secret-manager design.
- Date: 2026-12-20.
- Scope: variables currently read by the application, Docker Compose, and the initial administrator bootstrap script.
- Related work: issue #33; `.env.example`; `docker-compose.yml`; `src/payload.config.ts`; `scripts/bootstrap-admin.ts`.

## 1. Environment separation

COMPASS must use independent configuration and credentials for development, automated tests, staging, and production.

| Environment | Data and credentials | Required handling |
|---|---|---|
| Development | Local-only database, local Payload secret, disposable staff credentials, optional local media storage | Values may be documented as clearly marked local placeholders. Never reuse them outside a developer workstation. |
| Automated tests | Dedicated disposable PostgreSQL database and unique test-only credentials | Must not connect to development, staging, or production data. Test accounts and generated records must be cleaned up. |
| Staging | Isolated database, storage namespace, Payload secret, Cron credential, and staff accounts | Must not reuse production credentials or production data unless a separately approved, minimized, sanitized copy process exists. |
| Production | Production database, Payload secret, Cron credential, bootstrap credential only when provisioning, and storage credentials if S3-compatible storage is enabled | Inject secrets at runtime from an approved secret-management mechanism. No secret values belong in Git, build artifacts, client bundles, logs, or support tickets. |

The repository does not currently select a hosting platform, secret manager, deployment topology, or production environment. Those remain explicit deployment decisions; this document does not choose them.

## 2. Current environment-variable inventory

| Variable | Current use | Sensitivity and handling |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string used by the Payload adapter | Secret. Unique database/user per environment; least-privilege database role; never expose to client code or logs. |
| `PAYLOAD_SECRET` | Payload application secret | High-impact secret. Generate independently per environment, store outside Git, and plan controlled rotation with session/token impact assessed. |
| `NEXT_PUBLIC_SERVER_URL` | Public application origin; configures Payload CORS/CSRF allowlists | Public configuration, not a secret. Must be the exact canonical origin for each environment; do not put credentials or tokens in it. |
| `NODE_ENV` | Runtime/build environment indicator used by `next.config.ts` to enable HSTS only when the value is `production` | Platform-managed configuration, not a secret. Set through the supported Node/Next deployment mode; do not use it to carry credentials or assume it provides environment isolation by itself. |
| `CRON_SECRET` | Bearer credential accepted by the Payload jobs access check when the caller is not an administrator or publisher | Secret. Generate independently per environment, restrict callers, transmit only over TLS, redact authorization headers, and rotate deliberately. |
| `BOOTSTRAP_ADMIN_EMAIL` | Email for the first administrator created by `scripts/bootstrap-admin.ts` | Sensitive operational identity data. Supply only for the controlled bootstrap operation; do not bake into images or retain unnecessarily. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Password for the first administrator created by the bootstrap script | High-impact, temporary secret. Generate uniquely, inject only for the one-time operation, never log or commit, and replace/reset through the approved account lifecycle immediately after provisioning. |
| `POSTGRES_DB` | Docker Compose initialization database name | Configuration, not normally secret. Use environment-specific values. |
| `POSTGRES_USER` | Docker Compose initialization database user | Sensitive identifier. Use a dedicated least-privilege user per environment; avoid sharing with other applications. |
| `POSTGRES_PASSWORD` | Docker Compose initialization database password | Secret. The Compose fallback is explicitly local-development-only and must never be used in staging or production. |
| `S3_BUCKET` | Enables the S3 storage plugin when all required S3 settings are present | Configuration. Use a separate bucket or isolated namespace per environment and restrict public access by default. |
| `S3_REGION` | S3-compatible storage region | Configuration. Set to the actual selected provider region; provider is not selected by this repository. |
| `S3_ENDPOINT` | Optional custom S3-compatible endpoint; also enables path-style addressing | Configuration. Set only for the selected provider and verify TLS and endpoint ownership. |
| `S3_ACCESS_KEY_ID` | S3-compatible storage credential identifier | Secret-adjacent credential material. Use a narrowly scoped service identity, separate per environment. |
| `S3_SECRET_ACCESS_KEY` | S3-compatible storage credential secret | High-impact secret. Store outside Git, restrict to required bucket operations, and rotate with a tested cutover. |
| `BACKUP_ENCRYPTION_KEY` | Manual `pnpm backup:create` / `pnpm backup:restore` AES-256-GCM envelope key | High-impact 32-byte random key encoded as 64 hex characters. Must be independent from `PAYLOAD_SECRET`, never committed, logged, or included in the backup. Preserve it outside the backup in a separately controlled secret store; losing it makes encrypted backups unrecoverable. No key manager or rotation schedule is selected yet. |
| `RESTORE_DATABASE_URL` | Target PostgreSQL connection used only by the manual restore command | Secret. Must identify a disposable isolated database distinct from `DATABASE_URL`; the restore command requires explicit confirmation and does not drop an existing database. |
| `BACKUP_OUTPUT`, `BACKUP_FILE` | Local encrypted backup output and restore input paths | Paths, not secrets. Keep encrypted backup artifacts out of Git and store copies outside the source/production failure domain after an approved destination exists. |
| `RESTORE_ROOT`, `MEDIA_DIR`, `MIGRATIONS_DIR` | Local media source and isolated restore output paths | Paths, not secrets. Restore output must be a new non-existing directory; the tool refuses to overwrite it. |
| `BACKUP_TMP_DIR` | Parent directory for temporary plaintext database dumps, archives, and decrypted restore bundles | Path, not a secret. In operational use it must be an encrypted/isolated temporary filesystem with restrictive permissions; default `os.tmpdir()` is only a CI/development convenience. A forced process interruption may leave plaintext intermediates. |
| `RESTORE_CONFIRM_ISOLATED_TARGET` | Explicit restore safety acknowledgement; must equal `YES` | Not a secret. It is an operator guard, not proof that the database is isolated; verify the target independently before use. |
| `BACKUP_RESTORE_SMOKE` | Enables the synthetic CI-only PostgreSQL/media restore drill | CI test flag, not a secret. It must never be used as a production authorization control. |
| `RELEASE_SHA` | Optional explicit release identity recorded in the backup manifest | Public build identity, not a secret. Defaults to `GITHUB_SHA` or the local Git commit. |


Do not prefix secret variables with `NEXT_PUBLIC_`. Next.js public-prefixed variables are intended for browser exposure and must contain public values only.

## 3. Current behavior and limitations verified in source

- `.env.example` contains local PostgreSQL defaults and placeholders; its header explicitly says not to reuse those values in production.
- `.gitignore` ignores `.env` and `.env.*`, while explicitly allowing `.env.example`.
- Docker Compose binds the PostgreSQL port to loopback (127.0.0.1). Its default database password is `compass_dev_only`; this is a local convenience, not an acceptable deployed credential.
- The Payload PostgreSQL adapter reads `DATABASE_URL`; the current code falls back to an empty string when it is absent. This fallback is not a production readiness check. Production validation now rejects the local Compose password and recognized placeholder database passwords, and checks that database credentials are not reused as Payload/Cron secrets.
- The Payload config reads `PAYLOAD_SECRET` and currently falls back to an empty string when absent. Production startup must not rely on that fallback.
- The optional S3 plugin is enabled only when bucket, region, access key ID, and secret access key are all present. A custom endpoint is optional. Production validation rejects placeholder S3 settings and prevents the S3 secret from reusing Payload, Cron, or database credentials.
- The job access check allows administrator/publisher roles or an exact `Authorization: Bearer <CRON_SECRET>` match. The secret must be protected and the endpoint must be reachable only through the intended operational path.
- The bootstrap script refuses to create another initial administrator when any staff user already exists. It reads the initial email/password from environment variables and does not print their values.
- The bootstrap script is a provisioning utility, not a recurring account-management mechanism. It removes the one-time email/password variables before dynamically importing the Payload config; production runtime validation rejects those variables if they remain in the application environment.

## 4. Required lifecycle

### Provisioning

1. Create isolated resources and identities for the target environment.
2. Generate cryptographically random, independent values for Payload, Cron, database, storage, and bootstrap credentials as applicable.
3. Store secrets in the approved runtime secret store or deployment platform's protected secret facility; grant access only to the services and operators that need them.
4. Confirm production configuration contains no development defaults, placeholders, empty required secrets, or shared credentials.
5. Provision the first administrator through a controlled, audited operation. Do not include bootstrap credentials in container images, source control, CI artifacts, or routine application runtime configuration.
6. Remove the bootstrap credential from the provisioning environment after use and rotate/reset the initial administrator credential according to the approved identity process.

### Rotation and revocation

- Maintain an inventory of secret owner, purpose, environment, consumers, creation date, last rotation, and revocation procedure. Do not record secret values in the inventory.
- Rotate credentials after suspected exposure, operator departure where access may persist, privilege changes, or provider/security requirements.
- Rotate database and storage credentials with a tested overlap/cutover procedure to avoid unplanned downtime.
- Treat Payload secret rotation as a potentially session- and token-invalidating change; verify the exact Payload version's behavior and plan reauthentication.
- Rotate Cron credentials by updating the caller and application configuration in a coordinated window; reject the old value after cutover.
- Revoke unused credentials and remove obsolete secret copies from CI, deployment settings, local files, and operator devices.

### Access and audit

- Use separate identities for humans, application runtime, CI, database access, storage, and scheduled jobs.
- Prefer short-lived credentials where the selected platform supports them.
- Require multi-factor authentication for administrative access to source control, hosting, database, storage, and secret-management systems.
- Log secret access and administrative changes without recording secret values, authorization headers, passwords, tokens, or connection strings.
- Review access periodically and immediately after role or employment changes.

## 5. Runtime enforcement and deployment gate

The Payload configuration now validates production-critical configuration at startup/build configuration time. In production mode, missing or malformed `DATABASE_URL`, local/placeholder database passwords, weak or missing `PAYLOAD_SECRET` and `CRON_SECRET`, reused Payload/Cron/database/S3 secrets, lingering bootstrap credentials, a non-HTTPS or malformed `NEXT_PUBLIC_SERVER_URL`, and incomplete or placeholder optional S3 configuration cause a clear startup/configuration error. Error messages identify variable names and requirements only; they never print supplied values. Development mode remains permissive so local setup can use the documented development defaults. This guard does not prove that credentials are valid against the provider, that TLS/network boundaries are configured, or that a secret manager exists.


A production deployment must not be considered ready until all of the following are demonstrated:

- [ ] Development, test, staging, and production resources and credentials are isolated.
- [ ] The chosen secret-management mechanism and responsible owners are documented.
- [ ] Required production values are present and non-placeholder; missing `DATABASE_URL` or `PAYLOAD_SECRET` cannot silently pass as a healthy production configuration.
- [ ] The Compose local default password is not used in any deployed environment.
- [ ] Database and storage identities have least-privilege permissions and are environment-specific.
- [ ] Cron callers and authorization headers are protected and tested.
- [ ] Bootstrap was performed once through a controlled operation; temporary bootstrap credentials were removed and the initial account credential was handled securely.
- [ ] Rotation and revocation procedures have been tested for the selected platform.
- [ ] Secret scanning findings are reviewed and any detected credential is revoked/rotated; CI output/artifacts remain checked for accidental disclosure.
- [ ] Restore and incident procedures account for loss or compromise of credentials without placing secret values in backup documentation.

Production validation also requires `CRON_SECRET` to be a unique non-placeholder value of at least 32 characters. The public application URL must be an HTTPS origin without credentials, path, query, or fragment. Optional S3 configuration is all-or-nothing across bucket, region, access key, and secret key; a custom endpoint must use HTTPS and cannot embed credentials.

### Automated repository secret scanning

- `.github/workflows/secret-scan.yml` runs Gitleaks on pull requests targeting `main`, pushes to `main`, a daily schedule, and manual dispatch.
- Pull-request and push events scan the commits introduced by that event. The daily scheduled and manual runs use the full Git history, providing periodic historical coverage; `fetch-depth: 0` ensures those runs have the complete commit graph.
- The Gitleaks Action is pinned to the reviewed commit `e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e`; the checkout action is pinned to its verified commit SHA.
- The repository owner is currently a GitHub personal account, for which the official Gitleaks Action documentation says a license key is not required. If repository ownership changes to an organization, re-check licensing before relying on the workflow.
- A detected credential must be treated as compromised: revoke/rotate it first, then assess history cleanup. Removing a value from the latest commit does not make an exposed credential safe.
- This workflow is a detection control, not a guarantee that every secret type or external leak is caught. Review alerts and keep production secrets out of logs and artifacts.

## 6. Decisions intentionally left open

The repository does not establish the hosting provider, secret manager, identity provider, deployment model, production network boundaries, secret rotation intervals, or named operational owners. These must be decided using the selected hosting/security architecture. Do not infer them from local Docker Compose defaults.


## 9. Backup-tool key handling

The repository now contains a manual local-media backup/restore utility, but no production backup schedule or remote destination. Its key-handling constraints are:

- Generate a random 32-byte `BACKUP_ENCRYPTION_KEY` independently from Payload, database, Cron, and S3 credentials.
- Never derive it from `PAYLOAD_SECRET`; changing the Payload secret must not make backups unreadable.
- Never store the key beside the encrypted backup or in the manifest. The manifest contains only variable names and release/database metadata.
- Keep each key version available for every backup encrypted with it. The repository has not selected a secret manager, key identifier registry, rotation interval, or recovery owner.
- The CI restore drill creates a throwaway key for one run and does not persist it. This proves the code path, not operational key custody.

## 10. Review history

| Date | Change |
|---|---|
| 2026-12-20 | Added source-verified environment-variable inventory, environment separation requirements, bootstrap handling, and production deployment gate. |
| 2026-12-20 | Included the runtime-managed `NODE_ENV` value after repository-wide source search. |
| 2026-12-20 | Added fail-fast validation for required production database, Payload secret, and public-origin configuration; development remains unaffected. |

| 2026-12-20 | Required a strong Cron secret, HTTPS-only public origin, and complete optional S3 configuration with HTTPS custom endpoints. |

## 8. Bootstrap administrator credential safeguards

The initial administrator bootstrap flow validates its credentials before account creation:

- The email address must not use reserved example or test domains.
- The password must be at least 32 characters, must not use a recognized placeholder prefix, and must not reuse the Payload, Cron, PostgreSQL, S3, or database-URL password.
- Database URL password comparison accounts for percent-encoded characters.
- Validation errors identify the failed requirement without including supplied credential values.
- Bootstrap environment values are copied only for validation and then cleared from the temporary environment object; the bootstrap variables are removed from `process.env` before dynamically importing the Payload config or initializing the database connection. Normal production startup rejects any bootstrap variables that remain.
- The operation checks whether a staff account already exists before requiring bootstrap credentials, so rerunning the utility after provisioning does not create a second administrator.
- Temporary JavaScript string references are cleared on a best-effort basis. Assigning an empty string is not guaranteed secure memory erasure.
- No real administrator provisioning is performed by CI. After a controlled provisioning run, remove the secret from the provisioning environment and follow the approved administrator password reset/rotation process.

| Date | Change |
|---|---|
| 2026-12-21 | Documented bootstrap credential validation, secret non-reuse, reserved email-domain rejection, repeatable no-op behavior after first account creation, and best-effort reference clearing. |
| 2026-12-21 | Added the independent backup encryption key and isolated restore connection to the environment inventory; no production key store or rotation policy is selected. |

## Additional production runtime checks — 2026-12-21

Production validation now rejects the local Compose database password and recognized placeholder database/S3 values. It also rejects reuse among `PAYLOAD_SECRET`, `CRON_SECRET`, the database password, and `S3_SECRET_ACCESS_KEY`. One-time `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` values must not remain in the application runtime. The bootstrap utility therefore removes them before dynamically importing `src/payload.config`; the provisioning command remains the only process that receives those one-time values.


## E2E database schema preparation is not production migration

The Chromium workflow uses `scripts/prepare-e2e-schema.ts` only against a loopback database and only when `CI=true`, `E2E_SCHEMA_PUSH=1`, and `NODE_ENV=development`. It creates the disposable test schema before the bootstrap command is run under `NODE_ENV=production`. This is an isolated test fixture, not a production migration strategy. The repository currently has no Payload migration files; production database initialization and upgrades are tracked separately in [Issue #94](https://github.com/ameenalsafwan/compass/issues/94) and must be addressed before a real deployment.
