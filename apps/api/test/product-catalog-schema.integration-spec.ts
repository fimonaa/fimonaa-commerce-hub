import { randomUUID } from "node:crypto";
import { DataSource, QueryRunner } from "typeorm";

import { createTestDataSource } from "./helpers/create-test-data-source";

describe("Product catalogue schema integration", () => {
  let dataSource: DataSource;
  let queryRunner: QueryRunner;

  let businessAId: string;
  let businessBId: string;

  /**
   * Creates a product inside the current test transaction.
   * Each product receives a unique identifier by default.
   */
  const createProduct = async (
    overrides: Record<string, unknown> = {},
  ): Promise<string> => {
    const product = {
      id: randomUUID(),
      businessId: businessAId,
      productCode: `PRODUCT-${randomUUID()}`,
      name: "Test Product",
      category: "General",
      description: "Product catalogue integration test",
      status: "active",
      ...overrides,
    };

    await queryRunner.query(
      `
        INSERT INTO products (
          id,
          business_id,
          product_code,
          name,
          category,
          description,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        product.id,
        product.businessId,
        product.productCode,
        product.name,
        product.category,
        product.description,
        product.status,
      ],
    );

    return product.id as string;
  };

  /**
   * Creates a sellable variant belonging to a product.
   * Attributes remain industry-independent.
   */
  const createVariant = async (
    productId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<string> => {
    const variant = {
      id: randomUUID(),
      businessId: businessAId,
      productId,
      sku: `SKU-${randomUUID()}`,
      attributes: { color: "Black", size: "M" },
      barcode: null,
      status: "active",
      ...overrides,
    };

    await queryRunner.query(
      `
        INSERT INTO product_variants (
          id,
          business_id,
          product_id,
          sku,
          attributes,
          barcode,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        variant.id,
        variant.businessId,
        variant.productId,
        variant.sku,
        JSON.stringify(variant.attributes),
        variant.barcode,
        variant.status,
      ],
    );

    return variant.id as string;
  };

  /**
   * Savepoints let us test rejected SQL statements without
   * invalidating the surrounding PostgreSQL transaction.
   */
  const expectConstraintViolation = async (
    operation: () => Promise<unknown>,
    expectedCode: string,
  ): Promise<void> => {
    await queryRunner.query("SAVEPOINT catalogue_constraint_test");

    try {
      await expect(operation()).rejects.toMatchObject({
        code: expectedCode,
      });
    } finally {
      await queryRunner.query(
        "ROLLBACK TO SAVEPOINT catalogue_constraint_test",
      );

      await queryRunner.query("RELEASE SAVEPOINT catalogue_constraint_test");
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

    /**
     * Test businesses exist only inside this transaction.
     * Rolling it back removes their products and variants too.
     */
    await queryRunner.query(
      `
        INSERT INTO businesses (id, name, slug, status)
        VALUES
          ($1, 'Catalogue Test A', $2, 'active'),
          ($3, 'Catalogue Test B', $4, 'active')
      `,
      [
        businessAId,
        `catalogue-test-${businessAId}`,
        businessBId,
        `catalogue-test-${businessBId}`,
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

  it("creates a valid product and variant", async () => {
    const productId = await createProduct();

    const variantId = await createVariant(productId);

    const rows: Array<{
      id: string;
      product_id: string;
      attributes: Record<string, string>;
    }> = await queryRunner.query(
      `
        SELECT id, product_id, attributes
        FROM product_variants
        WHERE id = $1
      `,
      [variantId],
    );

    expect(rows).toHaveLength(1);

    expect(rows[0]).toMatchObject({
      id: variantId,
      product_id: productId,
      attributes: {
        color: "Black",
        size: "M",
      },
    });
  });

  it("rejects duplicate product codes within one business", async () => {
    const productCode = `PRODUCT-${randomUUID()}`;

    await createProduct({ productCode });

    await expectConstraintViolation(
      () => createProduct({ productCode }),
      "23505",
    );
  });

  it("allows identical product codes across businesses", async () => {
    const productCode = `PRODUCT-${randomUUID()}`;

    await createProduct({
      businessId: businessAId,
      productCode,
    });

    await expect(
      createProduct({
        businessId: businessBId,
        productCode,
      }),
    ).resolves.toEqual(expect.any(String));
  });

  it("rejects duplicate SKUs within one business", async () => {
    const productId = await createProduct();

    const sku = `SKU-${randomUUID()}`;

    await createVariant(productId, { sku });

    await expectConstraintViolation(
      () => createVariant(productId, { sku }),
      "23505",
    );
  });

  it("allows identical SKUs across businesses", async () => {
    const sku = `SKU-${randomUUID()}`;

    const productAId = await createProduct({
      businessId: businessAId,
    });

    const productBId = await createProduct({
      businessId: businessBId,
    });

    await createVariant(productAId, {
      businessId: businessAId,
      sku,
    });

    await expect(
      createVariant(productBId, {
        businessId: businessBId,
        sku,
      }),
    ).resolves.toEqual(expect.any(String));
  });

  it("rejects variants referencing another business product", async () => {
    const productAId = await createProduct({
      businessId: businessAId,
    });

    await expectConstraintViolation(
      () =>
        createVariant(productAId, {
          businessId: businessBId,
        }),
      "23503",
    );
  });

  it("rejects products referencing nonexistent businesses", async () => {
    await expectConstraintViolation(
      () =>
        createProduct({
          businessId: randomUUID(),
        }),
      "23503",
    );
  });

  it("rejects empty product names", async () => {
    await expectConstraintViolation(
      () => createProduct({ name: "   " }),
      "23514",
    );
  });

  it("rejects unsupported product statuses", async () => {
    await expectConstraintViolation(
      () => createProduct({ status: "deleted" }),
      "23514",
    );
  });

  it("rejects empty variant SKUs", async () => {
    const productId = await createProduct();

    await expectConstraintViolation(
      () => createVariant(productId, { sku: "   " }),
      "23514",
    );
  });

  it("rejects non-object variant attributes", async () => {
    const productId = await createProduct();

    await expectConstraintViolation(
      () =>
        createVariant(productId, {
          attributes: ["Black", "M"],
        }),
      "23514",
    );
  });

  it("supports industry-independent variant attributes", async () => {
    const productId = await createProduct({
      category: "Jewellery",
    });

    const variantId = await createVariant(productId, {
      attributes: {
        material: "Silver",
        finish: "Polished",
        stone: "Pearl",
      },
    });

    const rows: Array<{
      attributes: Record<string, string>;
    }> = await queryRunner.query(
      `
        SELECT attributes
        FROM product_variants
        WHERE id = $1
      `,
      [variantId],
    );

    expect(rows[0].attributes).toEqual({
      material: "Silver",
      finish: "Polished",
      stone: "Pearl",
    });
  });

  it("does not modify existing inventory tables", async () => {
    /**
     * Catalogue records must remain independent of inventory
     * until a reviewed SKU-to-variant linking migration exists.
     */
    const before: Array<{
      sku_count: string;
      total_stock: string;
    }> = await queryRunner.query(
      `
        SELECT
          COUNT(*)::text AS sku_count,
          COALESCE(SUM(available_stock), 0)::text AS total_stock
        FROM inventory_skus
      `,
    );

    const productId = await createProduct();

    await createVariant(productId);

    const after: Array<{
      sku_count: string;
      total_stock: string;
    }> = await queryRunner.query(
      `
        SELECT
          COUNT(*)::text AS sku_count,
          COALESCE(SUM(available_stock), 0)::text AS total_stock
        FROM inventory_skus
      `,
    );

    expect(after).toEqual(before);
  });
});
