import { randomUUID } from "node:crypto";
import { DataSource, QueryRunner } from "typeorm";

import { createTestDataSource } from "./helpers/create-test-data-source";

describe("Catalogue inventory concurrency integration", () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
      throw new Error("Concurrency tests require the isolated test database.");
    }

    dataSource = createTestDataSource();
    await dataSource.initialize();

    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      await dataSource.destroy();
      throw new Error("Unsafe database connection.");
    }
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  it("prevents a concurrent variant SKU update while its inventory link is being created", async () => {
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const inventoryId = randomUUID();

    const originalSku = `CONCURRENT-${randomUUID()}`;
    const changedSku = `CHANGED-${randomUUID()}`;

    let linkRunner: QueryRunner | undefined;
    let updateRunner: QueryRunner | undefined;

    let linkCommitted = false;
    let updateTransactionStarted = false;

    try {
      /**
       * Commit synthetic fixtures before starting concurrent transactions.
       *
       * Both connections must be able to see the same records.
       */
      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
           VALUES ($1, 'Concurrency Test Business', $2, 'active')`,
        [businessId, `concurrency-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO products
             (id, business_id, product_code, name, status)
           VALUES ($1, $2, $3, 'Concurrency Test Product', 'active')`,
        [productId, businessId, `PRODUCT-${productId}`],
      );

      await dataSource.query(
        `INSERT INTO product_variants
             (id, business_id, product_id, sku, attributes, status)
           VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')`,
        [variantId, businessId, productId, originalSku],
      );

      await dataSource.query(
        `INSERT INTO inventory_skus
             (id, business_id, sku, product_name, initial_stock,
              available_stock, source_sheet, source_row)
           VALUES ($1, $2, $3, 'Concurrency Test Product',
                   20, 13, 'Integration Test', 1)`,
        [inventoryId, businessId, originalSku],
      );

      /**
       * Transaction A creates the inventory link but does not commit.
       *
       * The linking trigger locks the referenced variant and inventory
       * records while validating SKU equality.
       */
      linkRunner = dataSource.createQueryRunner();
      await linkRunner.connect();
      await linkRunner.startTransaction();

      await linkRunner.query(
        `INSERT INTO catalog_inventory_links
             (business_id, variant_id, inventory_sku_id)
           VALUES ($1, $2, $3)`,
        [businessId, variantId, inventoryId],
      );

      /**
       * Transaction B attempts to change the variant SKU.
       *
       * lock_timeout bounds the wait while Transaction A holds its lock.
       * A lock timeout is expected because Transaction A remains open.
       */
      updateRunner = dataSource.createQueryRunner();
      await updateRunner.connect();
      await updateRunner.startTransaction();

      updateTransactionStarted = true;

      await updateRunner.query("SET LOCAL lock_timeout = '500ms'");

      await expect(
        updateRunner.query(
          `UPDATE product_variants
             SET sku = $1
             WHERE id = $2 AND business_id = $3`,
          [changedSku, variantId, businessId],
        ),
      ).rejects.toMatchObject({
        code: "55P03",
      });

      await updateRunner.rollbackTransaction();
      updateTransactionStarted = false;

      /**
       * Commit the link and attempt the SKU change again.
       *
       * The linked SKU protection trigger must reject the update.
       */
      await linkRunner.commitTransaction();
      linkCommitted = true;

      await expect(
        dataSource.query(
          `UPDATE product_variants
             SET sku = $1
             WHERE id = $2 AND business_id = $3`,
          [changedSku, variantId, businessId],
        ),
      ).rejects.toMatchObject({
        code: "23514",
      });

      /**
       * Verify the final relationship and inventory quantities.
       */
      const rows: Array<{
        variant_sku: string;
        inventory_sku: string;
        available_stock: number;
      }> = await dataSource.query(
        `SELECT
             v.sku AS variant_sku,
             i.sku AS inventory_sku,
             i.available_stock
           FROM catalog_inventory_links l
           JOIN product_variants v
             ON v.business_id = l.business_id
            AND v.id = l.variant_id
           JOIN inventory_skus i
             ON i.business_id = l.business_id
            AND i.id = l.inventory_sku_id
           WHERE l.business_id = $1
             AND l.variant_id = $2`,
        [businessId, variantId],
      );

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        variant_sku: originalSku,
        inventory_sku: originalSku,
        available_stock: 13,
      });
    } finally {
      /**
       * Release both connections before deleting synthetic fixtures.
       *
       * Cleanup follows foreign key dependency order.
       */
      if (updateRunner) {
        if (updateTransactionStarted && updateRunner.isTransactionActive) {
          await updateRunner.rollbackTransaction();
        }

        if (!updateRunner.isReleased) {
          await updateRunner.release();
        }
      }

      if (linkRunner) {
        if (!linkCommitted && linkRunner.isTransactionActive) {
          await linkRunner.rollbackTransaction();
        }

        if (!linkRunner.isReleased) {
          await linkRunner.release();
        }
      }

      await dataSource.query(
        "DELETE FROM catalog_inventory_links WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM inventory_skus WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  }, 15000);

  it("rejects inventory linking when a concurrent variant SKU update commits first", async () => {
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const inventoryId = randomUUID();

    const originalSku = `CONCURRENT-${randomUUID()}`;
    const changedSku = `CHANGED-${randomUUID()}`;

    let updateRunner: QueryRunner | undefined;
    let linkRunner: QueryRunner | undefined;

    try {
      // Commit synthetic fixtures so both transactions can access them.
      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, 'Reverse Concurrency Test', $2, 'active')`,
        [businessId, `reverse-concurrency-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, $3, 'Reverse Concurrency Product', 'active')`,
        [productId, businessId, `PRODUCT-${productId}`],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, status)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')`,
        [variantId, businessId, productId, originalSku],
      );

      await dataSource.query(
        `INSERT INTO inventory_skus
           (id, business_id, sku, product_name, initial_stock,
            available_stock, source_sheet, source_row)
         VALUES ($1, $2, $3, 'Reverse Concurrency Product',
                 20, 13, 'Integration Test', 1)`,
        [inventoryId, businessId, originalSku],
      );

      /**
       * Transaction A changes the variant SKU but remains uncommitted.
       */
      updateRunner = dataSource.createQueryRunner();
      await updateRunner.connect();
      await updateRunner.startTransaction();

      await updateRunner.query(
        `UPDATE product_variants
         SET sku = $1
         WHERE id = $2 AND business_id = $3`,
        [changedSku, variantId, businessId],
      );

      /**
       * Transaction B attempts linking while the SKU update is uncommitted.
       *
       * The link trigger should wait for the variant row lock.
       * A short lock timeout confirms that the operation cannot proceed.
       */
      linkRunner = dataSource.createQueryRunner();
      await linkRunner.connect();
      await linkRunner.startTransaction();

      await linkRunner.query("SET LOCAL lock_timeout = '500ms'");

      await expect(
        linkRunner.query(
          `INSERT INTO catalog_inventory_links
             (business_id, variant_id, inventory_sku_id)
           VALUES ($1, $2, $3)`,
          [businessId, variantId, inventoryId],
        ),
      ).rejects.toMatchObject({
        code: "55P03",
      });

      await linkRunner.rollbackTransaction();

      /**
       * Commit the SKU update, then retry linking.
       *
       * The trigger must reject the now-mismatched SKU values.
       */
      await updateRunner.commitTransaction();

      await expect(
        dataSource.query(
          `INSERT INTO catalog_inventory_links
             (business_id, variant_id, inventory_sku_id)
           VALUES ($1, $2, $3)`,
          [businessId, variantId, inventoryId],
        ),
      ).rejects.toMatchObject({
        code: "23514",
      });

      // Confirm no inconsistent relationship was created.
      const links: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
         FROM catalog_inventory_links
         WHERE business_id = $1`,
        [businessId],
      );

      expect(links[0].count).toBe(0);

      const rows: Array<{
        variant_sku: string;
        inventory_sku: string;
        available_stock: number;
      }> = await dataSource.query(
        `SELECT
           v.sku AS variant_sku,
           i.sku AS inventory_sku,
           i.available_stock
         FROM product_variants v
         JOIN inventory_skus i
           ON i.business_id = v.business_id
         WHERE v.id = $1
           AND i.id = $2`,
        [variantId, inventoryId],
      );

      expect(rows[0]).toMatchObject({
        variant_sku: changedSku,
        inventory_sku: originalSku,
        available_stock: 13,
      });
    } finally {
      // Roll back unfinished transactions before deleting fixtures.
      for (const runner of [linkRunner, updateRunner]) {
        if (!runner) continue;

        try {
          if (runner.isTransactionActive) {
            await runner.rollbackTransaction();
          }
        } finally {
          if (!runner.isReleased) {
            await runner.release();
          }
        }
      }

      await dataSource.query(
        "DELETE FROM catalog_inventory_links WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM inventory_skus WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  }, 15000);

  it("preserves SKU consistency when an inventory update overlaps link creation", async () => {
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const inventoryId = randomUUID();

    const originalSku = `CONCURRENT-${randomUUID()}`;
    const changedSku = `CHANGED-${randomUUID()}`;

    let updateRunner: QueryRunner | undefined;
    let linkRunner: QueryRunner | undefined;

    try {
      // Commit fixtures so both transactions can access the same records.
      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, 'Inventory Concurrency Test', $2, 'active')`,
        [businessId, `inventory-concurrency-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, $3, 'Inventory Concurrency Product', 'active')`,
        [productId, businessId, `PRODUCT-${productId}`],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, status)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')`,
        [variantId, businessId, productId, originalSku],
      );

      await dataSource.query(
        `INSERT INTO inventory_skus
           (id, business_id, sku, product_name, initial_stock,
            available_stock, source_sheet, source_row)
         VALUES ($1, $2, $3, 'Inventory Concurrency Product',
                 20, 13, 'Integration Test', 1)`,
        [inventoryId, businessId, originalSku],
      );

      updateRunner = dataSource.createQueryRunner();
      linkRunner = dataSource.createQueryRunner();

      await updateRunner.connect();
      await linkRunner.connect();

      await updateRunner.startTransaction();
      await linkRunner.startTransaction();

      // Transaction A changes the inventory SKU but remains uncommitted.
      await updateRunner.query(
        `UPDATE inventory_skus
         SET sku = $1
         WHERE id = $2 AND business_id = $3`,
        [changedSku, inventoryId, businessId],
      );

      /**
       * Transaction B starts linking while Transaction A holds the row lock.
       * The statement waits until the inventory update commits.
       */
      await linkRunner.query("SET LOCAL statement_timeout = '5000ms'");

      const linkAttempt = linkRunner.query(
        `INSERT INTO catalog_inventory_links
           (business_id, variant_id, inventory_sku_id)
         VALUES ($1, $2, $3)`,
        [businessId, variantId, inventoryId],
      );

      // Allow the linking statement to reach the blocked row lock.
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Release Transaction A so Transaction B can finish validation.
      await updateRunner.commitTransaction();

      let linkError: unknown;

      try {
        await linkAttempt;
        await linkRunner.commitTransaction();
      } catch (error) {
        linkError = error;

        if (linkRunner.isTransactionActive) {
          await linkRunner.rollbackTransaction();
        }
      }

      // The relationship must not commit after the SKU values diverge.
      expect(linkError).toMatchObject({
        code: "23514",
      });

      const links: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
         FROM catalog_inventory_links
         WHERE business_id = $1`,
        [businessId],
      );

      expect(links[0].count).toBe(0);

      const rows: Array<{
        variant_sku: string;
        inventory_sku: string;
        available_stock: number;
      }> = await dataSource.query(
        `SELECT
           v.sku AS variant_sku,
           i.sku AS inventory_sku,
           i.available_stock
         FROM product_variants v
         JOIN inventory_skus i
           ON i.business_id = v.business_id
         WHERE v.id = $1
           AND i.id = $2`,
        [variantId, inventoryId],
      );

      expect(rows[0]).toMatchObject({
        variant_sku: originalSku,
        inventory_sku: changedSku,
        available_stock: 13,
      });
    } finally {
      // Release connections and roll back unfinished transactions.
      for (const runner of [linkRunner, updateRunner]) {
        if (!runner) continue;

        try {
          if (runner.isTransactionActive) {
            await runner.rollbackTransaction();
          }
        } finally {
          if (!runner.isReleased) {
            await runner.release();
          }
        }
      }

      // Remove only the synthetic fixtures created by this test.
      await dataSource.query(
        "DELETE FROM catalog_inventory_links WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM inventory_skus WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  }, 15000);
});
