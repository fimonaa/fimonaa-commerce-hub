import { Transform } from "class-transformer";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

/**
 * Validates product creation requests.
 *
 * Business ownership and lifecycle status are controlled by the
 * backend rather than accepted from client input.
 */
export class CreateProductDto {
  // A product name is mandatory for every supported industry.
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  /**
   * Optional business-defined product identifier.
   *
   * Product codes are distinct from variant SKUs and may follow
   * different naming conventions for different businesses.
   */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  productCode?: string;

  // Free-form category supports fashion, jewellery and other industries.
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  category?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MaxLength(10000)
  description?: string;
}
