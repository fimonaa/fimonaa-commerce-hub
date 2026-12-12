import { INestApplication, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import * as request from "supertest";
import { DataSource } from "typeorm";

import { AppModule } from "../src/modules/app.module";
import { assertSafeTestDatabase } from "./helpers/assert-safe-test-database";
import { createTestJwt } from "./helpers/create-test-jwt";

describe("Catalogue product updates HTTP integration", () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    /**
     * Validate the database configuration before initializing NestJS.
     * Integration tests must never connect to a production database.
     */
    const safeDatabaseUrl = assertSafeTestDatabase(
      process.env.TEST_DATABASE_URL,
    );

    if (process.env.DATABASE_URL !== safeDatabaseUrl) {
      throw new Error(
        "Catalogue product update tests must use the isolated test database.",
      );
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");

    // Match production request validation and reject unexpected fields.
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);

    // Tests must use synthetic workbook data, never operational inventory.
    const configuredWorkbook = app
      .get(ConfigService)
      .get<string>("FIMONAA_SKU_WORKBOOK_PATH");

    const expectedWorkbook = resolve(
      __dirname,
      "fixtures/opening-balance-test.xlsx",
    );

    if (configuredWorkbook !== expectedWorkbook) {
      throw new Error(
        "Catalogue product update tests must use the synthetic workbook.",
      );
    }

    // Verify the actual database connection, not just the configured URL.
    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      throw new Error(
        "Catalogue product update tests connected to an unsafe database.",
      );
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it("updates product details within the authenticated business", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();

    try {
      // Create an isolated business and an authorized owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `product-update-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Product Update Test", `product-update-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      // Start with an existing draft product.
      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, category, description, status)
         VALUES ($1, $2, 'FIM-DRE-001', 'Original Dress',
                 'Dresses', 'Original description', 'draft')`,
        [productId, businessId],
      );

      const token = await createTestJwt(userId);

      const response = await request(app.getHttpServer())
        .patch(`/api/catalog/products/${productId}`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          name: "Elegant Evening Dress",
          productCode: "FIM-DRE-002",
          category: "Eveningwear",
          description: "Premium evening dress",
          status: "active",
        })
        .expect(200);

      expect(response.body).toMatchObject({
        id: productId,
        businessId,
        name: "Elegant Evening Dress",
        productCode: "FIM-DRE-002",
        category: "Eveningwear",
        description: "Premium evening dress",
        status: "active",
      });

      // Verify persistence independently of the HTTP response.
      const products = await dataSource.query(
        `SELECT product_code, name, category, description, status
         FROM products
         WHERE id = $1 AND business_id = $2`,
        [productId, businessId],
      );

      expect(products).toHaveLength(1);
      expect(products[0]).toMatchObject({
        product_code: "FIM-DRE-002",
        name: "Elegant Evening Dress",
        category: "Eveningwear",
        description: "Premium evening dress",
        status: "active",
      });

      // Product editing must never create or modify inventory records.
      const inventory: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
         FROM inventory_skus
         WHERE business_id = $1`,
        [businessId],
      );

      expect(inventory[0].count).toBe(0);
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE user_id = $1",
        [userId],
      );

      await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  });

  it("supports partial updates and clearing optional product fields", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();

    try {
      // Create an isolated business with an authorized owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `product-partial-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Partial Update Test", `product-partial-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, category, description, status)
         VALUES ($1, $2, 'PRODUCT-001', 'Original Product',
                 'Dresses', 'Original description', 'draft')`,
        [productId, businessId],
      );

      const token = await createTestJwt(userId);
      const endpoint = `/api/catalog/products/${productId}`;

      const updateProduct = (payload: Record<string, unknown>) =>
        request(app.getHttpServer())
          .patch(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send(payload);

      // Updating one field must preserve all omitted fields.
      const partialResponse = await updateProduct({
        name: "Updated Product",
      }).expect(200);

      expect(partialResponse.body).toMatchObject({
        id: productId,
        businessId,
        productCode: "PRODUCT-001",
        name: "Updated Product",
        category: "Dresses",
        description: "Original description",
        status: "draft",
      });

      // Explicit null clears optional fields without affecting other values.
      const clearResponse = await updateProduct({
        productCode: null,
        category: null,
        description: null,
      }).expect(200);

      expect(clearResponse.body).toMatchObject({
        id: productId,
        businessId,
        productCode: null,
        name: "Updated Product",
        category: null,
        description: null,
        status: "draft",
      });

      // Verify that the final values were persisted in PostgreSQL.
      const products = await dataSource.query(
        `SELECT id, business_id, product_code, name,
                category, description, status
         FROM products
         WHERE id = $1 AND business_id = $2`,
        [productId, businessId],
      );

      expect(products).toHaveLength(1);
      expect(products[0]).toMatchObject({
        id: productId,
        business_id: businessId,
        product_code: null,
        name: "Updated Product",
        category: null,
        description: null,
        status: "draft",
      });
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE user_id = $1",
        [userId],
      );

      await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  });

  it("rejects invalid product updates without changing existing data", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();

    try {
      // Create an isolated business and an authorized owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `product-validation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
   VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Product Validation Test",
          `product-validation-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, category, status)
         VALUES ($1, $2, 'VALID-001', 'Original Product', 'Dresses', 'draft')`,
        [productId, businessId],
      );

      const token = await createTestJwt(userId);
      const endpoint = `/api/catalog/products/${productId}`;

      const updateProduct = (payload: Record<string, unknown>) =>
        request(app.getHttpServer())
          .patch(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send(payload);

      // Invalid values must be rejected before reaching the database.
      const invalidPayloads: Array<Record<string, unknown>> = [
        {},
        { name: "" },
        { name: "   " },
        { name: null },
        { name: 123 },
        { name: "A".repeat(256) },
        { productCode: "" },
        { productCode: "   " },
        { productCode: 123 },
        { productCode: "A".repeat(101) },
        { category: "" },
        { category: "   " },
        { category: 123 },
        { category: "A".repeat(151) },
        { description: 123 },
        { description: "A".repeat(10001) },
        { status: null },
        { status: "invalid" },
        { status: 123 },
        { unexpectedField: true },
      ];

      for (const payload of invalidPayloads) {
        await updateProduct(payload).expect(400);
      }

      // Invalid route parameters must be rejected.
      await request(app.getHttpServer())
        .patch("/api/catalog/products/not-a-uuid")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ name: "Updated Product" })
        .expect(400);

      // Confirm all rejected requests left the product unchanged.
      const products = await dataSource.query(
        `SELECT product_code, name, category, status
         FROM products
         WHERE id = $1 AND business_id = $2`,
        [productId, businessId],
      );

      expect(products).toHaveLength(1);
      expect(products[0]).toMatchObject({
        product_code: "VALID-001",
        name: "Original Product",
        category: "Dresses",
        status: "draft",
      });
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE user_id = $1",
        [userId],
      );

      await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  });

  it("prevents one business from updating another business's product", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();
    const productId = randomUUID();

    try {
      // Create a user authorized to manage Business A only.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `tenant-isolation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES
           ($1, 'Business A', $2, 'active'),
           ($3, 'Business B', $4, 'active')`,
        [
          businessAId,
          `tenant-a-${businessAId}`,
          businessBId,
          `tenant-b-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessAId, userId],
      );

      // The target product belongs exclusively to Business B.
      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, category, status)
         VALUES ($1, $2, 'TENANT-B-001', 'Business B Product',
                 'Dresses', 'draft')`,
        [productId, businessBId],
      );

      const token = await createTestJwt(userId);

      // Business A must not be able to update Business B's product.
      await request(app.getHttpServer())
        .patch(`/api/catalog/products/${productId}`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessAId)
        .send({
          name: "Unauthorized Product Update",
          status: "active",
        })
        .expect(404);

      // Verify that Business B's product remains completely unchanged.
      const products = await dataSource.query(
        `SELECT id, business_id, product_code, name, category, status
         FROM products
         WHERE id = $1`,
        [productId],
      );

      expect(products).toHaveLength(1);
      expect(products[0]).toMatchObject({
        id: productId,
        business_id: businessBId,
        product_code: "TENANT-B-001",
        name: "Business B Product",
        category: "Dresses",
        status: "draft",
      });
    } finally {
      // Delete test records in foreign-key dependency order.
      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessBId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE user_id = $1",
        [userId],
      );

      await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);

      await dataSource.query("DELETE FROM businesses WHERE id IN ($1, $2)", [
        businessAId,
        businessBId,
      ]);
    }
  });

  it("rejects duplicate product codes within the same business", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const firstProductId = randomUUID();
    const secondProductId = randomUUID();

    try {
      // Create an authorized owner and two products in the same business.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `product-conflict-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Product Conflict Test", `product-conflict-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES
           ($1, $3, 'PRODUCT-001', 'First Product', 'draft'),
           ($2, $3, 'PRODUCT-002', 'Second Product', 'draft')`,
        [firstProductId, secondProductId, businessId],
      );

      const token = await createTestJwt(userId);

      // A business cannot assign an existing product code to another product.
      const response = await request(app.getHttpServer())
        .patch(`/api/catalog/products/${secondProductId}`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          productCode: "PRODUCT-001",
          name: "Unauthorized Rename",
        })
        .expect(409);

      expect(response.body.message).toBe(
        "A product with this code already exists in this business",
      );

      // A failed update must not modify either product.
      const products = await dataSource.query(
        `SELECT id, product_code, name
         FROM products
         WHERE business_id = $1
         ORDER BY product_code`,
        [businessId],
      );

      expect(products).toHaveLength(2);
      expect(products).toEqual([
        {
          id: firstProductId,
          product_code: "PRODUCT-001",
          name: "First Product",
        },
        {
          id: secondProductId,
          product_code: "PRODUCT-002",
          name: "Second Product",
        },
      ]);
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE user_id = $1",
        [userId],
      );

      await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  });

  it("enforces role-based permissions for product updates", async () => {
    const businessId = randomUUID();
    const productId = randomUUID();

    const roles = [
      { role: "owner", expectedStatus: 200 },
      { role: "admin", expectedStatus: 200 },
      { role: "inventory_manager", expectedStatus: 200 },
      { role: "operator", expectedStatus: 403 },
      { role: "viewer", expectedStatus: 403 },
    ] as const;

    const users = roles.map(({ role }) => ({
      role,
      userId: randomUUID(),
    }));

    try {
      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Product Permissions Test", `permissions-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'PERMISSION-001', 'Original Product', 'draft')`,
        [productId, businessId],
      );

      // Assign each synthetic user a different role in the same business.
      for (const { role, userId } of users) {
        await dataSource.query(
          `INSERT INTO users (id, email, status)
           VALUES ($1, $2, 'active')`,
          [userId, `permissions-${userId}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
           VALUES ($1, $2, $3)`,
          [businessId, userId, role],
        );
      }

      for (const { role, expectedStatus } of roles) {
        const user = users.find((entry) => entry.role === role);

        if (!user) {
          throw new Error(`Missing test user for role ${role}`);
        }

        const token = await createTestJwt(user.userId);
        const updatedName = `Updated by ${role}`;

        const response = await request(app.getHttpServer())
          .patch(`/api/catalog/products/${productId}`)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({ name: updatedName })
          .expect(expectedStatus);

        if (expectedStatus === 200) {
          expect(response.body.name).toBe(updatedName);
        } else {
          expect(response.body.statusCode).toBe(403);
        }
      }

      // Denied requests must not overwrite the last authorized update.
      const products = await dataSource.query(
        `SELECT name
         FROM products
         WHERE id = $1 AND business_id = $2`,
        [productId, businessId],
      );

      expect(products).toHaveLength(1);
      expect(products[0].name).toBe("Updated by inventory_manager");
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE business_id = $1",
        [businessId],
      );

      for (const { userId } of users) {
        await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);
      }

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  });
});
