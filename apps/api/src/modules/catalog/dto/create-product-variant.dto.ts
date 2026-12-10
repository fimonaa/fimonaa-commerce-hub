import { Transform } from "class-transformer";
import {
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

/**
 * Validates variant creation independently of product categories.
 *
 * SKU conventions and variant attributes belong to the business,
 * allowing the catalogue to support different industries.
 */
export class CreateProductVariantDto {
  /**
   * The business-defined SKU.
   *
   * Existing imported SKUs must be preserved exactly apart from
   * surrounding whitespace. SKU generation will be implemented
   * separately through configurable business rules.
   */
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  sku!: string;

  /**
   * Flexible attributes such as size, colour, material or finish.
   *
   * The database stores these as JSONB rather than fixed columns.
   */
  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;

  /**
   * Optional barcode supplied by the business or manufacturer.
   */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  barcode?: string;
}
