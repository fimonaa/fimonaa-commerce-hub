import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

export type ProductVariantStatus = "draft" | "active" | "archived";

export type ProductVariantAttributes = Record<string, unknown>;

/**
 * Represents a sellable configuration of a product.
 *
 * Each variant has its own SKU, while flexible JSONB
 * attributes support different industries and product types.
 *
 * Business ownership and product relationships are enforced
 * by database constraints defined in migrations.
 */
@Entity({ name: "product_variants" })
export class ProductVariant {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "business_id", type: "uuid" })
  businessId!: string;

  @Column({ name: "product_id", type: "uuid" })
  productId!: string;

  /**
   * SKU uniqueness is scoped to the owning business.
   * SKU formats remain configurable at the application level.
   */
  @Column({ type: "text" })
  sku!: string;

  /**
   * Stores industry-specific variant characteristics.
   *
   * Examples:
   * Fashion: { color: 'Black', size: 'M' }
   * Jewellery: { material: 'Silver', finish: 'Polished' }
   * Home decor: { dimensions: '40x60', finish: 'Matte' }
   */
  @Column({ type: "jsonb", default: () => "'{}'::jsonb" })
  attributes!: ProductVariantAttributes;

  @Column({ type: "text", nullable: true })
  barcode!: string | null;

  @Column({ type: "varchar", length: 20, default: "active" })
  status!: ProductVariantStatus;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
