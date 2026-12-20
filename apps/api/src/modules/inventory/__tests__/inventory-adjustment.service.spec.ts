import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";

import { InventoryService } from "../inventory.service";
import type { CreateInventoryAdjustmentDto } from "../dto/create-inventory-adjustment.dto";

describe("InventoryService manual adjustments", () => {
  let service: InventoryService;
  let manager: jest.Mocked<Pick<EntityManager, "query">>;
  let transaction: jest.Mock;

  const businessId = "11111111-1111-4111-8111-111111111111";
  const inventoryId = "22222222-2222-4222-8222-222222222222";
  const userId = "33333333-3333-4333-8333-333333333333";
  const anotherUserId = "44444444-4444-4444-8444-444444444444";

  const sku = "FIM-DRE-078-MIBL-XL";
  const idempotencyKey = "550e8400-e29b-41d4-a716-446655440000";
  const createdAt = new Date("2026-12-18T17:45:00.000Z");

  const validPayload: CreateInventoryAdjustmentDto = {
    quantityDelta: -2,
    reason: "damaged_stock",
    notes: "Two units damaged during storage",
    idempotencyKey,
  };

  const inventoryRow = {
    id: inventoryId,
    sku,
    availableStock: 10,
  };

  const movementRow = {
    movementId: "105",
    sku,
    movementType: "MANUAL_ADJUSTMENT",
    quantityDelta: -2,
    quantityAfter: 8,
    reason: validPayload.reason,
    notes: validPayload.notes,
    performedByUserId: userId,
    idempotencyKey,
    createdAt,
  };

  beforeEach(() => {
    manager = {
      query: jest.fn(),
    };

    // Execute the transaction callback using a mocked manager.
    // Real PostgreSQL transaction behaviour is tested separately.
    transaction = jest.fn(
      async (
        _isolationLevel: string,
        callback: (manager: EntityManager) => Promise<unknown>,
      ) => callback(manager as unknown as EntityManager),
    );

    service = new InventoryService({
      transaction,
    } as unknown as DataSource);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  /**
   * Prepare the common query sequence for a new adjustment:
   * advisory lock, inventory lookup, and idempotency lookup.
   */
  function mockNewAdjustment(availableStock = 10) {
    manager.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          ...inventoryRow,
          availableStock,
        },
      ])
      .mockResolvedValueOnce([]);
  }

  /**
   * Prepare an existing movement to simulate an idempotent retry.
   */
  function mockExistingAdjustment(
    overrides: Partial<typeof movementRow> = {},
    availableStock = 8,
  ) {
    manager.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          ...inventoryRow,
          availableStock,
        },
      ])
      .mockResolvedValueOnce([
        {
          ...movementRow,
          ...overrides,
        },
      ]);
  }

  describe("successful adjustments", () => {
    it.each([
      { quantityDelta: 5, quantityAfter: 15 },
      { quantityDelta: -2, quantityAfter: 8 },
      { quantityDelta: -10, quantityAfter: 0 },
    ])(
      "applies quantity $quantityDelta and returns stock $quantityAfter",
      async ({ quantityDelta, quantityAfter }) => {
        mockNewAdjustment();

        manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([
          {
            ...movementRow,
            quantityDelta,
            quantityAfter,
          },
        ]);

        const result = await service.createAdjustment(
          businessId,
          userId,
          inventoryId,
          {
            ...validPayload,
            quantityDelta,
          },
        );

        expect(result).toEqual({
          inventoryId,
          movementId: "105",
          sku,
          movementType: "MANUAL_ADJUSTMENT",
          quantityBefore: 10,
          quantityDelta,
          quantityAfter,
          reason: validPayload.reason,
          notes: validPayload.notes,
          performedByUserId: userId,
          idempotencyKey,
          createdAt,
        });

        expect(manager.query).toHaveBeenCalledTimes(5);

        expect(manager.query.mock.calls[3][1]).toEqual([
          quantityAfter,
          businessId,
          inventoryId,
        ]);
      },
    );

    it("normalizes omitted notes to an empty string", async () => {
      mockNewAdjustment();

      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([
        {
          ...movementRow,
          notes: "",
        },
      ]);

      const result = await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        {
          ...validPayload,
          notes: undefined,
        },
      );

      expect(result.notes).toBe("");
      expect(manager.query.mock.calls[4][1]?.[5]).toBe("");
    });

    it("preserves movement identifiers beyond the safe integer range", async () => {
      const movementId = "9007199254740993";

      mockNewAdjustment();

      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([
        {
          ...movementRow,
          movementId,
        },
      ]);

      const result = await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        validPayload,
      );

      expect(result.movementId).toBe(movementId);
    });
  });

  describe("transaction and audit behaviour", () => {
    it("uses READ COMMITTED and acquires locks before updating stock", async () => {
      mockNewAdjustment();

      manager.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([movementRow]);

      await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        validPayload,
      );

      expect(transaction).toHaveBeenCalledWith(
        "READ COMMITTED",
        expect.any(Function),
      );

      const lockCall = manager.query.mock.calls[0];
      const inventoryCall = manager.query.mock.calls[1];
      const movementCall = manager.query.mock.calls[2];

      expect(lockCall[0]).toContain("pg_advisory_xact_lock");
      expect(lockCall[1]).toEqual([businessId, idempotencyKey]);

      expect(inventoryCall[0]).toContain("FOR UPDATE");
      expect(inventoryCall[0]).toContain("business_id = $1");
      expect(inventoryCall[0]).toContain("id = $2");
      expect(inventoryCall[1]).toEqual([businessId, inventoryId]);

      expect(movementCall[0]).toContain("business_id = $1");
      expect(movementCall[0]).toContain("idempotency_key = $2");
      expect(movementCall[1]).toEqual([businessId, idempotencyKey]);
    });

    it("updates available stock without modifying the opening balance", async () => {
      mockNewAdjustment();

      manager.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([movementRow]);

      await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        validPayload,
      );

      const updateCall = manager.query.mock.calls[3];

      expect(updateCall[0]).toContain("UPDATE inventory_skus");
      expect(updateCall[0]).toContain("available_stock = $1");
      expect(updateCall[0]).toContain("updated_at = NOW()");
      expect(updateCall[0]).toContain("business_id = $2");
      expect(updateCall[0]).toContain("id = $3");
      expect(updateCall[0]).not.toContain("initial_stock");

      expect(updateCall[1]).toEqual([8, businessId, inventoryId]);
    });

    it("records the movement with tenant and actor audit information", async () => {
      mockNewAdjustment();

      manager.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([movementRow]);

      await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        validPayload,
      );

      const insertCall = manager.query.mock.calls[4];

      expect(insertCall[0]).toContain("INSERT INTO inventory_movements");
      expect(insertCall[0]).toContain("'MANUAL_ADJUSTMENT'");
      expect(insertCall[0]).toContain("performed_by_user_id");
      expect(insertCall[0]).toContain("idempotency_key");

      expect(insertCall[1]).toEqual([
        businessId,
        sku,
        -2,
        8,
        `ADJ-${idempotencyKey}`,
        validPayload.notes,
        userId,
        idempotencyKey,
        validPayload.reason,
      ]);
    });
  });

  describe("stock validation", () => {
    it.each([0, 1.5, -1.5, NaN, Infinity, -Infinity, -2147483649, 2147483648])(
      "rejects invalid adjustment quantity %p",
      async (quantityDelta) => {
        mockNewAdjustment();

        await expect(
          service.createAdjustment(businessId, userId, inventoryId, {
            ...validPayload,
            quantityDelta,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);

        // Invalid adjustments must not reach either database write.
        expect(manager.query).toHaveBeenCalledTimes(3);
      },
    );

    it("rejects an adjustment resulting in negative stock", async () => {
      mockNewAdjustment();

      await expect(
        service.createAdjustment(businessId, userId, inventoryId, {
          ...validPayload,
          quantityDelta: -11,
        }),
      ).rejects.toThrow("Adjustment would result in negative available stock.");

      expect(manager.query).toHaveBeenCalledTimes(3);
    });

    it("rejects an adjustment exceeding PostgreSQL integer limits", async () => {
      mockNewAdjustment(2147483647);

      await expect(
        service.createAdjustment(businessId, userId, inventoryId, {
          ...validPayload,
          quantityDelta: 1,
        }),
      ).rejects.toThrow(
        "Adjustment would exceed the maximum supported stock quantity.",
      );

      expect(manager.query).toHaveBeenCalledTimes(3);
    });

    it("accepts the maximum supported resulting stock", async () => {
      mockNewAdjustment(2147483646);

      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([
        {
          ...movementRow,
          quantityDelta: 1,
          quantityAfter: 2147483647,
        },
      ]);

      const result = await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        {
          ...validPayload,
          quantityDelta: 1,
        },
      );

      expect(result.quantityBefore).toBe(2147483646);
      expect(result.quantityAfter).toBe(2147483647);
    });
  });

  describe("tenant-scoped inventory lookup", () => {
    it("rejects inventory not found within the requested business", async () => {
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

      await expect(
        service.createAdjustment(businessId, userId, inventoryId, validPayload),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(manager.query).toHaveBeenCalledTimes(2);
    });
  });

  describe("idempotent adjustments", () => {
    it("returns the original movement without changing stock again", async () => {
      // Current stock has changed since the original adjustment.
      mockExistingAdjustment({}, 25);

      const result = await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        validPayload,
      );

      expect(result.movementId).toBe("105");
      expect(result.quantityBefore).toBe(10);
      expect(result.quantityAfter).toBe(8);
      expect(result.createdAt).toEqual(createdAt);

      // Only locking and lookup queries are permitted on a retry.
      expect(manager.query).toHaveBeenCalledTimes(3);
    });

    it("normalizes uppercase idempotency keys", async () => {
      mockExistingAdjustment();

      const result = await service.createAdjustment(
        businessId,
        userId,
        inventoryId,
        {
          ...validPayload,
          idempotencyKey: idempotencyKey.toUpperCase(),
        },
      );

      expect(result.idempotencyKey).toBe(idempotencyKey);

      expect(manager.query.mock.calls[0][1]).toEqual([
        businessId,
        idempotencyKey,
      ]);

      expect(manager.query).toHaveBeenCalledTimes(3);
    });

    it.each([
      { sku: "ANOTHER-SKU" },
      { quantityDelta: -3 },
      { reason: "different_reason" },
      { notes: "Different notes" },
      { movementType: "STOCK_RECEIPT" },
      { performedByUserId: anotherUserId },
    ])("rejects conflicting movement data %p", async (overrides) => {
      mockExistingAdjustment(overrides);

      await expect(
        service.createAdjustment(businessId, userId, inventoryId, validPayload),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(manager.query).toHaveBeenCalledTimes(3);
    });
  });

  describe("database failures", () => {
    it("propagates a stock update failure without inserting a movement", async () => {
      const databaseError = new Error("Stock update failed");

      mockNewAdjustment();

      manager.query.mockRejectedValueOnce(databaseError);

      await expect(
        service.createAdjustment(businessId, userId, inventoryId, validPayload),
      ).rejects.toBe(databaseError);

      expect(manager.query).toHaveBeenCalledTimes(4);
    });

    it("propagates a movement insertion failure to the transaction manager", async () => {
      const databaseError = new Error("Movement insertion failed");

      mockNewAdjustment();

      manager.query
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(databaseError);

      await expect(
        service.createAdjustment(businessId, userId, inventoryId, validPayload),
      ).rejects.toBe(databaseError);

      expect(manager.query).toHaveBeenCalledTimes(5);
    });
  });
});
