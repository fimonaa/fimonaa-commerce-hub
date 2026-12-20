import type { BusinessRole } from "../../auth/types/auth.types";

const INVENTORY_ADJUSTMENT_ROLES: ReadonlySet<BusinessRole> = new Set([
  "owner",
  "admin",
  "inventory_manager",
]);

/**
 * Controls visibility of stock adjustment actions within the workspace.
 * The backend remains authoritative for permission enforcement.
 */
export function canAdjustInventory(
  role: BusinessRole | null | undefined,
): boolean {
  return role != null && INVENTORY_ADJUSTMENT_ROLES.has(role);
}
