import type { InventoryStockStatus } from "../dto/list-inventory-query.dto";

// Stock status is derived from availableStock rather than stored separately.
// This ensures the response always reflects the current inventory quantity.
export type InventoryItemStatus = Exclude<InventoryStockStatus, "all">;

export interface InventoryItem {
  // Stable internal identifier used for inventory operations,
  // independent of the business-defined SKU format.
  id: string;
  sku: string;
  productName: string;
  initialStock: number | null;
  availableStock: number;
  stockStatus: InventoryItemStatus;
  sourceSheet: string;
  sourceRow: number;
  updatedAt: Date;
}

export interface InventoryPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface InventoryListResponse {
  data: InventoryItem[];
  meta: InventoryPaginationMeta;
}

/**
 * Represents the recorded result of a manual inventory adjustment.
 *
 * Identical retried requests return the original movement result,
 * rather than the current inventory quantity.
 */
export interface InventoryAdjustmentResponse {
  inventoryId: string;

  // PostgreSQL BIGSERIAL identifiers are represented as strings
  // to avoid JavaScript integer precision loss.
  movementId: string;

  sku: string;
  movementType: "MANUAL_ADJUSTMENT";

  // Historical stock quantities associated with this movement,
  // not necessarily the current available inventory.
  quantityBefore: number;
  quantityDelta: number;
  quantityAfter: number;

  reason: string;
  notes: string;
  performedByUserId: string;
  idempotencyKey: string;
  createdAt: Date;
}
