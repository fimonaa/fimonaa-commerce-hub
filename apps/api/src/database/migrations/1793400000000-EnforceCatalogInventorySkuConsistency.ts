import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Protects SKU consistency between catalogue variants and inventory.
 *
 * A linked variant and inventory record must share the same SKU.
 * Once linked, neither SKU may be changed independently.
 *
 * This migration does not modify stock quantities or movements.
 */
export class EnforceCatalogInventorySkuConsistency1793400000000 implements MigrationInterface {
  name = "EnforceCatalogInventorySkuConsistency1793400000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    /**
     * STEP 1: Verify existing relationships before enabling enforcement.
     *
     * Fail the migration rather than silently modifying inconsistent data.
     */
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM catalog_inventory_links l
          JOIN product_variants v
            ON v.business_id = l.business_id
           AND v.id = l.variant_id
          JOIN inventory_skus i
            ON i.business_id = l.business_id
           AND i.id = l.inventory_sku_id
          WHERE v.sku IS DISTINCT FROM i.sku
        ) THEN
          RAISE EXCEPTION
            'Existing catalogue inventory links contain mismatched SKUs';
        END IF;
      END;
      $$
    `);

    /**
     * STEP 2: Validate SKU equality whenever a relationship is created
     * or its referenced records are changed.
     *
     * Row locks serialize linking with concurrent SKU updates.
     */
    await queryRunner.query(`
      CREATE FUNCTION enforce_catalog_inventory_link_sku()
      RETURNS TRIGGER AS $$
      DECLARE
        variant_sku TEXT;
        inventory_sku TEXT;
      BEGIN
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

        IF variant_sku IS NULL
           OR inventory_sku IS NULL
           OR variant_sku IS DISTINCT FROM inventory_sku THEN
          RAISE EXCEPTION
            'Catalogue variant SKU must match inventory SKU'
            USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER catalog_inventory_link_sku_check
      BEFORE INSERT OR UPDATE
      ON catalog_inventory_links
      FOR EACH ROW
      EXECUTE FUNCTION enforce_catalog_inventory_link_sku()
    `);

    /**
     * STEP 3: Prevent independently changing the SKU of a linked record.
     *
     * SKU changes remain possible for records without inventory links.
     */
    await queryRunner.query(`
      CREATE FUNCTION prevent_linked_catalog_sku_change()
      RETURNS TRIGGER AS $$
      BEGIN
        IF NEW.sku IS DISTINCT FROM OLD.sku
           AND EXISTS (
             SELECT 1
             FROM catalog_inventory_links
             WHERE business_id = OLD.business_id
               AND variant_id = OLD.id
           ) THEN
          RAISE EXCEPTION
            'Cannot change SKU of a linked catalogue variant'
            USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER prevent_linked_variant_sku_update
      BEFORE UPDATE OF sku
      ON product_variants
      FOR EACH ROW
      EXECUTE FUNCTION prevent_linked_catalog_sku_change()
    `);

    await queryRunner.query(`
      CREATE FUNCTION prevent_linked_inventory_sku_change()
      RETURNS TRIGGER AS $$
      BEGIN
        IF NEW.sku IS DISTINCT FROM OLD.sku
           AND EXISTS (
             SELECT 1
             FROM catalog_inventory_links
             WHERE business_id = OLD.business_id
               AND inventory_sku_id = OLD.id
           ) THEN
          RAISE EXCEPTION
            'Cannot change SKU of linked inventory'
            USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER prevent_linked_inventory_sku_update
      BEFORE UPDATE OF sku
      ON inventory_skus
      FOR EACH ROW
      EXECUTE FUNCTION prevent_linked_inventory_sku_change()
    `);
  }

  /**
   * Automatic rollback is disabled because removing these safeguards
   * could allow inconsistent catalogue and inventory relationships.
   */
  public async down(): Promise<void> {
    throw new Error(
      "Automatic rollback is disabled for SKU consistency safeguards. " +
        "A reviewed rollback plan is required.",
    );
  }
}
