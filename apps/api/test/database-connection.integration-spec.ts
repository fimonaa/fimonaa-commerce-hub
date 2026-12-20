import { createTestDataSource } from "./helpers/create-test-data-source";

describe("PostgreSQL integration-test connection", () => {
  it("connects exclusively to the designated test database", async () => {
    const dataSource = createTestDataSource();

    // Derive the expected user from the validated test connection configuration.
    const expectedDatabaseUser = decodeURIComponent(
      new URL(process.env.TEST_DATABASE_URL!).username,
    );

    try {
      await dataSource.initialize();

      const rows: Array<{
        database_name: string;
        database_user: string;
      }> = await dataSource.query(
        "SELECT current_database() AS database_name, current_user AS database_user",
      );

      expect(rows).toHaveLength(1);
      expect(rows[0].database_name).toBe("fimonaa_commerce_import_test");
      expect(rows[0].database_user).toBe(expectedDatabaseUser);
    } finally {
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
    }
  });
});
