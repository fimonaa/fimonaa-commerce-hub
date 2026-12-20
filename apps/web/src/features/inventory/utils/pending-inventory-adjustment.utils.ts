import type {
  InventoryAdjustmentRequest,
} from "../types/inventory.types";

export interface PendingInventoryAdjustment {
  userId: string;
  businessId: string;
  inventoryId: string;
  request: InventoryAdjustmentRequest;
  submittedAt: string;
}

const STORAGE_PREFIX = "commerce-hub:inventory-adjustment:v1";

function getStorageKey(
  userId: string,
  businessId: string,
): string {
  return `${STORAGE_PREFIX}:${userId}:${businessId}`;
}

/**
 * Identify storage changes affecting the current workspace.
 * A null key represents a storage-wide clear event.
 */
export function isPendingInventoryAdjustmentStorageKey(
  key: string | null,
  userId: string,
  businessId: string,
): boolean {
  return key === null || key === getStorageKey(userId, businessId);
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validate persisted data before allowing an adjustment to be retried.
 * Browser storage must not be treated as trusted application state.
 */
function isPendingAdjustment(
  value: unknown,
): value is PendingInventoryAdjustment {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const pending = value as Partial<PendingInventoryAdjustment>;
  const request = pending.request;

  return (
    typeof pending.userId === "string" &&
    UUID_PATTERN.test(pending.userId) &&
    typeof pending.businessId === "string" &&
    UUID_PATTERN.test(pending.businessId) &&
    typeof pending.inventoryId === "string" &&
    UUID_PATTERN.test(pending.inventoryId) &&
    typeof pending.submittedAt === "string" &&
    Number.isFinite(Date.parse(pending.submittedAt)) &&
    typeof request === "object" &&
    request !== null &&
    Number.isInteger(request.quantityDelta) &&
    request.quantityDelta !== 0 &&
    request.quantityDelta >= -2_147_483_648 &&
    request.quantityDelta <= 2_147_483_647 &&
    typeof request.reason === "string" &&
    request.reason.trim().length > 0 &&
    request.reason.length <= 100 &&
    (
      request.notes === undefined ||
      (
        typeof request.notes === "string" &&
        request.notes.length <= 1000
      )
    ) &&
    typeof request.idempotencyKey === "string" &&
    UUID_PATTERN.test(request.idempotencyKey)
  );
}

/**
 * Recover an unresolved adjustment belonging to the current
 * user and workspace. Invalid records must not be silently discarded.
 */
export function getPendingInventoryAdjustment(
  userId: string,
  businessId: string,
): PendingInventoryAdjustment | null {
  const stored = localStorage.getItem(
    getStorageKey(userId, businessId),
  );

  if (stored === null) {
    return null;
  }

  const pending: unknown = JSON.parse(stored);

  if (
    !isPendingAdjustment(pending) ||
    pending.userId !== userId ||
    pending.businessId !== businessId
  ) {
    throw new Error(
      "The saved inventory adjustment could not be recovered safely.",
    );
  }

  return pending;
}

/**
 * Persist the original request before transmission so an interrupted
 * submission can be retried with the same idempotency key.
 */
export function savePendingInventoryAdjustment(
  pending: PendingInventoryAdjustment,
): void {
  if (!isPendingAdjustment(pending)) {
    throw new Error("Invalid pending inventory adjustment.");
  }

  const existing = getPendingInventoryAdjustment(
    pending.userId,
    pending.businessId,
  );

  if (existing !== null) {
    throw new Error(
      "Resolve the existing inventory adjustment before submitting another.",
    );
  }

  localStorage.setItem(
    getStorageKey(pending.userId, pending.businessId),
    JSON.stringify(pending),
  );
}

/**
 * Clear only the matching request after its outcome is confirmed.
 * A delayed response must not remove a different pending adjustment.
 */
export function clearPendingInventoryAdjustment(
  userId: string,
  businessId: string,
  idempotencyKey: string,
): void {
  const pending = getPendingInventoryAdjustment(
    userId,
    businessId,
  );

  if (pending?.request.idempotencyKey === idempotencyKey) {
    localStorage.removeItem(
      getStorageKey(userId, businessId),
    );
  }
}
