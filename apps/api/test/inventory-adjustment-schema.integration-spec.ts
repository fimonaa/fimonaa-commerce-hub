import { randomUUID } from "node:crypto";
import { DataSource, QueryRunner } from "typeorm";

import { createTestDataSource } from "./helpers/create-test-data-source";

describe("Inventory adjustment schema integration", () => {
  let dataSource: DataSource;
  let queryRunner: QueryRunner;

  let businessAId: string;
  let businessBId: string;
  let userId: string;
  let sku: string;

  /**
   * Creates an inventory record within the current test transaction.
   * Both businesses can use the same SKU independently.
   */
  const createInventory = async (
    businessId: string,
    inventorySku: string,
  ): Promise<void> => {
    await queryRunner.query(
      `
        INSERT INTO inventory_skus (
          business_id,
          sku,
          product_name,
          initial_stock,
          available_stock,
          source_sheet,
          source_row
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        businessId,
        inventorySku,
        "Inventory Adjustment Test Product",
        10,
        10,
        "Integration Test",
        1,
      ],
    );
  };

  /**
   * Inserts a movement directly into PostgreSQL so database
   * safeguards can be tested independently of application logic.
   */
  const createMovement = async (
    overrides: Record<string, unknown> = {},
  ): Promise<string> => {
    const movement = {
      businessId: businessAId,
      sku,
      movementType: "MANUAL_ADJUSTMENT",
      quantityDelta: -2,
      quantityAfter: 8,
      reference: `ADJ-${randomUUID()}`,
      notes: "Inventory adjustment integration test",
      performedByUserId: userId,
      idempotencyKey: randomUUID(),
      reason: "damaged_stock",
      ...overrides,
    };

    const rows: Array<{ id: string }> = await queryRunner.query(
      `
        INSERT INTO inventory_movements (
          business_id,
          sku,
          movement_type,
          quantity_delta,
          quantity_after,
          reference,
          notes,
          performed_by_user_id,
          idempotency_key,
          reason
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10
        )
        RETURNING id
      `,
      [
        movement.businessId,
        movement.sku,
        movement.movementType,
        movement.quantityDelta,
        movement.quantityAfter,
        movement.reference,
        movement.notes,
        movement.performedByUserId,
        movement.idempotencyKey,
        movement.reason,
      ],
    );

    return String(rows[0].id);
  };

  /**
   * Savepoints allow rejected SQL statements to be tested
   * without invalidating the surrounding transaction.
   */
  const expectConstraintViolation = async (
    operation: () => Promise<unknown>,
    expectedCode: string,
    expectedConstraint: string,
  ): Promise<void> => {
    await queryRunner.query("SAVEPOINT inventory_adjustment_constraint_test");

    try {
      await expect(operation()).rejects.toMatchObject({
        code: expectedCode,
        constraint: expectedConstraint,
      });
    } finally {
      await queryRunner.query(
        "ROLLBACK TO SAVEPOINT inventory_adjustment_constraint_test",
      );

      await queryRunner.query(
        "RELEASE SAVEPOINT inventory_adjustment_constraint_test",
      );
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
    userId = randomUUID();
    sku = `SKU-${randomUUID()}`;

    /**
     * Create isolated business and user fixtures.
     * Rolling back the transaction removes all test records.
     */
    await queryRunner.query(
      `
        INSERT INTO businesses (id, name, slug, status)
        VALUES
          ($1, 'Inventory Adjustment Test A', $2, 'active'),
          ($3, 'Inventory Adjustment Test B', $4, 'active')
      `,
      [
        businessAId,
        `inventory-adjustment-${businessAId}`,
        businessBId,
        `inventory-adjustment-${businessBId}`,
      ],
    );

    await queryRunner.query(
      `
        INSERT INTO users (id, email, status)
        VALUES ($1, $2, 'active')
      `,
      [userId, `inventory-adjustment-${userId}@example.com`],
    );

    await createInventory(businessAId, sku);
    await createInventory(businessBId, sku);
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

  it("preserves compatibility with historical opening-balance movements", async () => {
    const movementId = await createMovement({
      movementType: "OPENING_BALANCE",
      quantityDelta: 10,
      quantityAfter: 10,
      performedByUserId: null,
      idempotencyKey: null,
      reason: null,
    });

    const rows = await queryRunner.query(
      `
        SELECT
          movement_type,
          performed_by_user_id,
          idempotency_key,
          reason
        FROM inventory_movements
        WHERE id = $1
      `,
      [movementId],
    );

    expect(rows).toHaveLength(1);

    expect(rows[0]).toMatchObject({
      movement_type: "OPENING_BALANCE",
      performed_by_user_id: null,
      idempotency_key: null,
      reason: null,
    });
  });

  it("accepts a valid manual adjustment with complete audit fields", async () => {
    const idempotencyKey = randomUUID();

    const movementId = await createMovement({
      idempotencyKey,
    });

    const rows = await queryRunner.query(
      `
        SELECT
          business_id,
          sku,
          movement_type,
          quantity_delta,
          quantity_after,
          performed_by_user_id,
          idempotency_key,
          reason
        FROM inventory_movements
        WHERE id = $1
      `,
      [movementId],
    );

    expect(rows).toHaveLength(1);

    expect(rows[0]).toMatchObject({
      business_id: businessAId,
      sku,
      movement_type: "MANUAL_ADJUSTMENT",
      quantity_delta: -2,
      quantity_after: 8,
      performed_by_user_id: userId,
      idempotency_key: idempotencyKey,
      reason: "damaged_stock",
    });
  });

  it("rejects manual adjustments without a responsible user", async () => {
    await expectConstraintViolation(
      () =>
        createMovement({
          performedByUserId: null,
        }),
      "23514",
      "inventory_movements_manual_adjustment_check",
    );
  });

  it("rejects manual adjustments referencing a nonexistent user", async () => {
    await expectConstraintViolation(
      () =>
        createMovement({
          performedByUserId: randomUUID(),
        }),
      "23503",
      "inventory_movements_performed_by_user_fkey",
    );
  });

  it("rejects manual adjustments without an idempotency key", async () => {
    await expectConstraintViolation(
      () =>
        createMovement({
          idempotencyKey: null,
        }),
      "23514",
      "inventory_movements_manual_adjustment_check",
    );
  });

  it.each([null, "", "   "])(
    "rejects manual adjustments with an invalid reason: %p",
    async (reason) => {
      await expectConstraintViolation(
        () => createMovement({ reason }),
        "23514",
        "inventory_movements_manual_adjustment_check",
      );
    },
  );

  it("rejects zero-quantity manual adjustments", async () => {
    await expectConstraintViolation(
      () =>
        createMovement({
          quantityDelta: 0,
          quantityAfter: 10,
        }),
      "23514",
      "inventory_movements_manual_adjustment_check",
    );
  });

  it("rejects manual adjustments with negative resulting stock", async () => {
    await expectConstraintViolation(
      () =>
        createMovement({
          quantityDelta: -11,
          quantityAfter: -1,
        }),
      "23514",
      "inventory_movements_manual_adjustment_check",
    );
  });

  it("accepts adjustments resulting in zero available stock", async () => {
    const movementId = await createMovement({
      quantityDelta: -10,
      quantityAfter: 0,
    });

    expect(movementId).toBeDefined();
  });

  it("rejects duplicate idempotency keys within one business", async () => {
    const idempotencyKey = randomUUID();

    await createMovement({ idempotencyKey });

    await expectConstraintViolation(
      () => createMovement({ idempotencyKey }),
      "23505",
      "inventory_movements_business_idempotency_unique",
    );
  });

  it("allows identical idempotency keys across different businesses", async () => {
    const idempotencyKey = randomUUID();

    const movementAId = await createMovement({
      businessId: businessAId,
      idempotencyKey,
    });

    const movementBId = await createMovement({
      businessId: businessBId,
      idempotencyKey,
    });

    expect(movementAId).not.toBe(movementBId);
  });

  it("prevents deletion of users referenced by inventory movements", async () => {
    await createMovement();

    await expectConstraintViolation(
      () => queryRunner.query("DELETE FROM users WHERE id = $1", [userId]),
      "23503",
      "inventory_movements_performed_by_user_fkey",
    );
  });
});
