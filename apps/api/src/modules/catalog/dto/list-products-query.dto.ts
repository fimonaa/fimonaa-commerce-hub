import { Transform, Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

/**
 * Supported product lifecycle filters.
 *
 * Only predefined values are accepted to prevent arbitrary
 * filter expressions from reaching the database layer.
 */
export const PRODUCT_STATUSES = ["all", "draft", "active", "archived"] as const;

export type ProductStatusFilter = (typeof PRODUCT_STATUSES)[number];

/**
 * Validates filtering and pagination for GET /api/catalog/products.
 *
 * The authenticated business ID is resolved separately from
 * the request context and must never be supplied by the client.
 */
export class ListProductsQueryDto {
  // Normalize search input before validation and database querying.
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  search?: string;

  // Reject unsupported lifecycle statuses.
  @IsOptional()
  @IsIn(PRODUCT_STATUSES)
  status: ProductStatusFilter = "all";

  // Convert URL query parameters to numbers before validation.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  // Bound page size to avoid unnecessarily expensive queries.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
}
