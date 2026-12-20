// These values must match the stock statuses accepted by the API.
export type InventoryStockStatus =
  | "all"
  | "in_stock"
  | "low_stock"
  | "out_of_stock";

// One inventory record returned by GET /api/inventory.
// With stable internal identifier used for inventory operations.
export interface InventoryItem {
  id: string;
  sku: string;
  productName: string;
  initialStock: number | null;
  availableStock: number;
  stockStatus: Exclude<InventoryStockStatus, "all">;
  sourceSheet: string;
  sourceRow: number;
  updatedAt: string;
}

// Pagination information returned by the API.
// Keeping this type aligned with the backend lets the UI navigate pages
// without downloading the entire inventory catalogue.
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

// These parameters correspond to the supported backend query parameters.
export interface InventoryQuery {
  search?: string;
  stockStatus?: InventoryStockStatus;
  page?: number;
  limit?: number;
}

/**
 * Represents a single logical stock adjustment.
 * The idempotency key must be reused when retrying the same request.
 */
export interface InventoryAdjustmentRequest {
  quantityDelta: number;
  reason: string;
  notes?: string;
  idempotencyKey: string;
}

/**
 * Audit record returned after a successful adjustment.
 * Stock quantities describe the original movement, not live inventory.
 */
export interface InventoryAdjustmentResponse {
  inventoryId: string;
  movementId: string;
  sku: string;
  movementType: "MANUAL_ADJUSTMENT";
  quantityBefore: number;
  quantityDelta: number;
  quantityAfter: number;
  reason: string;
  notes: string;
  performedByUserId: string;
  idempotencyKey: string;
  createdAt: string;
}
