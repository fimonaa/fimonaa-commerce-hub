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

type TestRole = "owner" | "admin" | "inventory_manager" | "operator" | "viewer";

describe("Inventory adjustment HTTP integration", () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let databaseVerified = false;

  let businessId: string;
  let otherBusinessId: string;
  let userId: string;
  let inventoryId: string;
  let otherInventoryId: string;
  let sku: string;
  let token: string;

  const createPayload = (overrides: Record<string, unknown> = {}) => ({
    quantityDelta: -2,
    reason: "damaged_stock",
    notes: "Two units damaged during storage",
    idempotencyKey: randomUUID(),
    ...overrides,
  });

  const adjustmentEndpoint = (id: string = inventoryId): string =>
    `/api/inventory/${id}/adjustments`;

  const authenticatedRequest = (id: string = inventoryId) =>
    request(app.getHttpServer())
      .post(adjustmentEndpoint(id))
      .set("Authorization", `Bearer ${token}`)
      .set("X-Business-Id", businessId);

  beforeAll(async () => {
    // Reject unsafe configuration before initializing NestJS.
    const safeDatabaseUrl = assertSafeTestDatabase(
      process.env.TEST_DATABASE_URL,
    );

    if (process.env.DATABASE_URL !== safeDatabaseUrl) {
      throw new Error(
        "Inventory adjustment HTTP tests must use the isolated test database.",
      );
    }

    const expectedWorkbook = resolve(
      __dirname,
      "fixtures/opening-balance-test.xlsx",
    );

    if (process.env.FIMONAA_SKU_WORKBOOK_PATH !== expectedWorkbook) {
      throw new Error(
        "Inventory adjustment HTTP tests must use the synthetic workbook.",
      );
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");

    // Match the request validation configuration used by the API.
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);

    const configuredWorkbook = app
      .get(ConfigService)
      .get<string>("FIMONAA_SKU_WORKBOOK_PATH");

    if (configuredWorkbook !== expectedWorkbook) {
      throw new Error(
        "Application is not configured to use the synthetic workbook.",
      );
    }

    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      throw new Error(
        "Inventory adjustment HTTP tests connected to an unsafe database.",
      );
    }

    // Fixture writes are permitted only after all safety checks pass.
    databaseVerified = true;
  });

  beforeEach(async () => {
    if (!databaseVerified) {
      throw new Error("Test database safety has not been verified.");
    }

    businessId = randomUUID();
    otherBusinessId = randomUUID();
    userId = randomUUID();
    inventoryId = randomUUID();
    otherInventoryId = randomUUID();
    sku = `TEST-ADJUSTMENT-${randomUUID()}`;

    // Commit synthetic fixtures so they are visible to HTTP requests
    // using separate database connections.
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO businesses (id, name, slug, status)
         VALUES
           ($1, $2, $3, 'active'),
           ($4, $5, $6, 'active')`,
        [
          businessId,
          "Inventory HTTP Test Business",
          `inventory-http-${businessId}`,
          otherBusinessId,
          "Other Inventory HTTP Test Business",
          `inventory-http-${otherBusinessId}`,
        ],
      );

      await manager.query(
        `INSERT INTO users (id, email, status)
         VALUES ($1, $2, 'active')`,
        [userId, `inventory-http-${userId}@example.invalid`],
      );

      await manager.query(
        `INSERT INTO business_memberships
           (business_id, user_id, role, status)
         VALUES ($1, $2, 'owner', 'active')`,
        [businessId, userId],
      );

      // Identical SKU strings across businesses verify that tenant
      // isolation does not depend on globally unique SKU values.
      await manager.query(
        `INSERT INTO inventory_skus (
           id,
           business_id,
           sku,
           product_name,
           initial_stock,
           available_stock,
           source_sheet,
           source_row
         )
         VALUES
           ($1, $2, $3, 'Synthetic Dress', 10, 10, 'TEST', 1),
           ($4, $5, $3, 'Synthetic Dress', 25, 25, 'TEST', 2)`,
        [inventoryId, businessId, sku, otherInventoryId, otherBusinessId],
      );
    });

    token = await createTestJwt(userId);
  });

  afterEach(async () => {
    if (
      !databaseVerified ||
      !dataSource?.isInitialized ||
      !businessId ||
      !otherBusinessId ||
      !userId
    ) {
      return;
    }

    // Remove only synthetic records created by the current test.
    // Inventory movements must be removed before inventory and users.
    await dataSource.transaction(async (manager) => {
      const businessIds = [businessId, otherBusinessId];

      await manager.query(
        `DELETE FROM inventory_movements
         WHERE business_id = ANY($1::uuid[])`,
        [businessIds],
      );

      await manager.query(
        `DELETE FROM inventory_skus
         WHERE business_id = ANY($1::uuid[])`,
        [businessIds],
      );

      await manager.query(
        `DELETE FROM business_memberships
         WHERE business_id = ANY($1::uuid[])`,
        [businessIds],
      );

      await manager.query("DELETE FROM users WHERE id = $1", [userId]);

      await manager.query(
        `DELETE FROM businesses
         WHERE id = ANY($1::uuid[])`,
        [businessIds],
      );
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  const setRole = async (role: TestRole): Promise<void> => {
    await dataSource.query(
      `UPDATE business_memberships
       SET role = $1
       WHERE business_id = $2 AND user_id = $3`,
      [role, businessId, userId],
    );
  };

  const getInventory = async (
    selectedBusinessId: string = businessId,
    selectedInventoryId: string = inventoryId,
  ) => {
    const rows = await dataSource.query(
      `SELECT id, sku, initial_stock, available_stock
       FROM inventory_skus
       WHERE business_id = $1 AND id = $2`,
      [selectedBusinessId, selectedInventoryId],
    );

    expect(rows).toHaveLength(1);

    return rows[0];
  };

  const getMovements = async (selectedBusinessId: string = businessId) => {
    return dataSource.query(
      `SELECT
         id::text AS id,
         business_id,
         sku,
         movement_type,
         quantity_delta,
         quantity_after,
         reference,
         reason,
         notes,
         performed_by_user_id,
         idempotency_key,
         created_at
       FROM inventory_movements
       WHERE business_id = $1
       ORDER BY inventory_movements.id ASC`,
      [selectedBusinessId],
    );
  };

  const expectUnchangedInventory = async (): Promise<void> => {
    const inventory = await getInventory();

    expect(inventory.initial_stock).toBe(10);
    expect(inventory.available_stock).toBe(10);

    expect(await getMovements()).toHaveLength(0);

    const otherInventory = await getInventory(
      otherBusinessId,
      otherInventoryId,
    );

    expect(otherInventory.initial_stock).toBe(25);
    expect(otherInventory.available_stock).toBe(25);

    expect(await getMovements(otherBusinessId)).toHaveLength(0);
  };

  describe("successful adjustments", () => {
    it.each<TestRole>(["owner", "admin", "inventory_manager"])(
      "allows an active %s to adjust inventory",
      async (role) => {
        await setRole(role);

        const payload = createPayload();

        const response = await authenticatedRequest().send(payload).expect(200);

        expect(response.body).toMatchObject({
          inventoryId,
          sku,
          movementType: "MANUAL_ADJUSTMENT",
          quantityBefore: 10,
          quantityDelta: -2,
          quantityAfter: 8,
          reason: payload.reason,
          notes: payload.notes,
          performedByUserId: userId,
          idempotencyKey: payload.idempotencyKey,
        });

        expect(typeof response.body.movementId).toBe("string");
        expect(response.body.movementId).toMatch(/^\d+$/);

        expect(Number.isNaN(Date.parse(response.body.createdAt))).toBe(false);

        const inventory = await getInventory();

        expect(inventory.initial_stock).toBe(10);
        expect(inventory.available_stock).toBe(8);

        const movements = await getMovements();

        expect(movements).toHaveLength(1);

        expect(movements[0]).toMatchObject({
          id: response.body.movementId,
          business_id: businessId,
          sku,
          movement_type: "MANUAL_ADJUSTMENT",
          quantity_delta: -2,
          quantity_after: 8,
          reference: `ADJ-${payload.idempotencyKey}`,
          reason: payload.reason,
          notes: payload.notes,
          performed_by_user_id: userId,
          idempotency_key: payload.idempotencyKey,
        });

        const otherInventory = await getInventory(
          otherBusinessId,
          otherInventoryId,
        );

        expect(otherInventory.available_stock).toBe(25);
        expect(await getMovements(otherBusinessId)).toHaveLength(0);
      },
    );

    it("allows available stock to increase", async () => {
      const payload = createPayload({
        quantityDelta: 5,
        reason: "stock_correction",
      });

      const response = await authenticatedRequest().send(payload).expect(200);

      expect(response.body).toMatchObject({
        quantityBefore: 10,
        quantityDelta: 5,
        quantityAfter: 15,
      });

      const inventory = await getInventory();

      expect(inventory.initial_stock).toBe(10);
      expect(inventory.available_stock).toBe(15);
      expect(await getMovements()).toHaveLength(1);
    });

    it("allows available stock to reach exactly zero", async () => {
      const response = await authenticatedRequest()
        .send(createPayload({ quantityDelta: -10 }))
        .expect(200);

      expect(response.body.quantityAfter).toBe(0);
      expect((await getInventory()).available_stock).toBe(0);
      expect(await getMovements()).toHaveLength(1);
    });

    it("normalizes reason and notes through request validation", async () => {
      const response = await authenticatedRequest()
        .send(
          createPayload({
            reason: "  damaged_stock  ",
            notes: "  Damaged during storage  ",
          }),
        )
        .expect(200);

      expect(response.body).toMatchObject({
        reason: "damaged_stock",
        notes: "Damaged during storage",
      });

      const movements = await getMovements();

      expect(movements).toHaveLength(1);
      expect(movements[0].reason).toBe("damaged_stock");
      expect(movements[0].notes).toBe("Damaged during storage");
    });
  });

  describe("authentication", () => {
    it("rejects requests without a bearer token", async () => {
      await request(app.getHttpServer())
        .post(adjustmentEndpoint())
        .set("X-Business-Id", businessId)
        .send(createPayload())
        .expect(401);

      await expectUnchangedInventory();
    });

    it("rejects an invalid bearer token", async () => {
      await request(app.getHttpServer())
        .post(adjustmentEndpoint())
        .set("Authorization", "Bearer invalid-token")
        .set("X-Business-Id", businessId)
        .send(createPayload())
        .expect(401);

      await expectUnchangedInventory();
    });

    it("rejects requests without a business header", async () => {
      await request(app.getHttpServer())
        .post(adjustmentEndpoint())
        .set("Authorization", `Bearer ${token}`)
        .send(createPayload())
        .expect(401);

      await expectUnchangedInventory();
    });

    it("rejects an invalid business UUID", async () => {
      await request(app.getHttpServer())
        .post(adjustmentEndpoint())
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", "invalid-business-id")
        .send(createPayload())
        .expect(401);

      await expectUnchangedInventory();
    });

    it("rejects a token belonging to an unknown user", async () => {
      const unknownUserToken = await createTestJwt(randomUUID());

      await request(app.getHttpServer())
        .post(adjustmentEndpoint())
        .set("Authorization", `Bearer ${unknownUserToken}`)
        .set("X-Business-Id", businessId)
        .send(createPayload())
        .expect(401);

      await expectUnchangedInventory();
    });

    it("rejects a disabled user", async () => {
      await dataSource.query(
        `UPDATE users
         SET status = 'disabled'
         WHERE id = $1`,
        [userId],
      );

      await authenticatedRequest().send(createPayload()).expect(401);

      await expectUnchangedInventory();
    });

    it("rejects a suspended business", async () => {
      await dataSource.query(
        `UPDATE businesses
         SET status = 'suspended'
         WHERE id = $1`,
        [businessId],
      );

      await authenticatedRequest().send(createPayload()).expect(401);

      await expectUnchangedInventory();
    });
  });

  describe("authorization and tenant isolation", () => {
    it.each<TestRole>(["operator", "viewer"])(
      "rejects inventory adjustments by an active %s",
      async (role) => {
        await setRole(role);

        await authenticatedRequest().send(createPayload()).expect(403);

        await expectUnchangedInventory();
      },
    );

    it.each(["pending", "suspended", "removed"])(
      "rejects a %s business membership",
      async (status) => {
        // Set the removal timestamp independently to avoid conflicting
        // PostgreSQL parameter type inference within the status update.
        const removedAt = status === "removed" ? new Date() : null;

        await dataSource.query(
          `UPDATE business_memberships
       SET
         status = $1,
         updated_at = NOW(),
         removed_at = $2
       WHERE business_id = $3 AND user_id = $4`,
          [status, removedAt, businessId, userId],
        );

        await authenticatedRequest().send(createPayload()).expect(401);

        await expectUnchangedInventory();
      },
    );

    it("rejects requests when business membership is missing", async () => {
      await dataSource.query(
        `DELETE FROM business_memberships
         WHERE business_id = $1 AND user_id = $2`,
        [businessId, userId],
      );

      await authenticatedRequest().send(createPayload()).expect(401);

      await expectUnchangedInventory();
    });

    it("rejects selection of a business without active membership", async () => {
      await request(app.getHttpServer())
        .post(adjustmentEndpoint(otherInventoryId))
        .set("Authorization", `Bearer ${token}`)
        .set("X-Business-Id", otherBusinessId)
        .send(createPayload())
        .expect(401);

      await expectUnchangedInventory();
    });

    it("does not expose inventory belonging to another business", async () => {
      await authenticatedRequest(otherInventoryId)
        .send(createPayload())
        .expect(404);

      await expectUnchangedInventory();
    });

    it("returns not found for an unknown inventory UUID", async () => {
      await authenticatedRequest(randomUUID())
        .send(createPayload())
        .expect(404);

      await expectUnchangedInventory();
    });
  });

  describe("request validation", () => {
    it("rejects an invalid inventory UUID", async () => {
      await authenticatedRequest("invalid-inventory-id")
        .send(createPayload())
        .expect(400);

      await expectUnchangedInventory();
    });

    it("rejects an empty request body", async () => {
      await authenticatedRequest().send({}).expect(400);

      await expectUnchangedInventory();
    });

    it.each([
      ["zero quantity", { quantityDelta: 0 }],
      ["fractional quantity", { quantityDelta: 1.5 }],
      ["numeric string quantity", { quantityDelta: "-2" }],
      ["out-of-range quantity", { quantityDelta: 2147483648 }],
      ["blank reason", { reason: "   " }],
      ["invalid reason type", { reason: 123 }],
      ["invalid notes type", { notes: 123 }],
      ["null notes", { notes: null }],
      ["invalid idempotency key", { idempotencyKey: "invalid-key" }],
    ])("rejects %s", async (_description, overrides) => {
      await authenticatedRequest()
        .send(createPayload(overrides as Record<string, unknown>))
        .expect(400);

      await expectUnchangedInventory();
    });

    it.each([
      "businessId",
      "userId",
      "inventoryId",
      "sku",
      "performedByUserId",
      "availableStock",
      "quantityAfter",
      "movementType",
    ])("rejects client-supplied %s", async (field) => {
      // Clients cannot override server-controlled ownership,
      // accountability or inventory state.
      await authenticatedRequest()
        .send(
          createPayload({
            [field]: randomUUID(),
          }),
        )
        .expect(400);

      await expectUnchangedInventory();
    });
  });

  describe("operational integrity", () => {
    it("rejects adjustments resulting in negative available stock", async () => {
      await authenticatedRequest()
        .send(createPayload({ quantityDelta: -11 }))
        .expect(400);

      await expectUnchangedInventory();
    });

    it("rejects adjustments exceeding the supported stock range", async () => {
      await authenticatedRequest()
        .send(createPayload({ quantityDelta: 2147483647 }))
        .expect(400);

      await expectUnchangedInventory();
    });

    it("returns the original result for an identical retry", async () => {
      const payload = createPayload();

      const firstResponse = await authenticatedRequest()
        .send(payload)
        .expect(200);

      const retryResponse = await authenticatedRequest()
        .send(payload)
        .expect(200);

      expect(retryResponse.body).toEqual(firstResponse.body);

      expect((await getInventory()).available_stock).toBe(8);
      expect(await getMovements()).toHaveLength(1);
    });

    it("returns historical adjustment quantities after subsequent stock changes", async () => {
      const originalPayload = createPayload();

      const firstResponse = await authenticatedRequest()
        .send(originalPayload)
        .expect(200);

      await authenticatedRequest()
        .send(
          createPayload({
            quantityDelta: 5,
            reason: "stock_correction",
          }),
        )
        .expect(200);

      const retryResponse = await authenticatedRequest()
        .send(originalPayload)
        .expect(200);

      expect(retryResponse.body).toEqual(firstResponse.body);
      expect(retryResponse.body.quantityAfter).toBe(8);

      // Replaying an earlier operation must not revert newer stock.
      expect((await getInventory()).available_stock).toBe(13);
      expect(await getMovements()).toHaveLength(2);
    });

    it("rejects reuse of an idempotency key with a different quantity", async () => {
      const payload = createPayload();

      await authenticatedRequest().send(payload).expect(200);

      await authenticatedRequest()
        .send({
          ...payload,
          quantityDelta: -3,
        })
        .expect(409);

      expect((await getInventory()).available_stock).toBe(8);

      const movements = await getMovements();

      expect(movements).toHaveLength(1);
      expect(movements[0].quantity_delta).toBe(-2);
      expect(movements[0].quantity_after).toBe(8);
    });

    it("rejects reuse of an idempotency key with a different reason", async () => {
      const payload = createPayload();

      await authenticatedRequest().send(payload).expect(200);

      await authenticatedRequest()
        .send({
          ...payload,
          reason: "stock_correction",
        })
        .expect(409);

      expect((await getInventory()).available_stock).toBe(8);

      const movements = await getMovements();

      expect(movements).toHaveLength(1);
      expect(movements[0].reason).toBe(payload.reason);
    });
  });
});
