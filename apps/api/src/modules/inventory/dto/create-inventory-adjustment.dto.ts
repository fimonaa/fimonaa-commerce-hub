import { Transform } from "class-transformer";
import {
  IsDefined,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  ValidateIf,
} from "class-validator";

/**
 * Validates manual inventory adjustments while keeping
 * adjustment reasons independent of industry-specific conventions.
 */
export class CreateInventoryAdjustmentDto {
  /**
   * Positive quantities increase stock.
   * Negative quantities decrease stock.
   *
   * Zero is not permitted because every adjustment must
   * represent an actual inventory change.
   */
  @IsDefined()
  @IsInt()
  @Min(-2147483648)
  @Max(2147483647)
  @NotEquals(0)
  quantityDelta!: number;

  /**
   * Required business-defined reason for the adjustment.
   * Supports different operational workflows across industries.
   */
  @IsDefined()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  reason!: string;

  /**
   * Optional additional context for operational auditing.
   */
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MaxLength(1000)
  notes?: string;

  /**
   * Client-generated identifier used to prevent duplicate
   * stock adjustments when a request is retried.
   */
  @IsDefined()
  @IsUUID()
  idempotencyKey!: string;
}
