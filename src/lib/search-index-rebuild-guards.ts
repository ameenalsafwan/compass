export type SearchIndexRebuildEnvironment = {
  args: string[]
  nodeEnv: string | undefined
  allowWrite: string | undefined
  allowProduction: string | undefined
}

export type SearchIndexVerificationEnvironment = {
  args: string[]
  nodeEnv: string | undefined
}

export const assertSearchIndexVerificationEnvironment = ({
  args,
  nodeEnv,
}: SearchIndexVerificationEnvironment): void => {
  if (nodeEnv !== 'production') {
    throw new Error(
      'Refusing to initialize Payload outside NODE_ENV=production because non-production configuration may push database schema changes.',
    )
  }

  if (args.length > 0) {
    throw new Error('The read-only search-index verifier does not accept command-line arguments.')
  }
}

export const assertSearchIndexRebuildEnvironment = ({
  args,
  nodeEnv,
  allowWrite,
  allowProduction,
}: SearchIndexRebuildEnvironment): { apply: boolean } => {
  if (nodeEnv !== 'production') {
    throw new Error(
      'Refusing to initialize Payload outside NODE_ENV=production because non-production configuration may push database schema changes.',
    )
  }

  if (args.some((argument) => argument !== '--apply')) {
    throw new Error('Unsupported argument. Use no arguments for dry-run or --apply to write.')
  }

  const apply = args.includes('--apply')

  if (apply && allowWrite !== 'true') {
    throw new Error('Refusing to write without COMPASS_SEARCH_INDEX_REBUILD_ALLOW_WRITE=true.')
  }

  if (apply && allowProduction !== 'true') {
    throw new Error('Refusing production writes without COMPASS_SEARCH_INDEX_REBUILD_ALLOW_PRODUCTION=true.')
  }

  return { apply }
}
