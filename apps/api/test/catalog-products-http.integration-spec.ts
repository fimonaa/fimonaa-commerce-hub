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

describe("Catalogue products HTTP integration", () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    // Refuse to initialize the application against an unsafe database.
    const safeDatabaseUrl = assertSafeTestDatabase(
      process.env.TEST_DATABASE_URL,
    );

    if (process.env.DATABASE_URL !== safeDatabaseUrl) {
      throw new Error(
        "Catalogue HTTP tests must use the isolated test database.",
      );
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");

    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);

    // Prevent tests from using Fimonaa's operational workbook.
    const configuredWorkbook = app
      .get(ConfigService)
      .get<string>("FIMONAA_SKU_WORKBOOK_PATH");

    const expectedWorkbook = resolve(
      __dirname,
      "fixtures/opening-balance-test.xlsx",
    );

    if (configuredWorkbook !== expectedWorkbook) {
      throw new Error("Catalogue HTTP tests must use the synthetic workbook.");
    }

    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      throw new Error("Catalogue HTTP tests connected to an unsafe database.");
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it("rejects unauthenticated catalogue requests", async () => {
    await request(app.getHttpServer()).get("/api/catalog/products").expect(401);
  });

  it("rejects authenticated requests without business context", async () => {
    const token = await createTestJwt(randomUUID());

    await request(app.getHttpServer())
      .get("/api/catalog/products")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
  });

  it("rejects malformed business identifiers", async () => {
    const token = await createTestJwt(randomUUID());

    await request(app.getHttpServer())
      .get("/api/catalog/products")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Business-Id", "invalid-business-id")
      .expect(401);
  });

  it("isolates product listings between businesses", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();

    try {
      // Create synthetic identities and business memberships.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `catalog-test-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES
           ($1, 'Catalogue Business A', $3, 'active'),
           ($2, 'Catalogue Business B', $4, 'active')`,
        [
          businessAId,
          businessBId,
          `catalog-test-${businessAId}`,
          `catalog-test-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES
           ($1, $3, 'owner'),
           ($2, $3, 'owner')`,
        [businessAId, businessBId, userId],
      );

      // The same product code is valid in different businesses.
      await dataSource.query(
        `INSERT INTO products
           (business_id, product_code, name, category, status)
         VALUES
           ($1, 'SHARED-001', 'Business A Dress', 'Dresses', 'active'),
           ($2, 'SHARED-001', 'Business B Jewellery', 'Jewellery', 'active')`,
        [businessAId, businessBId],
      );

      const token = await createTestJwt(userId);

      const responseA = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessAId)
        .expect(200);

      const responseB = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessBId)
        .expect(200);

      expect(responseA.body.meta.totalItems).toBe(1);
      expect(responseB.body.meta.totalItems).toBe(1);

      expect(responseA.body.data[0]).toMatchObject({
        productCode: "SHARED-001",
        name: "Business A Dress",
        category: "Dresses",
        variantCount: 0,
      });

      expect(responseB.body.data[0]).toMatchObject({
        productCode: "SHARED-001",
        name: "Business B Jewellery",
        category: "Jewellery",
        variantCount: 0,
      });

      // Searching must never reveal another business's products.
      const isolatedSearch = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .query({ search: "Business B Jewellery" })
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessAId)
        .expect(200);

      expect(isolatedSearch.body.data).toEqual([]);
      expect(isolatedSearch.body.meta.totalItems).toBe(0);
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM products WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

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

  it("rejects invalid catalogue query parameters", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create an authenticated business context for validation tests.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-validation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Catalogue Validation Test",
          `catalog-validation-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const token = await createTestJwt(userId);

      const invalidQueries = [
        { page: 0 },
        { page: -1 },
        { page: "invalid" },
        { limit: 0 },
        { limit: 101 },
        { limit: "invalid" },
        { status: "invalid_status" },
        { unknownParameter: "value" },
        { search: "x".repeat(101) },
      ];

      // Invalid inputs must be rejected before reaching the service.
      for (const invalidQuery of invalidQueries) {
        await request(app.getHttpServer())
          .get("/api/catalog/products")
          .query(invalidQuery)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .expect(400);
      }
    } finally {
      // Clean up synthetic identities from the isolated test database.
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

  it("returns paginated products with correct variant counts", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create synthetic records exclusively in the isolated test database.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-pagination-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Catalogue Pagination Test",
          `catalog-pagination-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const productIds = [randomUUID(), randomUUID(), randomUUID()];

      // Use fixed timestamps to verify deterministic pagination.
      for (let index = 0; index < productIds.length; index++) {
        await dataSource.query(
          `INSERT INTO products
           (id, business_id, product_code, name, status, created_at)
         VALUES ($1, $2, $3, $4, 'active', $5)`,
          [
            productIds[index],
            businessId,
            `TEST-${index + 1}`,
            `Test Product ${index + 1}`,
            new Date(Date.UTC(2026, 11, index + 1)),
          ],
        );
      }

      // Associate two variants with the newest product.
      await dataSource.query(
        `INSERT INTO product_variants
         (business_id, product_id, sku, attributes)
       VALUES
         ($1, $2, 'TEST-VARIANT-001', $3::jsonb),
         ($1, $2, 'TEST-VARIANT-002', $4::jsonb)`,
        [
          businessId,
          productIds[2],
          JSON.stringify({ size: "M", color: "Black" }),
          JSON.stringify({ size: "L", color: "Black" }),
        ],
      );

      const token = await createTestJwt(userId);

      const firstPage = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .query({ page: 1, limit: 2 })
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .expect(200);

      expect(firstPage.body.meta).toEqual({
        page: 1,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
      });

      expect(firstPage.body.data).toHaveLength(2);

      expect(firstPage.body.data[0]).toMatchObject({
        id: productIds[2],
        name: "Test Product 3",
        variantCount: 2,
      });

      expect(firstPage.body.data[1]).toMatchObject({
        id: productIds[1],
        name: "Test Product 2",
        variantCount: 0,
      });

      const secondPage = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .query({ page: 2, limit: 2 })
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .expect(200);

      expect(secondPage.body.meta).toEqual({
        page: 2,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
      });

      expect(secondPage.body.data).toHaveLength(1);

      expect(secondPage.body.data[0]).toMatchObject({
        id: productIds[0],
        name: "Test Product 1",
        variantCount: 0,
      });

      // The same product must never appear on multiple pages.
      const returnedIds = [
        ...firstPage.body.data.map((product: { id: string }) => product.id),
        ...secondPage.body.data.map((product: { id: string }) => product.id),
      ];

      expect(new Set(returnedIds).size).toBe(3);
    } finally {
      // Delete dependent records before their parent products.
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

  it.each(["owner", "admin", "inventory_manager", "operator", "viewer"])(
    "allows %s to view their business catalogue",
    async (role) => {
      const userId = randomUUID();
      const businessId = randomUUID();

      try {
        // Create an isolated user and business for this role.
        await dataSource.query(
          `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
          [userId, `catalog-role-${userId}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
          [businessId, "Catalogue Role Test", `catalog-role-${businessId}`],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, $3)`,
          [businessId, userId, role],
        );

        // Each role must see only products from its own business.
        await dataSource.query(
          `INSERT INTO products
         (business_id, product_code, name, status)
       VALUES ($1, 'ROLE-001', 'Role Test Product', 'active')`,
          [businessId],
        );

        const token = await createTestJwt(userId);

        const response = await request(app.getHttpServer())
          .get("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .expect(200);

        expect(response.body.meta.totalItems).toBe(1);

        expect(response.body.data).toHaveLength(1);

        expect(response.body.data[0]).toMatchObject({
          productCode: "ROLE-001",
          name: "Role Test Product",
          status: "active",
        });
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
    },
  );

  it("rejects access to a business without membership", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();

    try {
      // The user belongs exclusively to Business A.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-membership-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES
         ($1, 'Catalogue Membership A', $3, 'active'),
         ($2, 'Catalogue Membership B', $4, 'active')`,
        [
          businessAId,
          businessBId,
          `catalog-membership-${businessAId}`,
          `catalog-membership-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessAId, userId],
      );

      // Create a product that must remain inaccessible to this user.
      await dataSource.query(
        `INSERT INTO products
         (business_id, product_code, name, status)
       VALUES ($1, 'PRIVATE-001', 'Private Business B Product', 'active')`,
        [businessBId],
      );

      const token = await createTestJwt(userId);

      // Confirm the user can access their authorized business.
      const authorizedResponse = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessAId)
        .expect(200);

      expect(authorizedResponse.body.meta.totalItems).toBe(0);

      // Changing the business header must not bypass membership checks.
      const unauthorizedResponse = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessBId)
        .expect(401);

      expect(unauthorizedResponse.body.message).toBe(
        "Business membership required",
      );
    } finally {
      // Remove synthetic records in dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM products WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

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
  it("revokes catalogue access when a user is disabled", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create an active user with valid business membership.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-revocation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Catalogue Revocation Test",
          `catalog-revocation-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const token = await createTestJwt(userId);

      // Confirm the user initially has catalogue access.
      await request(app.getHttpServer())
        .get("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .expect(200);

      // Disable the user without invalidating or replacing their JWT.
      await dataSource.query(
        `UPDATE users
       SET status = 'disabled'
       WHERE id = $1`,
        [userId],
      );

      // The authentication guard must check current account status.
      const response = await request(app.getHttpServer())
        .get("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .expect(401);

      expect(response.body.message).toBe("User is not active");
    } finally {
      // Remove synthetic records from the isolated test database.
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

  it.each(["suspended", "archived"])(
    "rejects catalogue access when a business is %s",
    async (businessStatus) => {
      const userId = randomUUID();
      const businessId = randomUUID();

      try {
        // Create an active user belonging to an inactive business.
        await dataSource.query(
          `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
          [userId, `catalog-business-status-${userId}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, $4)`,
          [
            businessId,
            "Catalogue Business Status Test",
            `catalog-business-status-${businessId}`,
            businessStatus,
          ],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
          [businessId, userId],
        );

        const token = await createTestJwt(userId);

        // Valid authentication and membership must not bypass
        // the business lifecycle restrictions.
        const response = await request(app.getHttpServer())
          .get("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .expect(401);

        expect(response.body.message).toBe("Business is not active");
      } finally {
        // Clean up synthetic records in dependency order.
        await dataSource.query(
          "DELETE FROM business_memberships WHERE user_id = $1",
          [userId],
        );

        await dataSource.query("DELETE FROM users WHERE id = $1", [userId]);

        await dataSource.query("DELETE FROM businesses WHERE id = $1", [
          businessId,
        ]);
      }
    },
  );

  it("allows an owner to create a draft product within their business", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create an isolated business and its owner.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-create-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [businessId, "Catalogue Creation Test", `catalog-create-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const token = await createTestJwt(userId);

      const response = await request(app.getHttpServer())
        .post("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          name: "Elegant Evening Dress",
          productCode: "FIM-DRE-006",
          category: "Dresses",
          description: "An elegant dress for special occasions.",
        })
        .expect(201);

      // Product ownership and draft status are controlled by the backend.
      expect(response.body).toMatchObject({
        businessId,
        name: "Elegant Evening Dress",
        productCode: "FIM-DRE-006",
        category: "Dresses",
        description: "An elegant dress for special occasions.",
        status: "draft",
      });

      expect(response.body.id).toEqual(expect.any(String));

      // Confirm the product was persisted under the correct business.
      const products = await dataSource.query(
        `SELECT id, business_id, product_code, name, status
       FROM products
       WHERE id = $1`,
        [response.body.id],
      );

      expect(products).toHaveLength(1);

      expect(products[0]).toMatchObject({
        id: response.body.id,
        business_id: businessId,
        product_code: "FIM-DRE-006",
        name: "Elegant Evening Dress",
        status: "draft",
      });

      // Product creation must not automatically create inventory records.
      const inventoryRows = await dataSource.query(
        `SELECT COUNT(*)::int AS count
       FROM inventory_skus
       WHERE business_id = $1`,
        [businessId],
      );

      expect(inventoryRows[0].count).toBe(0);
    } finally {
      // Clean up synthetic records in foreign-key dependency order.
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
  it.each([
    { role: "admin", expectedStatus: 201 },
    { role: "inventory_manager", expectedStatus: 201 },
    { role: "operator", expectedStatus: 403 },
    { role: "viewer", expectedStatus: 403 },
  ])(
    "enforces product creation permissions for $role",
    async ({ role, expectedStatus }) => {
      const userId = randomUUID();
      const businessId = randomUUID();

      try {
        // Create a separate business membership for each tested role.
        await dataSource.query(
          `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
          [userId, `catalog-create-role-${userId}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
          [
            businessId,
            "Catalogue Creation Permissions Test",
            `catalog-create-role-${businessId}`,
          ],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, $3)`,
          [businessId, userId, role],
        );

        const token = await createTestJwt(userId);

        const response = await request(app.getHttpServer())
          .post("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({
            name: "Permission Test Product",
            productCode: "PERMISSION-001",
            category: "General",
          })
          .expect(expectedStatus);

        if (expectedStatus === 201) {
          expect(response.body).toMatchObject({
            businessId,
            name: "Permission Test Product",
            status: "draft",
          });
        }

        // Confirm that unauthorized requests cannot persist products.
        const productRows: Array<{ count: number }> = await dataSource.query(
          `SELECT COUNT(*)::int AS count
           FROM products
           WHERE business_id = $1`,
          [businessId],
        );

        expect(productRows[0].count).toBe(expectedStatus === 201 ? 1 : 0);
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
    },
  );

  it("rejects duplicate product codes within the same business", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create an authorized owner in the isolated test database.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-duplicate-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Catalogue Duplicate Test",
          `catalog-duplicate-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const token = await createTestJwt(userId);

      const createProduct = (name: string) =>
        request(app.getHttpServer())
          .post("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({
            name,
            productCode: "DUPLICATE-001",
            category: "General",
          });

      // The first product should be created successfully.
      const firstResponse = await createProduct("Original Product").expect(201);

      expect(firstResponse.body).toMatchObject({
        businessId,
        productCode: "DUPLICATE-001",
        name: "Original Product",
        status: "draft",
      });

      // A second product with the same code must be rejected.
      const duplicateResponse =
        await createProduct("Duplicate Product").expect(409);

      expect(duplicateResponse.body.message).toBe(
        "A product with this code already exists in this business",
      );

      // Confirm the original product remains unchanged.
      const products = await dataSource.query(
        `SELECT id, name, product_code
       FROM products
       WHERE business_id = $1`,
        [businessId],
      );

      expect(products).toHaveLength(1);

      expect(products[0]).toMatchObject({
        id: firstResponse.body.id,
        name: "Original Product",
        product_code: "DUPLICATE-001",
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

  it("rejects invalid product creation requests", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create an authorized owner in the isolated test database.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-validation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Catalogue Creation Validation Test",
          `catalog-create-validation-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const token = await createTestJwt(userId);

      const invalidPayloads = [
        {},
        { name: "" },
        { name: "   " },
        { name: 123 },
        { name: null },
        { name: "x".repeat(256) },
        { name: "Valid Product", productCode: "" },
        { name: "Valid Product", productCode: "   " },
        { name: "Valid Product", productCode: 123 },
        { name: "Valid Product", productCode: "x".repeat(101) },
        { name: "Valid Product", category: 123 },
        { name: "Valid Product", category: "x".repeat(151) },
        { name: "Valid Product", description: 123 },
        { name: "Valid Product", description: "x".repeat(10001) },

        // Clients must never control business ownership or initial status.
        { name: "Valid Product", businessId: randomUUID() },
        { name: "Valid Product", status: "active" },
        { name: "Valid Product", unknownField: "unexpected" },
      ];

      // Every invalid request must fail before reaching persistence.
      for (const payload of invalidPayloads) {
        await request(app.getHttpServer())
          .post("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send(payload)
          .expect(400);
      }

      // Rejected requests must not create any products.
      const rows: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
       FROM products
       WHERE business_id = $1`,
        [businessId],
      );

      expect(rows[0].count).toBe(0);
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

  it("creates products with optional fields and normalizes text input", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();

    try {
      // Create an authorized owner in the isolated test database.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-optional-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [
          businessId,
          "Catalogue Optional Fields Test",
          `catalog-optional-${businessId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      const token = await createTestJwt(userId);

      // A product name is the only mandatory field.
      const minimalResponse = await request(app.getHttpServer())
        .post("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          name: "  Minimal Product  ",
        })
        .expect(201);

      expect(minimalResponse.body).toMatchObject({
        businessId,
        name: "Minimal Product",
        productCode: null,
        category: null,
        description: null,
        status: "draft",
      });

      // Text fields should be trimmed before persistence.
      const completeResponse = await request(app.getHttpServer())
        .post("/api/catalog/products")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          name: "  Premium Product  ",
          productCode: "  PREMIUM-001  ",
          category: "  Home Decor  ",
          description: "  Premium handcrafted product.  ",
        })
        .expect(201);

      expect(completeResponse.body).toMatchObject({
        businessId,
        name: "Premium Product",
        productCode: "PREMIUM-001",
        category: "Home Decor",
        description: "Premium handcrafted product.",
        status: "draft",
      });

      // Verify that normalized values were stored in PostgreSQL.
      const rows = await dataSource.query(
        `SELECT name, product_code, category, description
       FROM products
       WHERE business_id = $1
       ORDER BY name`,
        [businessId],
      );

      expect(rows).toHaveLength(2);

      expect(rows).toEqual([
        {
          name: "Minimal Product",
          product_code: null,
          category: null,
          description: null,
        },
        {
          name: "Premium Product",
          product_code: "PREMIUM-001",
          category: "Home Decor",
          description: "Premium handcrafted product.",
        },
      ]);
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

  it("allows different businesses to create products with the same code", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();

    try {
      // One user owns two businesses with independent catalogues.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-cross-business-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES
         ($1, 'Catalogue Business A', $3, 'active'),
         ($2, 'Catalogue Business B', $4, 'active')`,
        [
          businessAId,
          businessBId,
          `catalog-cross-business-${businessAId}`,
          `catalog-cross-business-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES
         ($1, $3, 'owner'),
         ($2, $3, 'owner')`,
        [businessAId, businessBId, userId],
      );

      const token = await createTestJwt(userId);

      const createProduct = (businessId: string, name: string) =>
        request(app.getHttpServer())
          .post("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({
            name,
            productCode: "SHARED-001",
          });

      // Product codes are unique within a business, not globally.
      const responseA = await createProduct(
        businessAId,
        "Business A Product",
      ).expect(201);

      const responseB = await createProduct(
        businessBId,
        "Business B Product",
      ).expect(201);

      expect(responseA.body).toMatchObject({
        businessId: businessAId,
        productCode: "SHARED-001",
        name: "Business A Product",
        status: "draft",
      });

      expect(responseB.body).toMatchObject({
        businessId: businessBId,
        productCode: "SHARED-001",
        name: "Business B Product",
        status: "draft",
      });

      expect(responseA.body.id).not.toBe(responseB.body.id);

      // Verify that each business sees only its own product.
      for (const [businessId, expectedProductId] of [
        [businessAId, responseA.body.id],
        [businessBId, responseB.body.id],
      ]) {
        const response = await request(app.getHttpServer())
          .get("/api/catalog/products")
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .expect(200);

        expect(response.body.meta.totalItems).toBe(1);
        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0].id).toBe(expectedProductId);
      }

      // Both records must coexist in PostgreSQL.
      const rows = await dataSource.query(
        `SELECT id, business_id, product_code
       FROM products
       WHERE business_id IN ($1, $2)`,
        [businessAId, businessBId],
      );

      expect(rows).toHaveLength(2);
      expect(
        rows.every(
          (row: { product_code: string }) => row.product_code === "SHARED-001",
        ),
      ).toBe(true);
    } finally {
      // Remove synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM products WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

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

  it("allows an owner to create a product variant without modifying inventory", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();

    try {
      // Create synthetic business records in the isolated test database.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `catalog-variant-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [businessId, "Catalogue Variant Test", `catalog-variant-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products
         (id, business_id, product_code, name, status)
       VALUES ($1, $2, 'FIM-DRE-006', 'Elegant Evening Dress', 'draft')`,
        [productId, businessId],
      );

      const token = await createTestJwt(userId);

      // Creating a catalogue variant must not create inventory stock.
      const response = await request(app.getHttpServer())
        .post(`/api/catalog/products/${productId}/variants`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({
          sku: "FIM-DRE-006-BLAC-42_44",
          attributes: {
            color: "Black",
            size: "42/44",
          },
          barcode: "8901234567890",
        })
        .expect(201);

      expect(response.body).toMatchObject({
        businessId,
        productId,
        sku: "FIM-DRE-006-BLAC-42_44",
        attributes: {
          color: "Black",
          size: "42/44",
        },
        barcode: "8901234567890",
        status: "active",
      });

      expect(response.body.id).toEqual(expect.any(String));

      // Verify that the variant was persisted correctly.
      const variants = await dataSource.query(
        `SELECT id, business_id, product_id, sku,
              attributes, barcode, status
       FROM product_variants
       WHERE id = $1`,
        [response.body.id],
      );

      expect(variants).toHaveLength(1);

      expect(variants[0]).toMatchObject({
        id: response.body.id,
        business_id: businessId,
        product_id: productId,
        sku: "FIM-DRE-006-BLAC-42_44",
        attributes: {
          color: "Black",
          size: "42/44",
        },
        barcode: "8901234567890",
        status: "active",
      });

      // Confirm that no inventory SKU was automatically created.
      const inventoryRows: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
         FROM inventory_skus
         WHERE business_id = $1`,
        [businessId],
      );

      expect(inventoryRows[0].count).toBe(0);
    } finally {
      // Delete dependent records before their parent records.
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

  it("prevents creating variants under another business product", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();
    const productBId = randomUUID();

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
          `variant-isolation-${businessAId}`,
          `variant-isolation-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessAId, userId],
      );

      // This product belongs exclusively to Business B.
      await dataSource.query(
        `INSERT INTO products
         (id, business_id, product_code, name, status)
       VALUES ($1, $2, 'PRIVATE-001', 'Private Product', 'draft')`,
        [productBId, businessBId],
      );

      const token = await createTestJwt(userId);

      // A valid Business A membership cannot authorize writes to Business B.
      const response = await request(app.getHttpServer())
        .post(`/api/catalog/products/${productBId}/variants`)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessAId)
        .send({
          sku: "PRIVATE-VARIANT-001",
          attributes: {
            material: "Cotton",
          },
        })
        .expect(404);

      expect(response.body.message).toBe("Product not found in this business");

      // Confirm the rejected request did not create a variant.
      const rows: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
       FROM product_variants
       WHERE product_id = $1`,
        [productBId],
      );

      expect(rows[0].count).toBe(0);
    } finally {
      // Clean up synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM products WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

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

  it("rejects duplicate variant SKUs across products in the same business", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productAId = randomUUID();
    const productBId = randomUUID();

    try {
      // Create an authorized owner and two products in one business.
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
       VALUES
         ($1, $3, 'PRODUCT-A', 'Product A', 'draft'),
         ($2, $3, 'PRODUCT-B', 'Product B', 'draft')`,
        [productAId, productBId, businessId],
      );

      const token = await createTestJwt(userId);

      const createVariant = (productId: string) =>
        request(app.getHttpServer())
          .post(`/api/catalog/products/${productId}/variants`)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({
            sku: "SHARED-VARIANT-001",
            attributes: {
              color: "Black",
            },
          });

      // The first variant should be created successfully.
      const firstResponse = await createVariant(productAId).expect(201);

      expect(firstResponse.body).toMatchObject({
        businessId,
        productId: productAId,
        sku: "SHARED-VARIANT-001",
        status: "active",
      });

      // The same SKU cannot be assigned to another product.
      const duplicateResponse = await createVariant(productBId).expect(409);

      expect(duplicateResponse.body.message).toBe(
        "A variant with this SKU already exists in this business",
      );

      // Confirm only the original variant exists.
      const variants = await dataSource.query(
        `SELECT id, product_id, sku
       FROM product_variants
       WHERE business_id = $1`,
        [businessId],
      );

      expect(variants).toHaveLength(1);

      expect(variants[0]).toMatchObject({
        id: firstResponse.body.id,
        product_id: productAId,
        sku: "SHARED-VARIANT-001",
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

  it.each([
    ["owner", 201],
    ["admin", 201],
    ["inventory_manager", 201],
    ["operator", 403],
    ["viewer", 403],
  ] as const)(
    "enforces variant creation permissions for %s",
    async (role, expectedStatus) => {
      const userId = randomUUID();
      const businessId = randomUUID();
      const productId = randomUUID();

      try {
        // Create an isolated business and assign the role being tested.
        await dataSource.query(
          `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
          [userId, `variant-role-${userId}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
          [businessId, "Variant Permission Test", `variant-role-${businessId}`],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, $3)`,
          [businessId, userId, role],
        );

        await dataSource.query(
          `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, 'ROLE-TEST', 'Role Test Product', 'draft')`,
          [productId, businessId],
        );

        const token = await createTestJwt(userId);

        const response = await request(app.getHttpServer())
          .post(`/api/catalog/products/${productId}/variants`)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send({
            sku: `ROLE-${role.toUpperCase()}-001`,
            attributes: {
              material: "Cotton",
            },
          })
          .expect(expectedStatus);

        if (expectedStatus === 201) {
          expect(response.body).toMatchObject({
            businessId,
            productId,
            sku: `ROLE-${role.toUpperCase()}-001`,
            status: "active",
          });
        }

        // Authorized roles create one variant; restricted roles create none.
        const rows: Array<{ count: number }> = await dataSource.query(
          `SELECT COUNT(*)::int AS count
         FROM product_variants
         WHERE business_id = $1`,
          [businessId],
        );

        expect(rows[0].count).toBe(expectedStatus === 201 ? 1 : 0);
      } finally {
        // Clean up synthetic records in foreign-key dependency order.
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
    },
  );

  it("rejects invalid product variant creation requests", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();

    try {
      // Set up an authorized owner and product in the isolated test database.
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
       VALUES ($1, $2, 'VALIDATION-001', 'Validation Product', 'draft')`,
        [productId, businessId],
      );

      const token = await createTestJwt(userId);

      const createVariant = (payload: Record<string, unknown>) =>
        request(app.getHttpServer())
          .post(`/api/catalog/products/${productId}/variants`)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .send(payload);

      // Every malformed payload must be rejected before persistence.
      const invalidPayloads: Array<Record<string, unknown>> = [
        {},
        { sku: "" },
        { sku: "   " },
        { sku: 12345 },
        { sku: null },
        { sku: "A".repeat(151) },
        { sku: "VALID-001", attributes: "Cotton" },
        { sku: "VALID-001", attributes: [] },
        { sku: "VALID-001", barcode: 123456 },
        { sku: "VALID-001", barcode: "" },
        { sku: "VALID-001", barcode: "   " },
        { sku: "VALID-001", barcode: "B".repeat(101) },
        { sku: "VALID-001", unexpectedField: true },
      ];

      for (const payload of invalidPayloads) {
        await createVariant(payload).expect(400);
      }

      // Route parameters must also be validated.
      await request(app.getHttpServer())
        .post("/api/catalog/products/not-a-uuid/variants")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .send({ sku: "VALID-001" })
        .expect(400);

      // Rejected requests must not create any variants.
      const rows: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
       FROM product_variants
       WHERE business_id = $1`,
        [businessId],
      );

      expect(rows[0].count).toBe(0);
    } finally {
      // Clean up synthetic records in foreign-key dependency order.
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

  it("prevents cross-business inventory linking and rejects missing inventory", async () => {
    const userId = randomUUID();
    const businessAId = randomUUID();
    const businessBId = randomUUID();

    const productAId = randomUUID();
    const productBId = randomUUID();

    const variantAId = randomUUID();
    const variantBId = randomUUID();

    const inventoryBId = randomUUID();

    const skuA = `MISSING-${randomUUID()}`;
    const skuB = `PRIVATE-${randomUUID()}`;

    try {
      // The authenticated user has access only to Business A.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `link-isolation-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES
         ($1, 'Inventory Link Isolation A', $3, 'active'),
         ($2, 'Inventory Link Isolation B', $4, 'active')`,
        [
          businessAId,
          businessBId,
          `link-isolation-${businessAId}`,
          `link-isolation-${businessBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessAId, userId],
      );

      // Create one product in each business.
      await dataSource.query(
        `INSERT INTO products
         (id, business_id, product_code, name, status)
       VALUES
         ($1, $2, $3, 'Business A Product', 'active'),
         ($4, $5, $6, 'Business B Product', 'active')`,
        [
          productAId,
          businessAId,
          `PRODUCT-${productAId}`,
          productBId,
          businessBId,
          `PRODUCT-${productBId}`,
        ],
      );

      await dataSource.query(
        `INSERT INTO product_variants
         (id, business_id, product_id, sku, attributes, status)
       VALUES
         ($1, $2, $3, $4, '{}'::jsonb, 'active'),
         ($5, $6, $7, $8, '{}'::jsonb, 'active')`,
        [
          variantAId,
          businessAId,
          productAId,
          skuA,
          variantBId,
          businessBId,
          productBId,
          skuB,
        ],
      );

      // Business B owns this inventory record.
      // Business A must never be able to link to it.
      await dataSource.query(
        `INSERT INTO inventory_skus
         (id, business_id, sku, product_name, initial_stock,
          available_stock, source_sheet, source_row)
       VALUES ($1, $2, $3, 'Private Inventory', 15, 15,
               'Integration Test', 1)`,
        [inventoryBId, businessBId, skuB],
      );

      const token = await createTestJwt(userId);

      const linkVariant = (variantId: string) =>
        request(app.getHttpServer())
          .post(`/api/catalog/variants/${variantId}/inventory-link`)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessAId);

      // Business A cannot link a variant belonging to Business B.
      const crossBusinessResponse = await linkVariant(variantBId).expect(404);

      expect(crossBusinessResponse.body.message).toBe(
        "Product variant not found in this business",
      );

      // Business A owns this variant but has no matching inventory SKU.
      const missingInventoryResponse =
        await linkVariant(variantAId).expect(404);

      expect(missingInventoryResponse.body.message).toBe(
        "Matching inventory SKU not found in this business",
      );

      // Invalid variant identifiers must be rejected before service execution.
      await linkVariant("invalid-variant-id").expect(400);

      // Neither rejected request may create an inventory relationship.
      const links: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
       FROM catalog_inventory_links
       WHERE business_id IN ($1, $2)`,
        [businessAId, businessBId],
      );

      expect(links[0].count).toBe(0);

      // Confirm that the other business's inventory remains unchanged.
      const inventory: Array<{ available_stock: number }> =
        await dataSource.query(
          `SELECT available_stock
         FROM inventory_skus
         WHERE id = $1 AND business_id = $2`,
          [inventoryBId, businessBId],
        );

      expect(inventory[0].available_stock).toBe(15);
    } finally {
      // Clean up synthetic records in foreign-key dependency order.
      await dataSource.query(
        "DELETE FROM catalog_inventory_links WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM product_variants WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM products WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

      await dataSource.query(
        "DELETE FROM inventory_skus WHERE business_id IN ($1, $2)",
        [businessAId, businessBId],
      );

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

  it("rejects unauthenticated and invalid inventory linking requests", async () => {
    const variantId = randomUUID();
    const endpoint = `/api/catalog/variants/${variantId}/inventory-link`;

    // Requests without authentication must never access inventory linking.
    await request(app.getHttpServer()).post(endpoint).expect(401);

    const token = await createTestJwt(randomUUID());

    // A valid token without an authorized business context is insufficient.
    await request(app.getHttpServer())
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .expect(401);

    // Invalid business identifiers must be rejected during authentication.
    await request(app.getHttpServer())
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Business-Id", "invalid-business-id")
      .expect(401);
  });

  it.each([
    ["owner", 200],
    ["admin", 200],
    ["inventory_manager", 200],
    ["operator", 403],
    ["viewer", 403],
  ] as const)(
    "enforces inventory linking permissions for %s",
    async (role, expectedStatus) => {
      const userId = randomUUID();
      const businessId = randomUUID();
      const productId = randomUUID();
      const variantId = randomUUID();
      const inventoryId = randomUUID();
      const sku = `LINK-ROLE-${randomUUID()}`;

      try {
        // Create an isolated user with the role being tested.
        await dataSource.query(
          `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
          [userId, `link-role-${userId}@example.invalid`],
        );

        await dataSource.query(
          `INSERT INTO businesses (id, name, slug, status)
         VALUES ($1, $2, $3, 'active')`,
          [businessId, "Link Permission Test", `link-role-${businessId}`],
        );

        await dataSource.query(
          `INSERT INTO business_memberships (business_id, user_id, role)
         VALUES ($1, $2, $3)`,
          [businessId, userId, role],
        );

        await dataSource.query(
          `INSERT INTO products
           (id, business_id, product_code, name, status)
         VALUES ($1, $2, $3, 'Link Permission Product', 'active')`,
          [productId, businessId, `ROLE-${productId}`],
        );

        await dataSource.query(
          `INSERT INTO product_variants
           (id, business_id, product_id, sku, attributes, status)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')`,
          [variantId, businessId, productId, sku],
        );

        // Existing inventory is the only permitted linking target.
        await dataSource.query(
          `INSERT INTO inventory_skus
           (id, business_id, sku, product_name, initial_stock,
            available_stock, source_sheet, source_row)
         VALUES ($1, $2, $3, 'Link Permission Product',
                 10, 10, 'Integration Test', 1)`,
          [inventoryId, businessId, sku],
        );

        const token = await createTestJwt(userId);

        const response = await request(app.getHttpServer())
          .post(`/api/catalog/variants/${variantId}/inventory-link`)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId)
          .expect(expectedStatus);

        if (expectedStatus === 200) {
          expect(response.body).toMatchObject({
            businessId,
            variantId,
            inventorySkuId: inventoryId,
          });
        }

        // Unauthorized roles must not create inventory relationships.
        const links: Array<{ count: number }> = await dataSource.query(
          `SELECT COUNT(*)::int AS count
         FROM catalog_inventory_links
         WHERE business_id = $1`,
          [businessId],
        );

        expect(links[0].count).toBe(expectedStatus === 200 ? 1 : 0);

        // Linking must never change existing stock.
        const inventory: Array<{ available_stock: number }> =
          await dataSource.query(
            `SELECT available_stock
           FROM inventory_skus
           WHERE id = $1`,
            [inventoryId],
          );

        expect(inventory[0].available_stock).toBe(10);
      } finally {
        // Remove synthetic records in foreign-key dependency order.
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
    },
  );

  it("links a catalogue variant to existing inventory without changing stock", async () => {
    const userId = randomUUID();
    const businessId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const inventoryId = randomUUID();
    const sku = `LINK-${randomUUID()}`;

    try {
      // Create an authorized owner in the isolated test database.
      await dataSource.query(
        `INSERT INTO users (id, email, status)
       VALUES ($1, $2, 'active')`,
        [userId, `inventory-link-${userId}@example.invalid`],
      );

      await dataSource.query(
        `INSERT INTO businesses (id, name, slug, status)
       VALUES ($1, $2, $3, 'active')`,
        [businessId, "Inventory Linking Test", `inventory-link-${businessId}`],
      );

      await dataSource.query(
        `INSERT INTO business_memberships (business_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
        [businessId, userId],
      );

      await dataSource.query(
        `INSERT INTO products (id, business_id, product_code, name, status)
       VALUES ($1, $2, 'LINK-TEST', 'Inventory Link Product', 'active')`,
        [productId, businessId],
      );

      await dataSource.query(
        `INSERT INTO product_variants
         (id, business_id, product_id, sku, attributes, status)
       VALUES ($1, $2, $3, $4, '{}'::jsonb, 'active')`,
        [variantId, businessId, productId, sku],
      );

      // Create an existing inventory record with known stock quantities.
      await dataSource.query(
        `INSERT INTO inventory_skus
         (id, business_id, sku, product_name, initial_stock,
          available_stock, source_sheet, source_row)
       VALUES ($1, $2, $3, 'Inventory Link Product', 20, 13,
               'Integration Test', 1)`,
        [inventoryId, businessId, sku],
      );

      const token = await createTestJwt(userId);

      const endpoint = `/api/catalog/variants/${variantId}/inventory-link`;

      // Two requests attempt to create the same relationship simultaneously.
      // Both should succeed while the database stores only one link.
      const initialResponses = await Promise.all([
        request(app.getHttpServer())
          .post(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId),

        request(app.getHttpServer())
          .post(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId),
      ]);

      expect(initialResponses.map((response) => response.status)).toEqual([
        200, 200,
      ]);

      expect(initialResponses[0].body).toEqual(initialResponses[1].body);

      const firstResponse = initialResponses[0];

      expect(firstResponse.body).toMatchObject({
        businessId,
        variantId,
        inventorySkuId: inventoryId,
      });

      // Repeated requests should return the existing relationship.
      const secondResponse = await request(app.getHttpServer())
        .post(endpoint)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", businessId)
        .expect(200);

      expect(secondResponse.body).toEqual(firstResponse.body);

      // Linking must not modify stock or create inventory movements.
      const inventoryRows = await dataSource.query(
        `SELECT initial_stock, available_stock
       FROM inventory_skus
       WHERE id = $1 AND business_id = $2`,
        [inventoryId, businessId],
      );

      expect(inventoryRows).toHaveLength(1);
      expect(inventoryRows[0]).toMatchObject({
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

      const links: Array<{ count: number }> = await dataSource.query(
        `SELECT COUNT(*)::int AS count
       FROM catalog_inventory_links
       WHERE business_id = $1 AND variant_id = $2`,
        [businessId, variantId],
      );

      expect(links[0].count).toBe(1);

      // Concurrent requests must reuse the existing relationship.
      // Row locking prevents simultaneous requests from creating duplicate links.
      const concurrentResponses = await Promise.all([
        request(app.getHttpServer())
          .post(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId),

        request(app.getHttpServer())
          .post(endpoint)
          .set("Authorization", `Bearer ${token}`)
          .set("X-Business-Id", businessId),
      ]);

      expect(concurrentResponses.map((response) => response.status)).toEqual([
        200, 200,
      ]);

      for (const response of concurrentResponses) {
        expect(response.body).toEqual(firstResponse.body);
      }

      const linksAfterConcurrentRequests: Array<{ count: number }> =
        await dataSource.query(
          `
      SELECT COUNT(*)::int AS count
      FROM catalog_inventory_links
      WHERE business_id = $1 AND variant_id = $2
    `,
          [businessId, variantId],
        );

      expect(linksAfterConcurrentRequests[0].count).toBe(1);
    } finally {
      // Delete dependent records before their parent records.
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
