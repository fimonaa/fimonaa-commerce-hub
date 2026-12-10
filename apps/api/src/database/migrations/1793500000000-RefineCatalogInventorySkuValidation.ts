import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Refines SKU validation so foreign key constraints remain responsible
 * for rejecting missing or cross-business catalogue references.
 *
 * SKU equality is still enforced whenever both referenced records exist.
 */
export class RefineCatalogInventorySkuValidation1793500000000 implements MigrationInterface {
  name = "RefineCatalogInventorySkuValidation1793500000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION enforce_catalog_inventory_link_sku()
      RETURNS TRIGGER AS $$
      DECLARE
        variant_sku TEXT;
        inventory_sku TEXT;
      BEGIN
        /*
         * Lock referenced records while checking their SKU values.
         * Missing records are handled by the existing foreign keys.
         */
        SELECT sku INTO variant_sku
        FROM product_variants
        WHERE business_id = NEW.business_id
          AND id = NEW.variant_id
        FOR SHARE;

        SELECT sku INTO inventory_sku
        FROM inventory_skus
        WHERE business_id = NEW.business_id
          AND id = NEW.inventory_sku_id
        FOR SHARE;

        /*
         * Let PostgreSQL report foreign key violations when either
         * referenced record does not belong to this business.
         */
        IF variant_sku IS NULL OR inventory_sku IS NULL THEN
          RETURN NEW;
        END IF;

        /*
         * Existing references must have matching SKU values.
         */
        IF variant_sku IS DISTINCT FROM inventory_sku THEN
          RAISE EXCEPTION
            'Catalogue variant SKU must match inventory SKU'
            USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
  }

  /**
   * Automatic rollback is disabled to avoid accidentally restoring
   * an outdated validation function.
   */
  public async down(): Promise<void> {
    throw new Error(
      "Automatic rollback is disabled for catalogue SKU validation. " +
        "A reviewed rollback plan is required.",
    );
  }
}
