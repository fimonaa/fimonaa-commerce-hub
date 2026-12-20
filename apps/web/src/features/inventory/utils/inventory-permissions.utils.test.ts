import { describe, expect, it } from "vitest";
import { canAdjustInventory } from "./inventory-permissions.utils";

describe("canAdjustInventory", () => {
  // Only roles authorized by the backend should receive adjustment controls.
  it.each(["owner", "admin", "inventory_manager"] as const)(
    "allows the %s role to adjust inventory",
    (role) => {
      expect(canAdjustInventory(role)).toBe(true);
    },
  );

  it.each(["operator", "viewer"] as const)(
    "prevents the %s role from adjusting inventory",
    (role) => {
      expect(canAdjustInventory(role)).toBe(false);
    },
  );

  it.each([null, undefined])(
    "denies adjustment access when the role is %s",
    (role) => {
      expect(canAdjustInventory(role)).toBe(false);
    },
  );
});
