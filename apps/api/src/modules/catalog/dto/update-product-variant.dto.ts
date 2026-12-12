import { Transform } from "class-transformer";
import {
  IsIn,
  IsObject,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

import type { ProductStatus } from "../entities/product.entity";

/**
 * Validates partial variant updates without imposing
 * industry-specific SKU or attribute conventions.
 */
export class UpdateProductVariantDto {
  /**
   * The business-defined SKU.
   *
   * SKU changes are permitted only when they do not violate
   * existing catalogue and inventory relationships.
   */
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  sku?: string;

  /**
   * Replaces the complete attribute object when provided.
   *
   * Attributes remain flexible across different product industries.
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  attributes?: Record<string, unknown>;

  /**
   * Allows barcode updates or explicitly clearing a barcode with null.
   */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  barcode?: string | null;

  /**
   * Controls the variant lifecycle independently of its parent product.
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(["draft", "active", "archived"])
  status?: ProductStatus;
}
