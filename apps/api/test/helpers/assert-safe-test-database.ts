import { validateLocalDatabase } from '../../scripts/validate-local-database.cjs';

const ALLOWED_DATABASE = 'fimonaa_commerce_import_test';

/**
 * Prevent integration tests from connecting to protected databases.
 *
 * Reuse the shared connection validator while enforcing the dedicated
 * integration-test database policy before DataSource.initialize().
 */
export function assertSafeTestDatabase(databaseUrl: string | undefined): string {
  if (!databaseUrl) {
    throw new Error(
      'Integration tests require an explicit TEST_DATABASE_URL.',
    );
  }

  const result = validateLocalDatabase(databaseUrl, ALLOWED_DATABASE);

  if (!result.valid) {
    switch (result.reason) {
      case 'missing':
        throw new Error(
          'Integration tests require an explicit TEST_DATABASE_URL.',
        );

      case 'invalid_url':
        throw new Error('TEST_DATABASE_URL is not a valid connection URL.');

      case 'invalid_protocol':
        throw new Error('Integration tests require a PostgreSQL connection.');

      case 'connection_parameters':
        throw new Error(
          'Integration-test database URLs must not contain query parameters or fragments.',
        );

      case 'invalid_host':
        throw new Error(
          'Integration tests may connect only to local PostgreSQL.',
        );

      case 'invalid_database':
        throw new Error(
          `Unsafe integration-test database. Only ${ALLOWED_DATABASE} is permitted.`,
        );
    }
  }

  return databaseUrl;
}
