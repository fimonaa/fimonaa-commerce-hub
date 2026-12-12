import { Transform } from "class-transformer";
import {
  IsIn,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import type { ProductStatus } from "../entities/product.entity";

/**
 * Validates partial product updates.
 *
 * Undefined fields are left unchanged. Nullable fields accept
 * explicit null values so users can clear optional product details.
 *
 * Business ownership is resolved from the authenticated context.
 */
export class UpdateProductDto {
  // A supplied product name must always contain meaningful text.
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  // Product codes are business-defined and can be cleared.
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  productCode?: string | null;

  // Categories remain industry-agnostic.
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  category?: string | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MaxLength(10000)
  description?: string | null;

  // Product lifecycle changes are explicit and restricted to valid states.
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(["draft", "active", "archived"])
  status?: ProductStatus;
}
