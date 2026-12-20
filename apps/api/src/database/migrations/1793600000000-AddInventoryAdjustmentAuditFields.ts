import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Extends inventory movements with operational adjustment audit fields.
 *
 * Historical opening-balance movements remain valid.
 * Manual adjustments require user accountability, a reason,
 * and a business-scoped idempotency key.
 *
 * This migration does not modify existing inventory quantities.
 */
export class AddInventoryAdjustmentAuditFields1793600000000 implements MigrationInterface {
  name = "AddInventoryAdjustmentAuditFields1793600000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    /**
     * Keep audit fields nullable for compatibility with historical
     * opening-balance movements and future automated operations.
     */
    await queryRunner.query(`
      ALTER TABLE inventory_movements
      ADD COLUMN performed_by_user_id UUID,
      ADD COLUMN idempotency_key UUID,
      ADD COLUMN reason TEXT
    `);

    /**
     * Preserve the responsible user's identity independently
     * of changes to their business membership.
     */
    await queryRunner.query(`
      ALTER TABLE inventory_movements
      ADD CONSTRAINT inventory_movements_performed_by_user_fkey
      FOREIGN KEY (performed_by_user_id)
      REFERENCES users(id)
      ON DELETE RESTRICT
    `);

    /**
     * Prevent duplicate requests from creating multiple movements
     * within the same business.
     *
     * Historical movements without an idempotency key are excluded.
     */
    await queryRunner.query(`
      CREATE UNIQUE INDEX inventory_movements_business_idempotency_unique
      ON inventory_movements (business_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL
    `);

    /**
     * Manual adjustments must contain sufficient audit information
     * and represent an actual, non-negative resulting stock change.
     *
     * Other movement types retain their existing behaviour.
     */
    await queryRunner.query(`
      ALTER TABLE inventory_movements
      ADD CONSTRAINT inventory_movements_manual_adjustment_check
      CHECK (
        movement_type <> 'MANUAL_ADJUSTMENT'
        OR (
          performed_by_user_id IS NOT NULL
          AND idempotency_key IS NOT NULL
          AND reason IS NOT NULL
          AND BTRIM(reason) <> ''
          AND quantity_delta <> 0
          AND quantity_after >= 0
        )
      )
    `);
  }

  public async down(): Promise<void> {
    /**
     * Removing these fields could permanently destroy operational
     * audit history and duplicate-request protection.
     */
    throw new Error(
      "Automatic rollback is disabled for inventory adjustment audit fields. " +
        "A reviewed data-preserving rollback plan is required.",
    );
  }
}
