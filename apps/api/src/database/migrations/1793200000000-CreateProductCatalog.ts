import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Creates the tenant-scoped product catalogue.
 *
 * Products represent items sold by a business.
 * Variants represent specific sellable configurations.
 *
 * The catalogue is industry-independent. Variant attributes
 * can describe clothing sizes, jewellery materials, home
 * decor finishes or other business-specific characteristics.
 *
 * Existing inventory tables and stock quantities are untouched.
 */
export class CreateProductCatalog1793200000000 implements MigrationInterface {
  name = "CreateProductCatalog1793200000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    /**
     * STEP 1: Create products.
     *
     * Product codes are optional business identifiers.
     * UUIDs remain the internal primary keys.
     */
    await queryRunner.query(`
      CREATE TABLE products (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

        business_id UUID NOT NULL
          REFERENCES businesses(id) ON DELETE RESTRICT,

        product_code TEXT,

        name TEXT NOT NULL,

        category TEXT,

        description TEXT,

        status VARCHAR(20) NOT NULL DEFAULT 'draft',

        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT products_name_check
          CHECK (LENGTH(TRIM(name)) > 0),

        CONSTRAINT products_code_check
          CHECK (
            product_code IS NULL
            OR LENGTH(TRIM(product_code)) > 0
          ),

        CONSTRAINT products_status_check
          CHECK (status IN ('draft', 'active', 'archived')),

        CONSTRAINT products_business_id_id_unique
          UNIQUE (business_id, id)
      )
    `);

    /**
     * Product codes must be unique within a business.
     * Different businesses may use identical product codes.
     */
    await queryRunner.query(`
      CREATE UNIQUE INDEX products_business_code_unique_idx
      ON products (business_id, product_code)
      WHERE product_code IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX products_business_status_idx
      ON products (business_id, status)
    `);

    /**
     * STEP 2: Create product variants.
     *
     * JSONB attributes support different industries without
     * requiring separate size, colour or material columns.
     *
     * The composite foreign key ensures variants cannot
     * reference products belonging to another business.
     */
    await queryRunner.query(`
      CREATE TABLE product_variants (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

        business_id UUID NOT NULL
          REFERENCES businesses(id) ON DELETE RESTRICT,

        product_id UUID NOT NULL,

        sku TEXT NOT NULL,

        attributes JSONB NOT NULL DEFAULT '{}'::jsonb,

        barcode TEXT,

        status VARCHAR(20) NOT NULL DEFAULT 'active',

        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT product_variants_sku_check
          CHECK (LENGTH(TRIM(sku)) > 0),

        CONSTRAINT product_variants_attributes_check
          CHECK (jsonb_typeof(attributes) = 'object'),

        CONSTRAINT product_variants_barcode_check
          CHECK (
            barcode IS NULL
            OR LENGTH(TRIM(barcode)) > 0
          ),

        CONSTRAINT product_variants_status_check
          CHECK (status IN ('draft', 'active', 'archived')),

        CONSTRAINT product_variants_business_sku_unique
          UNIQUE (business_id, sku),

        CONSTRAINT product_variants_business_product_fkey
          FOREIGN KEY (business_id, product_id)
          REFERENCES products (business_id, id)
          ON DELETE RESTRICT
      )
    `);

    /**
     * Support efficient tenant-scoped product lookups.
     */
    await queryRunner.query(`
      CREATE INDEX product_variants_business_product_idx
      ON product_variants (business_id, product_id)
    `);

    await queryRunner.query(`
      CREATE INDEX product_variants_business_status_idx
      ON product_variants (business_id, status)
    `);
  }

  /**
   * Automatic rollback is disabled to prevent accidental
   * deletion of product and variant records.
   *
   * A reviewed, data-preserving rollback is required.
   */
  public async down(): Promise<void> {
    throw new Error(
      "Automatic rollback is disabled for the product catalogue. " +
        "A reviewed data-preserving rollback plan is required.",
    );
  }
}
