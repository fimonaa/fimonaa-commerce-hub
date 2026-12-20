import { describe, expect, it } from "vitest";
import {
  clearPendingInventoryAdjustment,
  getPendingInventoryAdjustment,
  savePendingInventoryAdjustment,
  type PendingInventoryAdjustment,
} from "./pending-inventory-adjustment.utils";

const pending: PendingInventoryAdjustment = {
  userId: "00000000-0000-4000-8000-000000000001",
  businessId: "00000000-0000-4000-8000-000000000002",
  inventoryId: "00000000-0000-4000-8000-000000000003",
  submittedAt: "2026-12-19T10:00:00.000Z",
  request: {
    quantityDelta: 5,
    reason: "Stock reconciliation",
    notes: "Physical stock verified",
    idempotencyKey: "00000000-0000-4000-8000-000000000004",
  },
};

const otherUserId = "00000000-0000-4000-8000-000000000005";
const otherBusinessId = "00000000-0000-4000-8000-000000000006";
const otherRequestKey = "00000000-0000-4000-8000-000000000007";

function readPending() {
  return getPendingInventoryAdjustment(
    pending.userId,
    pending.businessId,
  );
}

// Discover the persisted key without duplicating the storage key format.
function getPersistedKey(): string {
  savePendingInventoryAdjustment(pending);

  const key = localStorage.key(0);

  if (key === null) {
    throw new Error("Expected persisted adjustment.");
  }

  return key;
}

describe("pending inventory adjustment persistence", () => {
  it("returns null when no adjustment is pending", () => {
    expect(readPending()).toBeNull();
  });

  it("persists and recovers the complete original request", () => {
    savePendingInventoryAdjustment(pending);

    expect(readPending()).toEqual(pending);
  });

  it("supports adjustments without optional notes", () => {
    const adjustment = {
      ...pending,
      request: { ...pending.request, notes: undefined },
    };

    savePendingInventoryAdjustment(adjustment);

    expect(readPending()).toEqual(adjustment);
  });

  it("supports negative quantity adjustments", () => {
    const adjustment = {
      ...pending,
      request: { ...pending.request, quantityDelta: -5 },
    };

    savePendingInventoryAdjustment(adjustment);

    expect(readPending()).toEqual(adjustment);
  });

  it("isolates pending adjustments between users", () => {
    savePendingInventoryAdjustment(pending);

    expect(
      getPendingInventoryAdjustment(otherUserId, pending.businessId),
    ).toBeNull();
  });

  it("isolates pending adjustments between businesses", () => {
    savePendingInventoryAdjustment(pending);

    expect(
      getPendingInventoryAdjustment(pending.userId, otherBusinessId),
    ).toBeNull();
  });

  it("supports independent adjustments in different workspaces", () => {
    const otherAdjustment = {
      ...pending,
      businessId: otherBusinessId,
    };

    savePendingInventoryAdjustment(pending);
    savePendingInventoryAdjustment(otherAdjustment);

    expect(readPending()).toEqual(pending);
    expect(
      getPendingInventoryAdjustment(pending.userId, otherBusinessId),
    ).toEqual(otherAdjustment);
  });

  // An unresolved request must not be overwritten by a new adjustment.
  it("prevents overwriting an existing pending adjustment", () => {
    savePendingInventoryAdjustment(pending);

    expect(() =>
      savePendingInventoryAdjustment({
        ...pending,
        request: {
          ...pending.request,
          idempotencyKey: otherRequestKey,
        },
      }),
    ).toThrow();

    expect(readPending()).toEqual(pending);
  });

  it("clears an adjustment with the matching idempotency key", () => {
    savePendingInventoryAdjustment(pending);

    clearPendingInventoryAdjustment(
      pending.userId,
      pending.businessId,
      pending.request.idempotencyKey,
    );

    expect(readPending()).toBeNull();
  });

  it("preserves an adjustment when the request key does not match", () => {
    savePendingInventoryAdjustment(pending);

    clearPendingInventoryAdjustment(
      pending.userId,
      pending.businessId,
      otherRequestKey,
    );

    expect(readPending()).toEqual(pending);
  });

  it("does not clear another workspace's adjustment", () => {
    savePendingInventoryAdjustment(pending);

    clearPendingInventoryAdjustment(
      pending.userId,
      otherBusinessId,
      pending.request.idempotencyKey,
    );

    expect(readPending()).toEqual(pending);
  });

  it("safely handles clearing a nonexistent adjustment", () => {
    expect(() =>
      clearPendingInventoryAdjustment(
        pending.userId,
        pending.businessId,
        pending.request.idempotencyKey,
      ),
    ).not.toThrow();
  });

  it("allows a new adjustment after the previous one is resolved", () => {
    savePendingInventoryAdjustment(pending);

    clearPendingInventoryAdjustment(
      pending.userId,
      pending.businessId,
      pending.request.idempotencyKey,
    );

    const nextAdjustment = {
      ...pending,
      request: {
        ...pending.request,
        idempotencyKey: otherRequestKey,
      },
    };

    savePendingInventoryAdjustment(nextAdjustment);

    expect(readPending()).toEqual(nextAdjustment);
  });

  it.each([0, 1.5, NaN, Infinity, 2_147_483_648, -2_147_483_649])(
    "rejects invalid quantity delta %s",
    (quantityDelta) => {
      expect(() =>
        savePendingInventoryAdjustment({
          ...pending,
          request: { ...pending.request, quantityDelta },
        }),
      ).toThrow();

      expect(readPending()).toBeNull();
    },
  );

  it.each(["", "   ", "a".repeat(101)])(
    "rejects an invalid adjustment reason",
    (reason) => {
      expect(() =>
        savePendingInventoryAdjustment({
          ...pending,
          request: { ...pending.request, reason },
        }),
      ).toThrow();
    },
  );

  it("rejects oversized notes", () => {
    expect(() =>
      savePendingInventoryAdjustment({
        ...pending,
        request: {
          ...pending.request,
          notes: "a".repeat(1001),
        },
      }),
    ).toThrow();
  });

  it.each(["userId", "businessId", "inventoryId"] as const)(
    "rejects an invalid %s",
    (field) => {
      expect(() =>
        savePendingInventoryAdjustment({
          ...pending,
          [field]: "invalid-uuid",
        }),
      ).toThrow();
    },
  );

  it("rejects an invalid idempotency key", () => {
    expect(() =>
      savePendingInventoryAdjustment({
        ...pending,
        request: {
          ...pending.request,
          idempotencyKey: "invalid-uuid",
        },
      }),
    ).toThrow();
  });

  it("rejects an invalid submission timestamp", () => {
    expect(() =>
      savePendingInventoryAdjustment({
        ...pending,
        submittedAt: "invalid-date",
      }),
    ).toThrow();
  });

  it.each(["{invalid-json", "null", "{}", "[]"])(
    "fails safely when persisted data is corrupted: %s",
    (value) => {
      const key = getPersistedKey();
      localStorage.setItem(key, value);

      expect(() => readPending()).toThrow();

      // Corrupted recovery data must not be silently discarded.
      expect(localStorage.getItem(key)).toBe(value);
    },
  );

  it("rejects persisted data belonging to another user", () => {
    const key = getPersistedKey();

    localStorage.setItem(
      key,
      JSON.stringify({ ...pending, userId: otherUserId }),
    );

    expect(() => readPending()).toThrow();
  });

  it("rejects persisted data belonging to another business", () => {
    const key = getPersistedKey();

    localStorage.setItem(
      key,
      JSON.stringify({ ...pending, businessId: otherBusinessId }),
    );

    expect(() => readPending()).toThrow();
  });

  it("prevents replacing corrupted recovery data", () => {
    const key = getPersistedKey();
    localStorage.setItem(key, "{invalid-json");

    expect(() => savePendingInventoryAdjustment(pending)).toThrow();
    expect(localStorage.getItem(key)).toBe("{invalid-json");
  });
});
