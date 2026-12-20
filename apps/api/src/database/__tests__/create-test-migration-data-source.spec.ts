import { readFileSync } from "node:fs";
import type { PostgresConnectionOptions } from "typeorm/driver/postgres/PostgresConnectionOptions";
import { createTestMigrationDataSource } from "../../../test/helpers/create-test-migration-data-source";

jest.mock("node:fs", () => ({
  ...jest.requireActual<typeof import("node:fs")>("node:fs"),
  readFileSync: jest.fn(),
}));

describe("Protected test migration DataSource", () => {
  const safeUrl =
    "postgresql://test:test@localhost:5432/fimonaa_commerce_import_test";

  const originalEnvironment = { ...process.env };
  const mockedReadFileSync = jest.mocked(readFileSync);

  beforeEach(() => {
    process.env = { ...originalEnvironment };

    delete process.env.TEST_DATABASE_URL;
    delete process.env.DATABASE_URL;

    // Keep tests independent of the developer's PostgreSQL settings.
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("PG")) {
        delete process.env[key];
      }
    }

    // Use synthetic configuration instead of reading real credentials.
    mockedReadFileSync.mockReturnValue(`TEST_DATABASE_URL=${safeUrl}`);
  });

  afterEach(() => {
    process.env = { ...originalEnvironment };
    jest.resetAllMocks();
  });

  it("rejects missing TEST_DATABASE_URL", () => {
    mockedReadFileSync.mockReturnValue("");

    expect(() => createTestMigrationDataSource()).toThrow(
      "Integration tests require an explicit TEST_DATABASE_URL.",
    );
  });

  it("rejects the protected main database", () => {
    mockedReadFileSync.mockReturnValue(
      "TEST_DATABASE_URL=postgresql://test:test@localhost:5432/fimonaa_commerce",
    );

    expect(() => createTestMigrationDataSource()).toThrow(
      "Unsafe integration-test database",
    );
  });

  it("rejects conflicting TEST_DATABASE_URL", () => {
    process.env.TEST_DATABASE_URL =
      "postgresql://test:test@localhost:5433/fimonaa_commerce_import_test";

    expect(() => createTestMigrationDataSource()).toThrow(
      "Conflicting TEST_DATABASE_URL detected.",
    );
  });

  it("rejects an identical application database URL", () => {
    process.env.DATABASE_URL = safeUrl;

    expect(() => createTestMigrationDataSource()).toThrow(
      "Test database must not equal development database.",
    );
  });

  it("rejects inherited PostgreSQL environment overrides", () => {
    process.env.PGHOST = "unexpected-host";

    expect(() => createTestMigrationDataSource()).toThrow(
      "PostgreSQL environment overrides are not allowed",
    );
  });

  it("creates an uninitialized migration DataSource with safe settings", () => {
    const dataSource = createTestMigrationDataSource();

    expect(dataSource.isInitialized).toBe(false);
    expect(dataSource.options.type).toBe("postgres");
    expect(dataSource.options.synchronize).toBe(false);
    expect(dataSource.options.migrationsRun).toBe(false);
    expect(dataSource.options.migrationsTableName).toBe("typeorm_migrations");

    expect((dataSource.options as PostgresConnectionOptions).url).toBe(safeUrl);

    expect(dataSource.options.migrations).toEqual([
      expect.stringContaining("src/database/migrations/*.ts"),
    ]);
  });
});
