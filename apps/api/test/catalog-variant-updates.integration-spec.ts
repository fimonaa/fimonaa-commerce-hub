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

describe("Catalogue variant updates HTTP integration", () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    // Reject unsafe database configuration before initializing NestJS.
    const safeDatabaseUrl = assertSafeTestDatabase(
      process.env.TEST_DATABASE_URL,
    );

    if (process.env.DATABASE_URL !== safeDatabaseUrl) {
      throw new Error(
        "Catalogue variant update tests must use the isolated test database.",
      );
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");

    // Apply the same request validation rules as the production API.
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);

    // Prevent tests from accessing the operational SKU workbook.
    const configuredWorkbook = app
      .get(ConfigService)
      .get<string>("FIMONAA_SKU_WORKBOOK_PATH");

    const expectedWorkbook = resolve(
      __dirname,
      "fixtures/opening-balance-test.xlsx",
    );

    if (configuredWorkbook !== expectedWorkbook) {
      throw new Error(
        "Catalogue variant update tests must use the synthetic workbook.",
      );
    }

    // Verify the actual database connection before writing test records.
    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      throw new Error(
        "Catalogue variant update tests connected to an unsafe database.",
      );
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it("updates variant details without modifying inventory", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();

    try {
      // Create synthetic records for an authorized business owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `variant-update-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Variant Update Test", `variant-update-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'FIM-DRE-006', 'Evening Dress', 'draft')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, barcode, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'active')`,
        [
          variantId,
          businessId,
          productId,
          "FIM-DRE-006-BLAC-42_44",
          JSON.stringify({ color: "Black", size: "42/44" }),
          "BARCODE-001",
        ],
      );

      const token = await createTestJwt(userId);

      const response = await request(app.getHttpServer())
        .patch(`/api/catalog/variants/${variantId}`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          sku: "FIM-DRE-006-BLAC-46_48",
          attributes: {
            color: "Black",
            size: "46/48",
          },
          barcode: "BARCODE-002",
          status: "draft",
        })
        .expect(200);

      expect(response.body).toMatchObject({
        id: variantId,
        businessId,
        productId,
        sku: "FIM-DRE-006-BLAC-46_48",
        attributes: {
          color: "Black",
          size: "46/48",
        },
        barcode: "BARCODE-002",
        status: "draft",
      });

      // Verify that the updated values were persisted in PostgreSQL.
      const variants = await dataSource.query(
        `SELECT id, business_id, product_id, sku,
                attributes, barcode, status
         FROM product_variants
         WHERE id = $1 AND business_id = $2`,
        [variantId, businessId],
      );

      expect(variants).toHaveLength(1);
      expect(variants[0]).toMatchObject({
        id: variantId,
        business_id: businessId,
        product_id: productId,
        sku: "FIM-DRE-006-BLAC-46_48",
        attributes: {
          color: "Black",
          size: "46/48",
        },
        barcode: "BARCODE-002",
        status: "draft",
      });

      // Catalogue editing must not create inventory stock.
      const inventory = await dataSource.query(
        `SELECT COUNT(*)::int AS count
         FROM inventory_skus
         WHERE business_id = $1`,
        [businessId],
      );

      expect(inventory[0].count).toBe(0);
    } finally {
      // Delete synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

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

  it("preserves unspecified fields and allows clearing the barcode", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();

    const originalSku = "FIM-DRE-007-BLAC-42_44";
    const originalAttributes = {
      color: "Black",
      size: "42/44",
    };

    try {
      // Create an isolated business and an authorized catalogue owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `variant-partial-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Variant Partial Update", `variant-partial-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'FIM-DRE-007', 'Evening Dress', 'active')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, barcode, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'active')`,
        [
          variantId,
          businessId,
          productId,
          originalSku,
          JSON.stringify(originalAttributes),
          "EXISTING-BARCODE",
        ],
      );

      const token = await createTestJwt(userId);
      const endpoint = `/api/catalog/variants/${variantId}`;

      // Updating one field must preserve all unspecified variant fields.
      const statusResponse = await request(app.getHttpServer())
        .patch(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ status: "draft" })
        .expect(200);

      expect(statusResponse.body).toMatchObject({
        id: variantId,
        businessId,
        productId,
        sku: originalSku,
        attributes: originalAttributes,
        barcode: "EXISTING-BARCODE",
        status: "draft",
      });

      // Explicit null clears the barcode without changing the SKU or attributes.
      const barcodeResponse = await request(app.getHttpServer())
        .patch(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ barcode: null })
        .expect(200);

      expect(barcodeResponse.body).toMatchObject({
        id: variantId,
        businessId,
        productId,
        sku: originalSku,
        attributes: originalAttributes,
        barcode: null,
        status: "draft",
      });

      // Confirm that both partial updates were persisted.
      const variants = await dataSource.query(
        `SELECT business_id, product_id, sku, attributes, barcode, status
         FROM product_variants
         WHERE id = $1 AND business_id = $2`,
        [variantId, businessId],
      );

      expect(variants).toHaveLength(1);
      expect(variants[0]).toMatchObject({
        business_id: businessId,
        product_id: productId,
        sku: originalSku,
        attributes: originalAttributes,
        barcode: null,
        status: "draft",
      });
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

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

  it("rejects invalid variant updates without changing persisted data", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();

    const originalSku = "FIM-DRE-008-BLAC-42_44";
    const originalAttributes = {
      color: "Black",
      size: "42/44",
    };

    try {
      // Create synthetic catalogue records for an authorized owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `variant-validation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Variant Validation Test",
          `variant-validation-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'FIM-DRE-008', 'Evening Dress', 'active')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, barcode, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'active')`,
        [
          variantId,
          businessId,
          productId,
          originalSku,
          JSON.stringify(originalAttributes),
          "BARCODE-008",
        ],
      );

      const token = await createTestJwt(userId);
      const endpoint = `/api/catalog/variants/${variantId}`;

      const invalidPayloads = [
        {},
        { sku: "" },
        { sku: "   " },
        { sku: null },
        { sku: 123 },
        { attributes: null },
        { attributes: [] },
        { barcode: "" },
        { barcode: 123 },
        { status: "published" },
        { status: null },
        { unknownField: "not-allowed" },
      ];

      // Every invalid request must be rejected before changing the variant.
      for (const payload of invalidPayloads) {
        await request(app.getHttpServer())
          .patch(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send(payload)
          .expect(400);
      }

      // Reject malformed variant identifiers before invoking the service.
      await request(app.getHttpServer())
        .patch("/api/catalog/variants/not-a-uuid")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ status: "draft" })
        .expect(400);

      // Invalid requests must leave the original database record untouched.
      const variants = await dataSource.query(
        `SELECT business_id, product_id, sku, attributes, barcode, status
         FROM product_variants
         WHERE id = $1 AND business_id = $2`,
        [variantId, businessId],
      );

      expect(variants).toHaveLength(1);
      expect(variants[0]).toMatchObject({
        business_id: businessId,
        product_id: productId,
        sku: originalSku,
        attributes: originalAttributes,
        barcode: "BARCODE-008",
        status: "active",
      });
    } finally {
      // Clean up only the synthetic records created by this test.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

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

  it("rejects duplicate variant SKUs within the same business", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();
    const firstVariantId = randomUUID();
    const secondVariantId = randomUUID();

    const firstSku = "FIM-DRE-009-BLAC-42_44";
    const secondSku = "FIM-DRE-009-BLAC-46_48";

    try {
      // Create an authorized owner and two variants in one business.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `variant-duplicate-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Variant Duplicate Test",
          `variant-duplicate-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'FIM-DRE-009', 'Evening Dress', 'active')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, status)
         VALUES
           ($1, $3, $4, $5, '{}'::jsonb, 'active'),
           ($2, $3, $4, $6, '{}'::jsonb, 'active')`,
        [
          firstVariantId,
          secondVariantId,
          businessId,
          productId,
          firstSku,
          secondSku,
        ],
      );

      const token = await createTestJwt(userId);

      // PostgreSQL must prevent assigning an existing SKU to another variant.
      const response = await request(app.getHttpServer())
        .patch(`/api/catalog/variants/${secondVariantId}`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ sku: firstSku })
        .expect(409);

      expect(response.body.message).toBe(
        "A variant with this SKU already exists in this business",
      );

      // A rejected update must preserve both original SKU identifiers.
      const variants: Array<{ id: string; sku: string }> =
        await dataSource.query(
          `SELECT id, sku
           FROM product_variants
           WHERE business_id = $1
             AND id IN ($2, $3)`,
          [businessId, firstVariantId, secondVariantId],
        );

      expect(variants).toHaveLength(2);
      expect(
        Object.fromEntries(
          variants.map((variant) => [variant.id, variant.sku]),
        ),
      ).toEqual({
        [firstVariantId]: firstSku,
        [secondVariantId]: secondSku,
      });
    } finally {
      // Remove only this test's synthetic records.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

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

  it("prevents updating variants belonging to another business", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();

    const originalSku = "FIM-DRE-010-BLAC-42_44";

    try {
      // The user belongs only to Business A.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `variant-isolation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES
           ($1, 'Variant Isolation A', $3, 'active'),
           ($2, 'Variant Isolation B', $4, 'active')`,
        [
          businessAId,
          businessBId,
          `variant-isolation-a-${businessAId}`,
          `variant-isolation-b-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessAId, userId],
      );

      // The target product and variant belong exclusively to Business B.
      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'FIM-DRE-010', 'Protected Dress', 'active')`,
        [productId, businessBId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, barcode, status)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, 'ORIGINAL-BARCODE', 'active')`,
        [variantId, businessBId, productId, originalSku],
      );

      const token = await createTestJwt(userId);
      const endpoint = `/api/catalog/variants/${variantId}`;

      // Business A cannot update a variant owned by Business B.
      await request(app.getHttpServer())
        .patch(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessAId)
        .send({
          sku: "UNAUTHORIZED-SKU",
          barcode: "UNAUTHORIZED-BARCODE",
        })
        .expect(404);

      // A user without membership cannot establish Business B as their
      // authenticated business context.
      await request(app.getHttpServer())
        .patch(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessBId)
        .send({ status: "archived" })
        .expect(401);

      // Confirm that neither request changed Business B's variant.
      const variants = await dataSource.query(
        `SELECT business_id, product_id, sku, barcode, status
         FROM product_variants
         WHERE id = $1`,
        [variantId],
      );

      expect(variants).toHaveLength(1);
      expect(variants[0]).toMatchObject({
        business_id: businessBId,
        product_id: productId,
        sku: originalSku,
        barcode: "ORIGINAL-BARCODE",
        status: "active",
      });
    } finally {
      // Delete child records before their parent business records.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessBId],
      );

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

  it("enforces role-based permissions for variant updates", async () => {
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();

    const roles = [
      { role: "owner", expectedStatus: 200 },
      { role: "admin", expectedStatus: 200 },
      { role: "inventory_manager", expectedStatus: 200 },
      { role: "operator", expectedStatus: 403 },
      { role: "viewer", expectedStatus: 403 },
    ] as const;

    const users = roles.map(({ role }) => ({
      id: randomUUID(),
      role,
    }));

    const originalSku = "FIM-DRE-011-BLAC-42_44";

    try {
      // Create one business with members representing every supported role.
      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Variant RBAC Test", `variant-rbac-${businessId}`],
      );

      for (const user of users) {
        await dataSource.query(
          `INSERT INTO users (id, email, status)
           VALUES ($1, $2, 'active')`,
          [user.id, `variant-rbac-${user.id}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
           VALUES ($1, $2, $3)`,
          [businessId, user.id, user.role],
        );
      }

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'FIM-DRE-011', 'Evening Dress', 'active')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, status)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')`,
        [variantId, businessId, productId, originalSku],
      );

      const endpoint = `/api/catalog/variants/${variantId}`;

      for (const user of users) {
        const expectedStatus = roles.find(
          ({ role }) => role === user.role,
        )!.expectedStatus;

        const token = await createTestJwt(user.id);

        // Each request uses a real membership role from the database.
        await request(app.getHttpServer())
          .patch(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({ status: "draft" })
          .expect(expectedStatus);
      }

      // Authorized updates must not alter identifiers or ownership.
      const variants = await dataSource.query(
        `SELECT business_id, product_id, sku, status
         FROM product_variants
         WHERE id = $1`,
        [variantId],
      );

      expect(variants).toHaveLength(1);
      expect(variants[0]).toMatchObject({
        business_id: businessId,
        product_id: productId,
        sku: originalSku,
        status: "draft",
      });
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id = $1",
        [businessId],
      );

      await dataSource.query("DELETE FROM products WHERE business_id = $1", [
        businessId,
      ]);

      await dataSource.query(
        "DELETE FROM business_memberships WHERE business_id = $1",
        [businessId],
      );

      for (const user of users) {
        await dataSource.query("DELETE FROM users WHERE id = $1", [user.id]);
      }

      await dataSource.query("DELETE FROM businesses WHERE id = $1", [
        businessId,
      ]);
    }
  });

  it("protects linked inventory SKUs while allowing safe variant updates", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const inventoryId = randomUUID();
    const sku = `LINKED-${randomUUID()}`;

    try {
      // Create an authorized business owner and catalogue records.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `linked-update-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
        [businessId, "Linked Variant Update", `linked-update-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'LINKED-TEST', 'Linked Variant Product', 'active')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, barcode, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'active')`,
        [
          variantId,
          businessId,
          productId,
          sku,
          JSON.stringify({ color: "Black", size: "42/44" }),
          "ORIGINAL-BARCODE",
        ],
      );

      // Use known quantities to detect unintended inventory changes.
      await dataSource.query(
        `INSERT INTO inventory_skus
           (id, business_id, sku, product_name, initial_stock,
            available_stock, source_sheet, source_row)
         VALUES ($1, $2, $3, 'Linked Variant Product', 20, 13,
                 'Integration Test', 1)`,
        [inventoryId, businessId, sku],
      );

      const token = await createTestJwt(userId);
      const endpoint = `/api/catalog/variants/${variantId}`;

      // Establish the relationship through the existing API.
      await request(app.getHttpServer())
        .post(`${endpoint}/inventory-link`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .expect(200);

      // Changing the SKU must not break an existing inventory relationship.
      const conflictResponse = await request(app.getHttpServer())
        .patch(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ sku: `${sku}-CHANGED` })
        .expect(409);

      expect(conflictResponse.body.message).toBe(
        "Cannot change the SKU of a variant linked to inventory",
      );

      // Non-SKU fields must remain editable on linked variants.
      const updateResponse = await request(app.getHttpServer())
        .patch(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          attributes: {
            color: "Black",
            size: "46/48",
          },
          barcode: "UPDATED-BARCODE",
          status: "draft",
        })
        .expect(200);

      expect(updateResponse.body).toMatchObject({
        id: variantId,
        businessId,
        productId,
        sku,
        attributes: {
          color: "Black",
          size: "46/48",
        },
        barcode: "UPDATED-BARCODE",
        status: "draft",
      });

      // The variant and its inventory link must retain their identifiers.
      const variants = await dataSource.query(
        `SELECT sku, attributes, barcode, status
         FROM product_variants
         WHERE id = $1 AND business_id = $2`,
        [variantId, businessId],
      );

      expect(variants).toHaveLength(1);
      expect(variants[0]).toMatchObject({
        sku,
        attributes: {
          color: "Black",
          size: "46/48",
        },
        barcode: "UPDATED-BARCODE",
        status: "draft",
      });

      const links = await dataSource.query(
        `SELECT variant_id, inventory_sku_id
         FROM catalog_inventory_links
         WHERE business_id = $1 AND variant_id = $2`,
        [businessId, variantId],
      );

      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({
        variant_id: variantId,
        inventory_sku_id: inventoryId,
      });

      // Catalogue edits must not change stock or create movements.
      const inventory = await dataSource.query(
        `SELECT sku, initial_stock, available_stock
         FROM inventory_skus
         WHERE id = $1 AND business_id = $2`,
        [inventoryId, businessId],
      );

      expect(inventory).toHaveLength(1);
      expect(inventory[0]).toMatchObject({
        sku,
        initial_stock: 20,
        available_stock: 13,
      });

      const movements: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
         FROM inventory_movements
         WHERE business_id = $1 AND sku = $2`,
        [businessId, sku],
      );

      expect(movements[0].count).toBe(0);
    } finally {
      // Remove dependent relationships before catalogue and inventory records.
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
});
