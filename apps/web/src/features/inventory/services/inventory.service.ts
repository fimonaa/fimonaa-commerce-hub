import {
  apiGet,
  apiPost,
  type ApiRequestOptions,
} from "../../../services/api/client";
import type {
  InventoryAdjustmentRequest,
  InventoryAdjustmentResponse,
  InventoryListResponse,
  InventoryQuery,
} from "../types/inventory.types";

/**
 * Inventory operations require an authenticated workspace context.
 * Actual membership and role authorization are enforced by the API.
 */
function assertInventoryContext(options: ApiRequestOptions): void {
  if (!options.accessToken || !options.businessId) {
    throw new Error("Authentication and business selection are required.");
  }
}

// Build query parameters with URLSearchParams rather than concatenating
// raw user input into the URL.
export async function getInventory(
  query: InventoryQuery,
  options: ApiRequestOptions,
): Promise<InventoryListResponse> {
  assertInventoryContext(options);

  const params = new URLSearchParams();

  // Only include search when it contains meaningful text.
  const search = query.search?.trim();

  if (search) {
    params.set("search", search);
  }

  // The API defaults to "all", page 1, and 25 records per page.
  // Send the chosen values explicitly so requests are easy to inspect.
  params.set("stockStatus", query.stockStatus ?? "all");
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 25));

  const queryString = params.toString();

  // Reuse the shared client so API base URL and error handling stay
  // consistent across the dashboard and inventory features.
  return apiGet<InventoryListResponse>(`/inventory?${queryString}`, options);
}

/**
 * Submit an audited stock adjustment using the inventory record ID.
 * Preserve the caller's idempotency key so retries cannot apply
 * the same logical adjustment more than once.
 */
export async function createInventoryAdjustment(
  inventoryId: string,
  request: InventoryAdjustmentRequest,
  options: ApiRequestOptions,
): Promise<InventoryAdjustmentResponse> {
  assertInventoryContext(options);

  return apiPost<InventoryAdjustmentResponse>(
    `/inventory/${encodeURIComponent(inventoryId)}/adjustments`,
    request,
    options,
  );
}
