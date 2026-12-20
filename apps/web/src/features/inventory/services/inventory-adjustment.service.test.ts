import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../services/api/client";
import type { InventoryAdjustmentResponse } from "../types/inventory.types";
import {
  getPendingInventoryAdjustment,
  savePendingInventoryAdjustment,
  type PendingInventoryAdjustment,
} from "../utils/pending-inventory-adjustment.utils";
import { createInventoryAdjustment } from "./inventory.service";
import { submitInventoryAdjustment } from "./inventory-adjustment.service";

vi.mock("./inventory.service", () => ({
  createInventoryAdjustment: vi.fn(),
}));

const createAdjustmentMock = vi.mocked(createInventoryAdjustment);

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

const otherId = "00000000-0000-4000-8000-000000000005";

// Synthetic tokens are used only to exercise client-side identity association.
function createTestToken(userId: string): string {
  return `header.${btoa(JSON.stringify({ sub: userId }))}.signature`;
}

const options = {
  accessToken: createTestToken(pending.userId),
  businessId: pending.businessId,
};

const response: InventoryAdjustmentResponse = {
  inventoryId: pending.inventoryId,
  movementId: "1",
  sku: "TEST-SKU-001",
  movementType: "MANUAL_ADJUSTMENT",
  quantityBefore: 10,
  quantityDelta: pending.request.quantityDelta,
  quantityAfter: 15,
  reason: pending.request.reason,
  notes: pending.request.notes ?? "",
  performedByUserId: pending.userId,
  idempotencyKey: pending.request.idempotencyKey,
  createdAt: pending.submittedAt,
};

function readPending() {
  return getPendingInventoryAdjustment(
    pending.userId,
    pending.businessId,
  );
}

// Simulate the exclusive, nonblocking Web Locks contract.
// The real browser locking implementation is verified separately.
function createLockMock() {
  const activeLocks = new Set<string>();

  return vi.fn(
    async (
      name: string,
      options: LockOptions,
      callback: LockGrantedCallback<unknown>,
    ) => {
      if (activeLocks.has(name)) {
        return callback(null);
      }

      activeLocks.add(name);

      try {
        return await callback({
          name,
          mode: options.mode ?? "exclusive",
        });
      } finally {
        activeLocks.delete(name);
      }
    },
  );
}

let lockRequestMock: ReturnType<typeof createLockMock>;
const originalLocksDescriptor =
  Object.getOwnPropertyDescriptor(navigator, "locks");

beforeEach(() => {
  createAdjustmentMock.mockReset();
  createAdjustmentMock.mockResolvedValue(response);

  lockRequestMock = createLockMock();

  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: lockRequestMock },
  });
});

afterEach(() => {
  if (originalLocksDescriptor) {
    Object.defineProperty(
      navigator,
      "locks",
      originalLocksDescriptor,
    );
  } else {
    Reflect.deleteProperty(navigator, "locks");
  }
});

describe("submitInventoryAdjustment", () => {
  it("submits a new adjustment and clears its recovery data", async () => {
    const result = await submitInventoryAdjustment(
      pending,
      options,
      false,
    );

    expect(result).toEqual({
      status: "success",
      response,
      recoveryRequired: false,
    });

    expect(createAdjustmentMock).toHaveBeenCalledExactlyOnceWith(
      pending.inventoryId,
      pending.request,
      options,
    );

    expect(readPending()).toBeNull();
  });

  it("persists the original request before calling the API", async () => {
    createAdjustmentMock.mockImplementationOnce(async () => {
      expect(readPending()).toEqual(pending);
      return response;
    });

    await submitInventoryAdjustment(pending, options, false);

    expect(createAdjustmentMock).toHaveBeenCalledTimes(1);
  });

  it("requests an exclusive nonblocking workspace lock", async () => {
    await submitInventoryAdjustment(pending, options, false);

    expect(lockRequestMock).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      { mode: "exclusive", ifAvailable: true },
      expect.any(Function),
    );

    const lockName = lockRequestMock.mock.calls[0][0];

    expect(lockName).toContain(pending.userId);
    expect(lockName).toContain(pending.businessId);
  });

  it("rejects submission when Web Locks are unavailable", async () => {
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: undefined,
    });

    await expect(
      submitInventoryAdjustment(pending, options, false),
    ).rejects.toThrow("does not support safe inventory adjustment");

    expect(createAdjustmentMock).not.toHaveBeenCalled();
    expect(readPending()).toBeNull();
  });

  it("rejects a request belonging to another user", async () => {
    await expect(
      submitInventoryAdjustment(
        pending,
        { ...options, accessToken: createTestToken(otherId) },
        false,
      ),
    ).rejects.toThrow("current workspace session");

    expect(createAdjustmentMock).not.toHaveBeenCalled();
    expect(readPending()).toBeNull();
  });

  it("rejects a request belonging to another business", async () => {
    await expect(
      submitInventoryAdjustment(
        pending,
        { ...options, businessId: otherId },
        false,
      ),
    ).rejects.toThrow("current workspace session");

    expect(createAdjustmentMock).not.toHaveBeenCalled();
    expect(readPending()).toBeNull();
  });

  it.each([undefined, "", "invalid-token"])(
    "rejects a missing or invalid token: %s",
    async (accessToken) => {
      await expect(
        submitInventoryAdjustment(
          pending,
          { ...options, accessToken },
          false,
        ),
      ).rejects.toThrow("current workspace session");

      expect(createAdjustmentMock).not.toHaveBeenCalled();
      expect(readPending()).toBeNull();
    },
  );

  it("prevents a new request from replacing an unresolved adjustment", async () => {
    savePendingInventoryAdjustment(pending);

    await expect(
      submitInventoryAdjustment(
        {
          ...pending,
          request: {
            ...pending.request,
            idempotencyKey: otherId,
          },
        },
        options,
        false,
      ),
    ).rejects.toThrow();

    expect(createAdjustmentMock).not.toHaveBeenCalled();
    expect(readPending()).toEqual(pending);
  });

  it("retries the original request without changing its idempotency key", async () => {
    savePendingInventoryAdjustment(pending);

    const result = await submitInventoryAdjustment(
      pending,
      options,
      true,
    );

    expect(result.status).toBe("success");

    expect(createAdjustmentMock).toHaveBeenCalledExactlyOnceWith(
      pending.inventoryId,
      pending.request,
      options,
    );

    expect(readPending()).toBeNull();
  });

  it("rejects a retry when no original request exists", async () => {
    await expect(
      submitInventoryAdjustment(pending, options, true),
    ).rejects.toThrow("could not be recovered safely");

    expect(createAdjustmentMock).not.toHaveBeenCalled();
  });

  const alteredRequests: PendingInventoryAdjustment[] = [
    { ...pending, inventoryId: otherId },
    {
      ...pending,
      request: { ...pending.request, idempotencyKey: otherId },
    },
    {
      ...pending,
      request: { ...pending.request, quantityDelta: 10 },
    },
    {
      ...pending,
      request: { ...pending.request, reason: "Different reason" },
    },
    {
      ...pending,
      request: { ...pending.request, notes: "Different notes" },
    },
  ];

  it.each(alteredRequests)(
    "rejects a modified recovery request %#",
    async (alteredRequest) => {
      savePendingInventoryAdjustment(pending);

      await expect(
        submitInventoryAdjustment(alteredRequest, options, true),
      ).rejects.toThrow("could not be recovered safely");

      expect(createAdjustmentMock).not.toHaveBeenCalled();
      expect(readPending()).toEqual(pending);
    },
  );

  it("clears recovery data after a confirmed initial rejection", async () => {
    createAdjustmentMock.mockRejectedValueOnce(
      new ApiError(400, "Bad Request"),
    );

    const result = await submitInventoryAdjustment(
      pending,
      options,
      false,
    );

    expect(result.status).toBe("rejected");
    expect(readPending()).toBeNull();
  });

  // A later rejection cannot prove that an earlier attempt did not commit.
  it("preserves recovery data when a retry receives HTTP 400", async () => {
    savePendingInventoryAdjustment(pending);

    createAdjustmentMock.mockRejectedValueOnce(
      new ApiError(400, "Bad Request"),
    );

    const result = await submitInventoryAdjustment(
      pending,
      options,
      true,
    );

    expect(result.status).toBe("unresolved");
    expect(readPending()).toEqual(pending);
  });

  it.each([401, 403, 404, 409, 429, 500, 503])(
    "preserves the original request after HTTP %i",
    async (status) => {
      createAdjustmentMock.mockRejectedValueOnce(
        new ApiError(status, "Request failed"),
      );

      const result = await submitInventoryAdjustment(
        pending,
        options,
        false,
      );

      expect(result.status).toBe("unresolved");
      expect(readPending()).toEqual(pending);
    },
  );

  it("recovers a network failure using the same original request", async () => {
    createAdjustmentMock.mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );

    const initialResult = await submitInventoryAdjustment(
      pending,
      options,
      false,
    );

    expect(initialResult.status).toBe("unresolved");
    expect(readPending()).toEqual(pending);

    const retryResult = await submitInventoryAdjustment(
      pending,
      options,
      true,
    );

    expect(retryResult.status).toBe("success");
    expect(createAdjustmentMock).toHaveBeenCalledTimes(2);
    expect(createAdjustmentMock.mock.calls[0]).toEqual(
      createAdjustmentMock.mock.calls[1],
    );
    expect(readPending()).toBeNull();
  });

  it("does not contact the API if persistence fails", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Storage full", "QuotaExceededError");
    });

    await expect(
      submitInventoryAdjustment(pending, options, false),
    ).rejects.toThrow("Storage full");

    expect(createAdjustmentMock).not.toHaveBeenCalled();
    expect(readPending()).toBeNull();
  });

  it("preserves confirmed success when storage cleanup fails", async () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => {
      throw new Error("Storage unavailable");
    });

    const result = await submitInventoryAdjustment(
      pending,
      options,
      false,
    );

    expect(result).toEqual({
      status: "success",
      response,
      recoveryRequired: true,
    });

    expect(readPending()).toEqual(pending);
  });

  it("preserves recovery when cleanup after rejection fails", async () => {
    createAdjustmentMock.mockRejectedValueOnce(
      new ApiError(400, "Bad Request"),
    );

    vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => {
      throw new Error("Storage unavailable");
    });

    const result = await submitInventoryAdjustment(
      pending,
      options,
      false,
    );

    expect(result.status).toBe("unresolved");
    expect(readPending()).toEqual(pending);
  });

  it("blocks concurrent submissions within the same workspace", async () => {
    let resolveResponse!: (value: InventoryAdjustmentResponse) => void;

    createAdjustmentMock.mockImplementationOnce(
      () => new Promise<InventoryAdjustmentResponse>((resolve) => {
        resolveResponse = resolve;
      }),
    );

    const firstSubmission = submitInventoryAdjustment(
      pending,
      options,
      false,
    );

    try {
      await expect(
        submitInventoryAdjustment(pending, options, false),
      ).rejects.toThrow("being processed in another tab");

      expect(createAdjustmentMock).toHaveBeenCalledTimes(1);
      expect(readPending()).toEqual(pending);
    } finally {
      resolveResponse(response);
      await firstSubmission;
    }

    expect(readPending()).toBeNull();
  });

  it("allows another adjustment after the workspace lock is released", async () => {
    await submitInventoryAdjustment(pending, options, false);

    const nextAdjustment = {
      ...pending,
      request: {
        ...pending.request,
        idempotencyKey: otherId,
      },
    };

    createAdjustmentMock.mockResolvedValueOnce({
      ...response,
      movementId: "2",
      idempotencyKey: otherId,
    });

    const result = await submitInventoryAdjustment(
      nextAdjustment,
      options,
      false,
    );

    expect(result.status).toBe("success");
    expect(createAdjustmentMock).toHaveBeenCalledTimes(2);
    expect(readPending()).toBeNull();
  });

  it("rejects a stale retry after the original request is resolved", async () => {
    savePendingInventoryAdjustment(pending);

    await submitInventoryAdjustment(pending, options, true);

    await expect(
      submitInventoryAdjustment(pending, options, true),
    ).rejects.toThrow("could not be recovered safely");

    expect(createAdjustmentMock).toHaveBeenCalledTimes(1);
  });
});
