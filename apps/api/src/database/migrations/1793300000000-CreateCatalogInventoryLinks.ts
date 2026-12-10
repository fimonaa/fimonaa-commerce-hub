import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Establishes tenant-scoped relationships between catalogue variants
 * and existing inventory records.
 *
 * Linking records does not create inventory, change stock quantities,
 * or modify existing inventory movements.
 */
export class CreateCatalogInventoryLinks1793300000000 implements MigrationInterface {
  name = "CreateCatalogInventoryLinks1793300000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    /**
     * STEP 1: Add composite uniqueness for tenant-scoped references.
     *
     * Both tables already have UUID primary keys.
     * These additional constraints allow foreign keys to verify
     * the business identifier alongside each record identifier.
     */
    await queryRunner.query(`
      ALTER TABLE product_variants
      ADD CONSTRAINT product_variants_business_id_id_unique
      UNIQUE (business_id, id)
    `);

    await queryRunner.query(`
      ALTER TABLE inventory_skus
      ADD CONSTRAINT inventory_skus_business_id_id_unique
      UNIQUE (business_id, id)
    `);

    /**
     * STEP 2: Create the catalogue-to-inventory relationship.
     *
     * Each variant can link to one inventory record.
     * Each inventory record can link to one variant.
     *
     * Composite foreign keys prevent cross-business links.
     */
    await queryRunner.query(`
      CREATE TABLE catalog_inventory_links (
        business_id UUID NOT NULL,

        variant_id UUID NOT NULL,

        inventory_sku_id UUID NOT NULL,

        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT catalog_inventory_links_pkey
          PRIMARY KEY (business_id, variant_id),

        CONSTRAINT catalog_inventory_links_inventory_unique
          UNIQUE (business_id, inventory_sku_id),

        CONSTRAINT catalog_inventory_links_variant_fkey
          FOREIGN KEY (business_id, variant_id)
          REFERENCES product_variants (business_id, id)
          ON DELETE RESTRICT,

        CONSTRAINT catalog_inventory_links_inventory_fkey
          FOREIGN KEY (business_id, inventory_sku_id)
          REFERENCES inventory_skus (business_id, id)
          ON DELETE RESTRICT
      )
    `);

    /**
     * STEP 3: Support inventory-to-catalogue lookups.
     *
     * The unique constraint on (business_id, inventory_sku_id)
     * already provides an index for this access pattern.
     *
     * No additional index is necessary at this stage.
     */
  }

  /**
   * Automatic rollback is disabled to protect catalogue
   * and inventory relationships from accidental deletion.
   */
  public async down(): Promise<void> {
    throw new Error(
      "Automatic rollback is disabled for catalogue inventory links. " +
        "A reviewed data-preserving rollback plan is required.",
    );
  }
}
