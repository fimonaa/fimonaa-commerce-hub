import { validateLocalDatabase } from '../../scripts/validate-local-database.cjs';

type Environment = Record<string, unknown>;

const LOCAL_DATABASES = {
  development: 'fimonaa_commerce_dev',
  test: 'fimonaa_commerce_import_test',
} as const;

/**
 * Enforce the database policy before application startup or migration
 * execution. Keep database validation independent of authentication
 * configuration so standalone database commands can reuse it.
 */
export function validateDatabaseEnvironment(
  environment: Environment,
): string {
  const databaseUrl = environment.DATABASE_URL;

  if (
    typeof databaseUrl !== 'string' ||
    databaseUrl.trim().length === 0
  ) {
    throw new Error('DATABASE_URL must be configured');
  }

  const mode = environment.NODE_ENV ?? 'development';

  // Production access remains disabled until the deployment
  // configuration and database access policy have been approved.
  if (mode === 'production') {
    throw new Error(
      'Production database access has not been enabled',
    );
  }

  if (mode !== 'development' && mode !== 'test') {
    throw new Error('Unsupported database environment');
  }

  const allowedDatabase = LOCAL_DATABASES[mode];

  // Reject PostgreSQL environment overrides before connecting.
  if (
    Object.keys(environment).some(
      (key) => key.startsWith('PG') && environment[key] !== undefined,
    )
  ) {
    throw new Error(
      'PostgreSQL environment overrides are not allowed',
    );
  }

  const result = validateLocalDatabase(
    databaseUrl,
    allowedDatabase,
  );

  if (!result.valid) {
    throw new Error(
      `Database connection is not approved for the ${mode} environment`,
    );
  }

  return databaseUrl;
}
