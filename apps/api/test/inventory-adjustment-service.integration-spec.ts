import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";

import { InventoryService } from "../src/modules/inventory/inventory.service";
import type { CreateInventoryAdjustmentDto } from "../src/modules/inventory/dto/create-inventory-adjustment.dto";
import { createTestDataSource } from "./helpers/create-test-data-source";

describe("Inventory adjustment service PostgreSQL integration", () => {
  let dataSource: DataSource;
  let service: InventoryService;
  let databaseVerified = false;

  let businessAId: string;
  let businessBId: string;
  let userAId: string;
  let userBId: string;

  let inventoryA1Id: string;
  let inventoryA2Id: string;
  let inventoryB1Id: string;

  let sku1: string;
  let sku2: string;

  /**
   * Generate a valid adjustment with a unique request identifier.
   * Individual tests can override fields to exercise specific scenarios.
   */
  function createPayload(
    overrides: Partial<CreateInventoryAdjustmentDto> = {},
  ): CreateInventoryAdjustmentDto {
    return {
      quantityDelta: -2,
      reason: "damaged_stock",
      notes: "Inventory adjustment integration test",
      idempotencyKey: randomUUID(),
      ...overrides,
    };
  }

  /**
   * Read persisted stock independently of the service response.
   */
  async function getInventory(businessId: string, inventoryId: string) {
    const rows = await dataSource.query(
      `
        SELECT
          id,
          sku,
          initial_stock,
          available_stock,
          updated_at
        FROM inventory_skus
        WHERE business_id = $1
          AND id = $2
      `,
      [businessId, inventoryId],
    );

    expect(rows).toHaveLength(1);

    return rows[0];
  }

  /**
   * Read the actual ledger entries associated with a business.
   */
  async function getMovements(businessId: string) {
    return dataSource.query(
      `
        SELECT
          id::text AS id,
          business_id,
          sku,
          movement_type,
          quantity_delta,
          quantity_after,
          reference,
          notes,
          performed_by_user_id,
          idempotency_key,
          reason,
          created_at
        FROM inventory_movements
        WHERE business_id = $1
        ORDER BY inventory_movements.id ASC
      `,
      [businessId],
    );
  }

  beforeAll(async () => {
    // Validate the test database URL before establishing a connection.
    dataSource = createTestDataSource();

    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
      throw new Error(
        "Inventory adjustment tests must use the isolated test database.",
      );
    }

    await dataSource.initialize();

    // Verify the actual connected database before allowing fixture writes.
    const rows: Array<{ database_name: string }> = await dataSource.query(
      "SELECT current_database() AS database_name",
    );

    if (rows[0]?.database_name !== "fimonaa_commerce_import_test") {
      await dataSource.destroy();

      throw new Error(
        "Inventory adjustment tests connected to an unsafe database.",
      );
    }

    databaseVerified = true;
    service = new InventoryService(dataSource);
  });

  beforeEach(async () => {
    if (!databaseVerified) {
      throw new Error("Test database has not been verified.");
    }

    businessAId = randomUUID();
    businessBId = randomUUID();

    userAId = randomUUID();
    userBId = randomUUID();

    inventoryA1Id = randomUUID();
    inventoryA2Id = randomUUID();
    inventoryB1Id = randomUUID();

    sku1 = `TEST-SKU-${randomUUID()}`;
    sku2 = `TEST-SKU-${randomUUID()}`;

    /**
     * Commit synthetic fixtures before invoking the service.
     *
     * The service opens independent transactions, so fixtures
     * must be visible to multiple database connections.
     */
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `
          INSERT INTO businesses (id, name, slug, status)
          VALUES
            ($1, 'Inventory Service Test A', $2, 'active'),
            ($3, 'Inventory Service Test B', $4, 'active')
        `,
        [
          businessAId,
          `inventory-service-${businessAId}`,
          businessBId,
          `inventory-service-${businessBId}`,
        ],
      );

      await manager.query(
        `
          INSERT INTO users (id, email, status)
          VALUES
            ($1, $2, 'active'),
            ($3, $4, 'active')
        `,
        [
          userAId,
          `inventory-service-${userAId}@example.invalid`,
          userBId,
          `inventory-service-${userBId}@example.invalid`,
        ],
      );

      await manager.query(
        `
          INSERT INTO business_memberships (
            business_id,
            user_id,
            role
          )
          VALUES
            ($1, $2, 'owner'),
            ($1, $3, 'inventory_manager'),
            ($4, $3, 'owner')
        `,
        [businessAId, userAId, userBId, businessBId],
      );

      /**
       * Business A contains two different SKUs.
       * Business B independently uses the same SKU as A1.
       */
      await manager.query(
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
          VALUES
            ($1, $2, $3, 'Synthetic Product A1', 10, 10, 'Integration Test', 1),
            ($4, $2, $5, 'Synthetic Product A2', 20, 20, 'Integration Test', 2),
            ($6, $7, $3, 'Synthetic Product B1', 30, 30, 'Integration Test', 3)
        `,
        [
          inventoryA1Id,
          businessAId,
          sku1,
          inventoryA2Id,
          sku2,
          inventoryB1Id,
          businessBId,
        ],
      );
    });
  });

  afterEach(async () => {
    if (
      !databaseVerified ||
      !dataSource?.isInitialized ||
      !businessAId ||
      !businessBId
    ) {
      return;
    }

    /**
     * Remove only the synthetic fixtures created for this test.
     * Delete dependent records before their referenced records.
     */
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `
          DELETE FROM inventory_movements
          WHERE business_id IN ($1, $2)
        `,
        [businessAId, businessBId],
      );

      await manager.query(
        `
          DELETE FROM inventory_skus
          WHERE business_id IN ($1, $2)
        `,
        [businessAId, businessBId],
      );

      await manager.query(
        `
          DELETE FROM business_memberships
          WHERE business_id IN ($1, $2)
        `,
        [businessAId, businessBId],
      );

      await manager.query(
        `
          DELETE FROM users
          WHERE id IN ($1, $2)
        `,
        [userAId, userBId],
      );

      await manager.query(
        `
          DELETE FROM businesses
          WHERE id IN ($1, $2)
        `,
        [businessAId, businessBId],
      );
    });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  describe("stock adjustments and audit recording", () => {
    it.each([
      { quantityDelta: 5, quantityAfter: 15 },
      { quantityDelta: -2, quantityAfter: 8 },
      { quantityDelta: -10, quantityAfter: 0 },
    ])(
      "persists adjustment $quantityDelta with resulting stock $quantityAfter",
      async ({ quantityDelta, quantityAfter }) => {
        const payload = createPayload({ quantityDelta });

        const result = await service.createAdjustment(
          businessAId,
          userAId,
          inventoryA1Id,
          payload,
        );

        expect(result).toMatchObject({
          inventoryId: inventoryA1Id,
          sku: sku1,
          movementType: "MANUAL_ADJUSTMENT",
          quantityBefore: 10,
          quantityDelta,
          quantityAfter,
          reason: payload.reason,
          notes: payload.notes,
          performedByUserId: userAId,
          idempotencyKey: payload.idempotencyKey,
        });

        expect(typeof result.movementId).toBe("string");
        expect(result.createdAt).toBeInstanceOf(Date);

        const inventory = await getInventory(businessAId, inventoryA1Id);

        expect(inventory.initial_stock).toBe(10);
        expect(inventory.available_stock).toBe(quantityAfter);

        const movements = await getMovements(businessAId);

        expect(movements).toHaveLength(1);

        expect(movements[0]).toMatchObject({
          id: result.movementId,
          business_id: businessAId,
          sku: sku1,
          movement_type: "MANUAL_ADJUSTMENT",
          quantity_delta: quantityDelta,
          quantity_after: quantityAfter,
          reference: `ADJ-${payload.idempotencyKey}`,
          reason: payload.reason,
          notes: payload.notes,
          performed_by_user_id: userAId,
          idempotency_key: payload.idempotencyKey,
        });

        expect(movements[0].created_at).toEqual(result.createdAt);
      },
    );

    it("normalizes omitted notes before persisting the movement", async () => {
      const payload = createPayload({
        notes: undefined,
      });

      const result = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      const movements = await getMovements(businessAId);

      expect(result.notes).toBe("");
      expect(movements).toHaveLength(1);
      expect(movements[0].notes).toBe("");
    });
  });

  describe("stock validation", () => {
    it("rejects negative resulting stock without creating a movement", async () => {
      await expect(
        service.createAdjustment(
          businessAId,
          userAId,
          inventoryA1Id,
          createPayload({
            quantityDelta: -11,
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(10);
      expect(await getMovements(businessAId)).toHaveLength(0);
    });

    it("rejects integer overflow without changing inventory", async () => {
      await dataSource.query(
        `
          UPDATE inventory_skus
          SET available_stock = $1
          WHERE business_id = $2
            AND id = $3
        `,
        [2147483647, businessAId, inventoryA1Id],
      );

      await expect(
        service.createAdjustment(
          businessAId,
          userAId,
          inventoryA1Id,
          createPayload({
            quantityDelta: 1,
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(2147483647);
      expect(await getMovements(businessAId)).toHaveLength(0);
    });
  });

  describe("tenant isolation", () => {
    it("rejects an inventory identifier belonging to another business", async () => {
      await expect(
        service.createAdjustment(
          businessAId,
          userAId,
          inventoryB1Id,
          createPayload(),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);

      const inventory = await getInventory(businessBId, inventoryB1Id);

      expect(inventory.available_stock).toBe(30);
      expect(await getMovements(businessAId)).toHaveLength(0);
      expect(await getMovements(businessBId)).toHaveLength(0);
    });

    it("adjusts identical SKUs independently across businesses", async () => {
      await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        createPayload(),
      );

      const inventoryA = await getInventory(businessAId, inventoryA1Id);

      const inventoryB = await getInventory(businessBId, inventoryB1Id);

      expect(inventoryA.available_stock).toBe(8);
      expect(inventoryB.available_stock).toBe(30);

      expect(await getMovements(businessAId)).toHaveLength(1);
      expect(await getMovements(businessBId)).toHaveLength(0);
    });

    it("allows identical idempotency keys across different businesses", async () => {
      const payload = createPayload();

      const resultA = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      const resultB = await service.createAdjustment(
        businessBId,
        userBId,
        inventoryB1Id,
        payload,
      );

      expect(resultA.movementId).not.toBe(resultB.movementId);
      expect(resultA.quantityAfter).toBe(8);
      expect(resultB.quantityAfter).toBe(28);

      expect(await getMovements(businessAId)).toHaveLength(1);
      expect(await getMovements(businessBId)).toHaveLength(1);
    });
  });

  describe("idempotent adjustments", () => {
    it("returns the original result for an identical retry", async () => {
      const payload = createPayload();

      const original = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      const retried = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      expect(retried).toEqual(original);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(8);
      expect(await getMovements(businessAId)).toHaveLength(1);
    });

    it("returns historical quantities after subsequent stock changes", async () => {
      const payload = createPayload();

      const original = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        createPayload({
          quantityDelta: 5,
          reason: "stock_correction",
        }),
      );

      const retried = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      expect(retried).toEqual(original);
      expect(retried.quantityBefore).toBe(10);
      expect(retried.quantityAfter).toBe(8);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(13);
      expect(await getMovements(businessAId)).toHaveLength(2);
    });

    it.each([
      { quantityDelta: -3 },
      { reason: "different_reason" },
      { notes: "Different notes" },
    ])("rejects conflicting request data %p", async (overrides) => {
      const payload = createPayload();

      await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      await expect(
        service.createAdjustment(businessAId, userAId, inventoryA1Id, {
          ...payload,
          ...overrides,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(8);
      expect(await getMovements(businessAId)).toHaveLength(1);
    });

    it("rejects reuse of an idempotency key against another SKU", async () => {
      const payload = createPayload();

      await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      await expect(
        service.createAdjustment(businessAId, userAId, inventoryA2Id, payload),
      ).rejects.toBeInstanceOf(ConflictException);

      const inventoryA2 = await getInventory(businessAId, inventoryA2Id);

      expect(inventoryA2.available_stock).toBe(20);
      expect(await getMovements(businessAId)).toHaveLength(1);
    });

    it("rejects reuse of an idempotency key by another user", async () => {
      const payload = createPayload();

      await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      await expect(
        service.createAdjustment(businessAId, userBId, inventoryA1Id, payload),
      ).rejects.toBeInstanceOf(ConflictException);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(8);
      expect(await getMovements(businessAId)).toHaveLength(1);
    });
  });

  describe("concurrent inventory adjustments", () => {
    it("serializes concurrent adjustments without losing stock updates", async () => {
      const results = await Promise.allSettled([
        service.createAdjustment(
          businessAId,
          userAId,
          inventoryA1Id,
          createPayload({
            quantityDelta: -3,
          }),
        ),
        service.createAdjustment(
          businessAId,
          userBId,
          inventoryA1Id,
          createPayload({
            quantityDelta: -4,
          }),
        ),
      ]);

      // Both transactions must complete successfully.
      expect(results.map((result) => result.status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.initial_stock).toBe(10);
      expect(inventory.available_stock).toBe(3);

      const movements = await getMovements(businessAId);

      expect(movements).toHaveLength(2);

      // Verify that the ledger reflects both deductions.
      expect(
        movements
          .map(
            (movement: { quantity_delta: number }) => movement.quantity_delta,
          )
          .sort((a: number, b: number) => a - b),
      ).toEqual([-4, -3]);

      // The final movement must reflect the persisted stock.
      expect(movements[1].quantity_after).toBe(3);

      expect(movements[0].quantity_after).toBe(
        10 + movements[0].quantity_delta,
      );

      expect(movements[1].quantity_after).toBe(
        movements[0].quantity_after + movements[1].quantity_delta,
      );
    });

    it("prevents concurrent deductions from producing negative stock", async () => {
      const results = await Promise.allSettled([
        service.createAdjustment(
          businessAId,
          userAId,
          inventoryA1Id,
          createPayload({
            quantityDelta: -7,
          }),
        ),
        service.createAdjustment(
          businessAId,
          userBId,
          inventoryA1Id,
          createPayload({
            quantityDelta: -7,
          }),
        ),
      ]);

      // Only one deduction can succeed against ten available units.
      const successful = results.filter(
        (result) => result.status === "fulfilled",
      );

      const rejected = results.filter((result) => result.status === "rejected");

      expect(successful).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      expect(rejected[0].reason).toBeInstanceOf(BadRequestException);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(3);

      const movements = await getMovements(businessAId);

      expect(movements).toHaveLength(1);
      expect(movements[0].quantity_delta).toBe(-7);
      expect(movements[0].quantity_after).toBe(3);
    });

    it("creates only one movement for concurrent identical requests", async () => {
      const payload = createPayload({
        quantityDelta: -4,
      });

      const results = await Promise.allSettled([
        service.createAdjustment(businessAId, userAId, inventoryA1Id, payload),
        service.createAdjustment(businessAId, userAId, inventoryA1Id, payload),
      ]);

      expect(results.map((result) => result.status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);

      // Both callers must receive the same historical adjustment.
      expect(results[0]).toEqual(results[1]);

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(6);

      const movements = await getMovements(businessAId);

      expect(movements).toHaveLength(1);
      expect(movements[0].quantity_delta).toBe(-4);
      expect(movements[0].quantity_after).toBe(6);
      expect(movements[0].idempotency_key).toBe(payload.idempotencyKey);
    });

    it("rejects concurrent reuse of the same key against different SKUs", async () => {
      const payload = createPayload({
        quantityDelta: -2,
      });

      const results = await Promise.allSettled([
        service.createAdjustment(businessAId, userAId, inventoryA1Id, payload),
        service.createAdjustment(businessAId, userAId, inventoryA2Id, payload),
      ]);

      const successful = results.filter(
        (result) => result.status === "fulfilled",
      );

      const rejected = results.filter((result) => result.status === "rejected");

      expect(successful).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      expect(rejected[0].reason).toBeInstanceOf(ConflictException);

      const inventoryA1 = await getInventory(businessAId, inventoryA1Id);

      const inventoryA2 = await getInventory(businessAId, inventoryA2Id);

      const movements = await getMovements(businessAId);

      expect(movements).toHaveLength(1);

      // Only the inventory record associated with the winning
      // transaction may have its available stock modified.
      if (successful[0].value.inventoryId === inventoryA1Id) {
        expect(inventoryA1.available_stock).toBe(8);
        expect(inventoryA2.available_stock).toBe(20);
        expect(movements[0].sku).toBe(sku1);
      } else {
        expect(successful[0].value.inventoryId).toBe(inventoryA2Id);

        expect(inventoryA1.available_stock).toBe(10);
        expect(inventoryA2.available_stock).toBe(18);
        expect(movements[0].sku).toBe(sku2);
      }

      expect(movements[0].idempotency_key).toBe(payload.idempotencyKey);
    });
  });

  describe("transaction rollback", () => {
    it("rolls back the stock update when movement insertion fails", async () => {
      const nonexistentUserId = randomUUID();
      const payload = createPayload();

      const originalInventory = await getInventory(businessAId, inventoryA1Id);

      /**
       * The stock update executes first, but the movement insert
       * fails because the responsible user does not exist.
       *
       * PostgreSQL must roll back the entire transaction.
       */
      await expect(
        service.createAdjustment(
          businessAId,
          nonexistentUserId,
          inventoryA1Id,
          payload,
        ),
      ).rejects.toMatchObject({
        code: "23503",
        constraint: "inventory_movements_performed_by_user_fkey",
      });

      const inventory = await getInventory(businessAId, inventoryA1Id);

      expect(inventory.available_stock).toBe(10);
      expect(inventory.initial_stock).toBe(10);
      expect(inventory.updated_at).toEqual(originalInventory.updated_at);

      expect(await getMovements(businessAId)).toHaveLength(0);

      // The failed transaction must not consume the idempotency key.
      const result = await service.createAdjustment(
        businessAId,
        userAId,
        inventoryA1Id,
        payload,
      );

      expect(result.quantityAfter).toBe(8);
      expect(await getMovements(businessAId)).toHaveLength(1);
    });
  });
});
