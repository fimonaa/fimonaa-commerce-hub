import { randomUUID } from "node:crypto";
import { DataSource, QueryRunner } from "typeorm";

import { createTestDataSource } from "./helpers/create-test-data-source";

describe("Catalogue inventory links schema integration", () => {
  let dataSource: DataSource;
  let queryRunner: QueryRunner;

  let businessAId: string;
  let businessBId: string;

  /**
   * Creates a catalogue variant under the specified business.
   * Each variant receives its own product to keep fixtures independent.
   */
  const createVariant = async (
    businessId: string,
    sku: string,
  ): Promise<string> => {
    const productId = randomUUID();
    const variantId = randomUUID();

    await queryRunner.query(
      `
        INSERT INTO products (
          id, business_id, product_code, name, status
        )
        VALUES ($1, $2, $3, $4, 'active')
      `,
      [
        productId,
        businessId,
        `PRODUCT-${productId}`,
        "Catalogue Link Test Product",
      ],
    );

    await queryRunner.query(
      `
        INSERT INTO product_variants (
          id, business_id, product_id, sku, attributes, status
        )
        VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')
      `,
      [variantId, businessId, productId, sku],
    );

    return variantId;
  };

  /**
   * Creates a synthetic inventory record with known quantities.
   * Existing inventory records are never used by these tests.
   */
  const createInventorySku = async (
    businessId: string,
    sku: string,
    availableStock = 12,
  ): Promise<string> => {
    const inventoryId = randomUUID();

    await queryRunner.query(
      `
        INSERT INTO inventory_skus (
          id,
          business_id,
          sku,
          product_name,
          initial_stock,
          available_stock,
          source_sheet,
          source_row
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        inventoryId,
        businessId,
        sku,
        "Catalogue Link Test Product",
        availableStock,
        availableStock,
        "Integration Test",
        1,
      ],
    );

    return inventoryId;
  };

  /**
   * Uses a savepoint so a rejected SQL statement does not
   * invalidate the surrounding PostgreSQL transaction.
   */
  const expectConstraintViolation = async (
    operation: () => Promise<unknown>,
    expectedCode: string,
  ): Promise<void> => {
    await queryRunner.query("SAVEPOINT catalog_link_constraint_test");

    try {
      await expect(operation()).rejects.toMatchObject({
        code: expectedCode,
      });
    } finally {
      await queryRunner.query(
        "ROLLBACK TO SAVEPOINT catalog_link_constraint_test",
      );

      await queryRunner.query("RELEASE SAVEPOINT catalog_link_constraint_test");
    }
  };

  beforeAll(async () => {
    dataSource = createTestDataSource();

    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
      throw new Error("Integration tests must use the isolated test database.");
    }

    await dataSource.initialize();

    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      await dataSource.destroy();
      throw new Error("Unsafe database connection.");
    }
  });

  beforeEach(async () => {
    queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();

    businessAId = randomUUID();
    businessBId = randomUUID();

    // All fixtures are removed when the test transaction rolls back.
    await queryRunner.query(
      `
        INSERT INTO businesses (id, name, slug, status)
        VALUES
          ($1, 'Catalogue Link Business A', $2, 'active'),
          ($3, 'Catalogue Link Business B', $4, 'active')
      `,
      [
        businessAId,
        `catalog-link-${businessAId}`,
        businessBId,
        `catalog-link-${businessBId}`,
      ],
    );
  });

  afterEach(async () => {
    if (!queryRunner) {
      return;
    }

    try {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
    } finally {
      if (!queryRunner.isReleased) {
        await queryRunner.release();
      }
    }
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  it("links a catalogue variant to an existing inventory record", async () => {
    const sku = "TEST-LINK-001";

    const variantId = await createVariant(businessAId, sku);
    const inventoryId = await createInventorySku(businessAId, sku);

    await queryRunner.query(
      `
        INSERT INTO catalog_inventory_links (
          business_id, variant_id, inventory_sku_id
        )
        VALUES ($1, $2, $3)
      `,
      [businessAId, variantId, inventoryId],
    );

    const rows = await queryRunner.query(
      `
        SELECT business_id, variant_id, inventory_sku_id
        FROM catalog_inventory_links
        WHERE business_id = $1
      `,
      [businessAId],
    );

    expect(rows).toHaveLength(1);

    expect(rows[0]).toMatchObject({
      business_id: businessAId,
      variant_id: variantId,
      inventory_sku_id: inventoryId,
    });
  });

  it("rejects links between different businesses", async () => {
    const variantId = await createVariant(businessAId, "TEST-CROSS-BUSINESS");

    const inventoryId = await createInventorySku(
      businessBId,
      "TEST-CROSS-BUSINESS",
    );

    await expectConstraintViolation(
      () =>
        queryRunner.query(
          `
            INSERT INTO catalog_inventory_links (
              business_id, variant_id, inventory_sku_id
            )
            VALUES ($1, $2, $3)
          `,
          [businessAId, variantId, inventoryId],
        ),
      "23503",
    );
  });

  it("prevents one inventory record from linking to multiple variants", async () => {
    const inventoryId = await createInventorySku(
      businessAId,
      "TEST-INVENTORY-UNIQUE",
    );

    const firstVariantId = await createVariant(
      businessAId,
      "TEST-INVENTORY-UNIQUE",
    );

    const secondVariantId = await createVariant(businessAId, "TEST-VARIANT-B");

    await queryRunner.query(
      `
        INSERT INTO catalog_inventory_links (
          business_id, variant_id, inventory_sku_id
        )
        VALUES ($1, $2, $3)
      `,
      [businessAId, firstVariantId, inventoryId],
    );

    await expectConstraintViolation(
      () =>
        queryRunner.query(
          `
            INSERT INTO catalog_inventory_links (
              business_id, variant_id, inventory_sku_id
            )
            VALUES ($1, $2, $3)
          `,
          [businessAId, secondVariantId, inventoryId],
        ),
      "23514",
    );
  });

  it("prevents one variant from linking to multiple inventory records", async () => {
    const variantId = await createVariant(businessAId, "TEST-INVENTORY-A");
    const firstInventoryId = await createInventorySku(
      businessAId,
      "TEST-INVENTORY-A",
    );

    const secondInventoryId = await createInventorySku(
      businessAId,
      "TEST-INVENTORY-B",
    );

    await queryRunner.query(
      `
        INSERT INTO catalog_inventory_links (
          business_id, variant_id, inventory_sku_id
        )
        VALUES ($1, $2, $3)
      `,
      [businessAId, variantId, firstInventoryId],
    );

    await expectConstraintViolation(
      () =>
        queryRunner.query(
          `
            INSERT INTO catalog_inventory_links (
              business_id, variant_id, inventory_sku_id
            )
            VALUES ($1, $2, $3)
          `,
          [businessAId, variantId, secondInventoryId],
        ),
      "23514",
    );
  });

  it("preserves inventory quantities when creating a link", async () => {
    const sku = "TEST-STOCK-PRESERVATION";

    const variantId = await createVariant(businessAId, sku);
    const inventoryId = await createInventorySku(businessAId, sku, 17);

    const before = await queryRunner.query(
      `
        SELECT initial_stock, available_stock
        FROM inventory_skus
        WHERE id = $1
      `,
      [inventoryId],
    );

    await queryRunner.query(
      `
        INSERT INTO catalog_inventory_links (
          business_id, variant_id, inventory_sku_id
        )
        VALUES ($1, $2, $3)
      `,
      [businessAId, variantId, inventoryId],
    );

    const after = await queryRunner.query(
      `
        SELECT initial_stock, available_stock
        FROM inventory_skus
        WHERE id = $1
      `,
      [inventoryId],
    );

    expect(after).toEqual(before);

    // Creating a relationship must not generate stock movements.
    const movements: Array<{ count: number }> = await queryRunner.query(
      `
          SELECT COUNT(*)::int AS count
          FROM inventory_movements
          WHERE business_id = $1 AND sku = $2
        `,
      [businessAId, sku],
    );

    expect(movements[0].count).toBe(0);
  });

  it("allows different businesses to maintain independent links", async () => {
    const sharedSku = "SHARED-SKU-001";

    const variantAId = await createVariant(businessAId, sharedSku);
    const inventoryAId = await createInventorySku(businessAId, sharedSku);

    const variantBId = await createVariant(businessBId, sharedSku);
    const inventoryBId = await createInventorySku(businessBId, sharedSku);

    await queryRunner.query(
      `
        INSERT INTO catalog_inventory_links (
          business_id, variant_id, inventory_sku_id
        )
        VALUES
          ($1, $2, $3),
          ($4, $5, $6)
      `,
      [
        businessAId,
        variantAId,
        inventoryAId,
        businessBId,
        variantBId,
        inventoryBId,
      ],
    );

    const rows = await queryRunner.query(
      `
        SELECT business_id, variant_id, inventory_sku_id
        FROM catalog_inventory_links
        WHERE business_id IN ($1, $2)
      `,
      [businessAId, businessBId],
    );

    expect(rows).toHaveLength(2);
  });

  it("rejects inventory links when catalogue and inventory SKUs differ", async () => {
    const variantId = await createVariant(businessAId, "TEST-VARIANT-SKU");
    const inventoryId = await createInventorySku(
      businessAId,
      "TEST-INVENTORY-SKU",
    );

    // Both records belong to the same business, but their SKUs differ.
    await expectConstraintViolation(
      () =>
        queryRunner.query(
          `
          INSERT INTO catalog_inventory_links (
            business_id, variant_id, inventory_sku_id
          )
          VALUES ($1, $2, $3)
        `,
          [businessAId, variantId, inventoryId],
        ),
      "23514",
    );

    const links = await queryRunner.query(
      `SELECT variant_id
     FROM catalog_inventory_links
     WHERE business_id = $1`,
      [businessAId],
    );

    expect(links).toHaveLength(0);
  });

  it("prevents changing the SKU of a linked catalogue variant", async () => {
    const sku = "TEST-LINKED-VARIANT";
    const variantId = await createVariant(businessAId, sku);
    const inventoryId = await createInventorySku(businessAId, sku);

    await queryRunner.query(
      `
      INSERT INTO catalog_inventory_links (
        business_id, variant_id, inventory_sku_id
      )
      VALUES ($1, $2, $3)
    `,
      [businessAId, variantId, inventoryId],
    );

    // A linked variant cannot independently change its SKU.
    await expectConstraintViolation(
      () =>
        queryRunner.query(
          `UPDATE product_variants
         SET sku = $1
         WHERE id = $2 AND business_id = $3`,
          ["TEST-CHANGED-VARIANT", variantId, businessAId],
        ),
      "23514",
    );

    const rows = await queryRunner.query(
      `SELECT sku
     FROM product_variants
     WHERE id = $1 AND business_id = $2`,
      [variantId, businessAId],
    );

    expect(rows[0].sku).toBe(sku);
  });

  it("prevents changing the SKU of linked inventory", async () => {
    const sku = "TEST-LINKED-INVENTORY";
    const variantId = await createVariant(businessAId, sku);
    const inventoryId = await createInventorySku(businessAId, sku);

    await queryRunner.query(
      `
      INSERT INTO catalog_inventory_links (
        business_id, variant_id, inventory_sku_id
      )
      VALUES ($1, $2, $3)
    `,
      [businessAId, variantId, inventoryId],
    );

    // Inventory SKUs must remain stable while linked to a variant.
    await expectConstraintViolation(
      () =>
        queryRunner.query(
          `UPDATE inventory_skus
         SET sku = $1
         WHERE id = $2 AND business_id = $3`,
          ["TEST-CHANGED-INVENTORY", inventoryId, businessAId],
        ),
      "23514",
    );

    const rows = await queryRunner.query(
      `SELECT sku, available_stock
     FROM inventory_skus
     WHERE id = $1 AND business_id = $2`,
      [inventoryId, businessAId],
    );

    expect(rows[0].sku).toBe(sku);
    expect(rows[0].available_stock).toBe(12);
  });

  it("allows SKU changes for catalogue and inventory records without links", async () => {
    const variantId = await createVariant(businessAId, "TEST-UNLINKED-VARIANT");

    const inventoryId = await createInventorySku(
      businessAId,
      "TEST-UNLINKED-INVENTORY",
    );

    // Unlinked records may be corrected before inventory reconciliation.
    await queryRunner.query(
      `UPDATE product_variants
     SET sku = $1
     WHERE id = $2 AND business_id = $3`,
      ["TEST-UPDATED-VARIANT", variantId, businessAId],
    );

    await queryRunner.query(
      `UPDATE inventory_skus
     SET sku = $1
     WHERE id = $2 AND business_id = $3`,
      ["TEST-UPDATED-INVENTORY", inventoryId, businessAId],
    );

    const variants = await queryRunner.query(
      `SELECT sku
     FROM product_variants
     WHERE id = $1 AND business_id = $2`,
      [variantId, businessAId],
    );

    const inventory = await queryRunner.query(
      `SELECT sku, available_stock
     FROM inventory_skus
     WHERE id = $1 AND business_id = $2`,
      [inventoryId, businessAId],
    );

    expect(variants[0].sku).toBe("TEST-UPDATED-VARIANT");
    expect(inventory[0].sku).toBe("TEST-UPDATED-INVENTORY");
    expect(inventory[0].available_stock).toBe(12);
  });

  it("enforces tenant-scoped inventory relationship constraints", async () => {
    /**
     * Verify the database constraints directly.
     *
     * SKU validation triggers may reject invalid relationships before
     * PostgreSQL reaches its uniqueness constraints. Checking the
     * database metadata ensures those constraints remain installed.
     */
    const constraints: Array<{
      conname: string;
      contype: string;
      convalidated: boolean;
    }> = await queryRunner.query(`
    SELECT
      conname,
      contype,
      convalidated
    FROM pg_constraint
    WHERE conrelid = 'catalog_inventory_links'::regclass
  `);

    const expectedConstraints = [
      {
        name: "catalog_inventory_links_pkey",
        type: "p",
      },
      {
        name: "catalog_inventory_links_inventory_unique",
        type: "u",
      },
      {
        name: "catalog_inventory_links_variant_fkey",
        type: "f",
      },
      {
        name: "catalog_inventory_links_inventory_fkey",
        type: "f",
      },
    ];

    for (const expected of expectedConstraints) {
      const constraint = constraints.find(
        (item) => item.conname === expected.name,
      );

      expect(constraint).toBeDefined();
      expect(constraint?.contype).toBe(expected.type);
      expect(constraint?.convalidated).toBe(true);
    }
  });
});
