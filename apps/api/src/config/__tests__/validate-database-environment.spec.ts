import { validateDatabaseEnvironment } from '../validate-database-environment';

describe('validateDatabaseEnvironment', () => {
  const developmentUrl =
    'postgresql://localhost:5432/fimonaa_commerce_dev';

  const testUrl =
    'postgresql://localhost:5432/fimonaa_commerce_import_test';

  const protectedUrl =
    'postgresql://localhost:5432/fimonaa_commerce';

  it.each([
    ['development', developmentUrl],
    ['test', testUrl],
    [undefined, developmentUrl],
  ])('accepts the approved database for %s', (mode, url) => {
    expect(
      validateDatabaseEnvironment({
        NODE_ENV: mode,
        DATABASE_URL: url,
      }),
    ).toBe(url);
  });

  it.each(['development', 'test', undefined])(
    'rejects the protected database for %s',
    (mode) => {
      expect(() =>
        validateDatabaseEnvironment({
          NODE_ENV: mode,
          DATABASE_URL: protectedUrl,
        }),
      ).toThrow('Database connection is not approved');
    },
  );

  it.each([
    ['development', testUrl],
    ['test', developmentUrl],
  ])('rejects cross-environment database access for %s', (mode, url) => {
    expect(() =>
      validateDatabaseEnvironment({
        NODE_ENV: mode,
        DATABASE_URL: url,
      }),
    ).toThrow('Database connection is not approved');
  });

  it.each([undefined, '', ' ', 123, null])(
    'rejects missing or invalid database configuration: %s',
    (url) => {
      expect(() =>
        validateDatabaseEnvironment({
          DATABASE_URL: url,
        }),
      ).toThrow('DATABASE_URL must be configured');
    },
  );

  it('rejects unsupported environments', () => {
    expect(() =>
      validateDatabaseEnvironment({
        NODE_ENV: 'staging',
        DATABASE_URL: developmentUrl,
      }),
    ).toThrow('Unsupported database environment');
  });

  it.each([developmentUrl, testUrl, protectedUrl])(
    'rejects production access until explicitly enabled',
    (url) => {
      expect(() =>
        validateDatabaseEnvironment({
          NODE_ENV: 'production',
          DATABASE_URL: url,
        }),
      ).toThrow('Production database access has not been enabled');
    },
  );

  it.each([
    'PGHOST',
    'PGPORT',
    'PGDATABASE',
    'PGUSER',
    'PGPASSWORD',
    'PGOPTIONS',
  ])('rejects PostgreSQL environment override %s', (key) => {
    expect(() =>
      validateDatabaseEnvironment({
        DATABASE_URL: developmentUrl,
        [key]: 'unexpected-value',
      }),
    ).toThrow('PostgreSQL environment overrides are not allowed');
  });

  it('rejects remote database connections', () => {
    expect(() =>
      validateDatabaseEnvironment({
        DATABASE_URL:
          'postgresql://remote.example.com/fimonaa_commerce_dev',
      }),
    ).toThrow('Database connection is not approved');
  });

  it('does not expose database credentials in validation errors', () => {
    const password = 'sensitive-test-password';

    expect(() =>
      validateDatabaseEnvironment({
        DATABASE_URL:
          `postgresql://user:${password}@localhost/fimonaa_commerce`,
      }),
    ).toThrow(/^Database connection is not approved for the development environment$/);
  });
});
