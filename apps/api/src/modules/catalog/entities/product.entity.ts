import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

export type ProductStatus = "draft" | "active" | "archived";

/**
 * Represents a product belonging to a business.
 *
 * Products contain shared catalogue information.
 * Sellable configurations are represented separately
 * by product variants.
 *
 * Database constraints and tenant relationships are
 * maintained through versioned migrations.
 */
@Entity({ name: "products" })
export class Product {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "business_id", type: "uuid" })
  businessId!: string;

  @Column({ name: "product_code", type: "text", nullable: true })
  productCode!: string | null;

  @Column({ type: "text" })
  name!: string;

  @Column({ type: "text", nullable: true })
  category!: string | null;

  @Column({ type: "text", nullable: true })
  description!: string | null;

  @Column({ type: "varchar", length: 20, default: "draft" })
  status!: ProductStatus;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
