import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  submitInventoryAdjustment,
  type InventoryAdjustmentSubmissionResult,
} from "../services/inventory-adjustment.service";
import type { InventoryAdjustmentResponse } from "../types/inventory.types";
import {
  clearPendingInventoryAdjustment,
  savePendingInventoryAdjustment,
  type PendingInventoryAdjustment,
} from "../utils/pending-inventory-adjustment.utils";
import { useInventoryAdjustment } from "./useInventoryAdjustment";

vi.mock("../services/inventory-adjustment.service", () => ({
  submitInventoryAdjustment: vi.fn(),
}));

const submissionMock = vi.mocked(submitInventoryAdjustment);

const context = {
  userId: "00000000-0000-4000-8000-000000000001",
  businessId: "00000000-0000-4000-8000-000000000002",
  accessToken: "synthetic-access-token",
  canAdjust: true,
};

const inventoryId = "00000000-0000-4000-8000-000000000003";

const request = {
  quantityDelta: 5,
  reason: "Stock reconciliation",
  notes: "Physical stock verified",
};

const pending: PendingInventoryAdjustment = {
  userId: context.userId,
  businessId: context.businessId,
  inventoryId,
  request: {
    ...request,
    idempotencyKey: "00000000-0000-4000-8000-000000000004",
  },
  submittedAt: "2026-12-19T10:00:00.000Z",
};

const response: InventoryAdjustmentResponse = {
  inventoryId,
  movementId: "1",
  sku: "TEST-SKU-001",
  movementType: "MANUAL_ADJUSTMENT",
  quantityBefore: 10,
  quantityDelta: 5,
  quantityAfter: 15,
  reason: request.reason,
  notes: request.notes,
  performedByUserId: context.userId,
  idempotencyKey: pending.request.idempotencyKey,
  createdAt: pending.submittedAt,
};

// Keep the mocked response associated with the submitted request.
function mockSuccessfulSubmission(recoveryRequired = false): void {
  submissionMock.mockImplementation(async (adjustment) => ({
    status: "success",
    response: {
      ...response,
      idempotencyKey: adjustment.request.idempotencyKey,
    },
    recoveryRequired,
  }));
}

// Simulate browser storage events with their actual change metadata,
// since jsdom does not provide independent browser tab communication.
function dispatchStorageChange(
  storageArea: Storage = localStorage,
  change: Pick<StorageEventInit, "key" | "oldValue" | "newValue"> = {},
): void {
  window.dispatchEvent(
    new StorageEvent("storage", {
      storageArea,
      ...change,
    }),
  );
}

function createDeferredSubmission() {
  let resolve!: (value: InventoryAdjustmentSubmissionResult) => void;

  const promise = new Promise<InventoryAdjustmentSubmissionResult>(
    (resolvePromise) => {
      resolve = resolvePromise;
    },
  );

  return { promise, resolve };
}

beforeEach(() => {
  submissionMock.mockReset();
  mockSuccessfulSubmission();
});

describe("useInventoryAdjustment", () => {
  it("initializes with an idle state", () => {
    const { result } = renderHook(() => useInventoryAdjustment(context));

    expect(result.current).toMatchObject({
      pending: null,
      submitting: false,
      error: null,
      success: null,
      recoveryRequired: false,
      canSubmit: true,
    });
  });

  it("recovers a previously persisted adjustment", () => {
    savePendingInventoryAdjustment(pending);

    const { result } = renderHook(() => useInventoryAdjustment(context));

    expect(result.current.pending).toEqual(pending);
    expect(result.current.canSubmit).toBe(false);
  });

  it("blocks new adjustments when recovery data is corrupted", () => {
    savePendingInventoryAdjustment(pending);

    const key = localStorage.key(0);

    if (key === null) {
      throw new Error("Expected persisted adjustment.");
    }

    localStorage.setItem(key, "{invalid-json");

    const { result } = renderHook(() => useInventoryAdjustment(context));

    expect(result.current.recoveryRequired).toBe(true);
    expect(result.current.error).toContain("could not be recovered safely");
    expect(result.current.canSubmit).toBe(false);
  });

  it("prevents submission without adjustment permission", async () => {
    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        canAdjust: false,
      }),
    );

    expect(result.current.canSubmit).toBe(false);

    await act(async () => {
      expect(await result.current.submit(inventoryId, request)).toBeNull();
    });

    expect(submissionMock).not.toHaveBeenCalled();
  });

  it("prevents retry without adjustment permission", async () => {
    savePendingInventoryAdjustment(pending);

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        canAdjust: false,
      }),
    );

    await act(async () => {
      expect(await result.current.retry()).toBeNull();
    });

    expect(submissionMock).not.toHaveBeenCalled();
    expect(result.current.pending).toEqual(pending);
  });

  it("submits a new adjustment with a generated request key", async () => {
    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    expect(submissionMock).toHaveBeenCalledExactlyOnceWith(
      {
        userId: context.userId,
        businessId: context.businessId,
        inventoryId,
        request: {
          ...request,
          idempotencyKey: expect.any(String),
        },
        submittedAt: expect.any(String),
      },
      {
        accessToken: context.accessToken,
        businessId: context.businessId,
      },
      false,
    );

    const submitted = submissionMock.mock.calls[0][0];

    expect(submitted.request.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    expect(Number.isFinite(Date.parse(submitted.submittedAt))).toBe(true);

    expect(result.current.success?.idempotencyKey).toBe(
      submitted.request.idempotencyKey,
    );
  });

  it("returns to an idle state after successful submission", async () => {
    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      const confirmed = await result.current.submit(inventoryId, request);

      expect(confirmed?.sku).toBe(response.sku);
    });

    expect(result.current).toMatchObject({
      pending: null,
      submitting: false,
      error: null,
      recoveryRequired: false,
      canSubmit: true,
    });

    expect(result.current.success).not.toBeNull();
  });

  it("blocks duplicate submissions while a request is running", async () => {
    const deferred = createDeferredSubmission();

    submissionMock.mockReturnValueOnce(deferred.promise);

    const { result } = renderHook(() => useInventoryAdjustment(context));

    let firstSubmission!: Promise<InventoryAdjustmentResponse | null>;

    act(() => {
      firstSubmission = result.current.submit(inventoryId, request);
    });

    expect(result.current.submitting).toBe(true);
    expect(result.current.canSubmit).toBe(false);

    await act(async () => {
      expect(await result.current.submit(inventoryId, request)).toBeNull();
    });

    expect(submissionMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferred.resolve({
        status: "success",
        response,
        recoveryRequired: false,
      });

      await firstSubmission;
    });

    expect(result.current.submitting).toBe(false);
    expect(result.current.canSubmit).toBe(true);
  });

  it("allows another submission after a confirmed rejection", async () => {
    submissionMock.mockResolvedValueOnce({
      status: "rejected",
      message: "Invalid adjustment quantity.",
    });

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      expect(await result.current.submit(inventoryId, request)).toBeNull();
    });

    expect(result.current).toMatchObject({
      pending: null,
      submitting: false,
      error: "Invalid adjustment quantity.",
      success: null,
      recoveryRequired: false,
      canSubmit: true,
    });
  });

  it("blocks new submissions after an uncertain outcome", async () => {
    submissionMock.mockResolvedValueOnce({
      status: "unresolved",
      message: "Adjustment could not be confirmed.",
    });

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    const original = submissionMock.mock.calls[0][0];

    expect(result.current.pending).toEqual(original);
    expect(result.current.recoveryRequired).toBe(true);
    expect(result.current.canSubmit).toBe(false);

    await act(async () => {
      expect(await result.current.submit(inventoryId, request)).toBeNull();
    });

    expect(submissionMock).toHaveBeenCalledTimes(1);
  });

  it("retries a recovered adjustment using the original request", async () => {
    savePendingInventoryAdjustment(pending);

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.retry();
    });

    expect(submissionMock).toHaveBeenCalledExactlyOnceWith(
      pending,
      {
        accessToken: context.accessToken,
        businessId: context.businessId,
      },
      true,
    );

    expect(result.current.pending).toBeNull();
    expect(result.current.recoveryRequired).toBe(false);
    expect(result.current.canSubmit).toBe(true);
  });

  it("does not retry when no pending adjustment exists", async () => {
    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      expect(await result.current.retry()).toBeNull();
    });

    expect(submissionMock).not.toHaveBeenCalled();
  });

  it("preserves confirmed success when recovery is still required", async () => {
    mockSuccessfulSubmission(true);

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      const confirmed = await result.current.submit(inventoryId, request);

      expect(confirmed).not.toBeNull();
    });

    expect(result.current.success).not.toBeNull();
    expect(result.current.pending).not.toBeNull();
    expect(result.current.recoveryRequired).toBe(true);
    expect(result.current.canSubmit).toBe(false);
    expect(result.current.error).toContain(
      "local recovery data could not be cleared",
    );
  });

  it("re-reads persisted state when submission throws", async () => {
    submissionMock.mockImplementationOnce(async (adjustment) => {
      savePendingInventoryAdjustment(adjustment);
      throw new Error("Submission interrupted.");
    });

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    expect(result.current.pending).toEqual(submissionMock.mock.calls[0][0]);
    expect(result.current.error).toBe("Submission interrupted.");
    expect(result.current.submitting).toBe(false);
    expect(result.current.canSubmit).toBe(false);
  });

  it("handles unexpected non-Error failures", async () => {
    submissionMock.mockRejectedValueOnce("Unexpected failure");

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    expect(result.current.error).toBe(
      "Unable to submit the inventory adjustment.",
    );
    expect(result.current.canSubmit).toBe(true);
  });

  it("clears successful adjustment feedback", async () => {
    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    act(() => {
      result.current.clearFeedback();
    });

    expect(result.current.success).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("clears feedback after a confirmed rejection", async () => {
    submissionMock.mockResolvedValueOnce({
      status: "rejected",
      message: "Invalid adjustment.",
    });

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    act(() => {
      result.current.clearFeedback();
    });

    expect(result.current.error).toBeNull();
  });

  it("preserves unresolved adjustment feedback", async () => {
    submissionMock.mockResolvedValueOnce({
      status: "unresolved",
      message: "Adjustment could not be confirmed.",
    });

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    act(() => {
      result.current.clearFeedback();
    });

    expect(result.current.error).toBe("Adjustment could not be confirmed.");
    expect(result.current.pending).not.toBeNull();
    expect(result.current.canSubmit).toBe(false);
  });

  it("recovers an adjustment created in another browser tab without refreshing inventory", () => {
    const onExternalAdjustmentResolved = vi.fn();

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        onExternalAdjustmentResolved,
      }),
    );

    act(() => {
      savePendingInventoryAdjustment(pending);

      const key = localStorage.key(0);

      if (key === null) {
        throw new Error("Expected persisted adjustment.");
      }

      dispatchStorageChange(localStorage, {
        key,
        oldValue: null,
        newValue: localStorage.getItem(key),
      });
    });

    expect(result.current.pending).toEqual(pending);
    expect(result.current.canSubmit).toBe(false);
    expect(onExternalAdjustmentResolved).not.toHaveBeenCalled();
  });

  it("requests an inventory refresh when another tab resolves recovery", () => {
    savePendingInventoryAdjustment(pending);

    const key = localStorage.key(0);

    if (key === null) {
      throw new Error("Expected persisted adjustment.");
    }

    const oldValue = localStorage.getItem(key);
    const onExternalAdjustmentResolved = vi.fn();

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        onExternalAdjustmentResolved,
      }),
    );

    act(() => {
      clearPendingInventoryAdjustment(
        context.userId,
        context.businessId,
        pending.request.idempotencyKey,
      );

      dispatchStorageChange(localStorage, {
        key,
        oldValue,
        newValue: null,
      });
    });

    expect(result.current.pending).toBeNull();
    expect(result.current.recoveryRequired).toBe(false);
    expect(result.current.canSubmit).toBe(true);
    expect(result.current.success).toBeNull();
    expect(onExternalAdjustmentResolved).toHaveBeenCalledTimes(1);
    expect(submissionMock).not.toHaveBeenCalled();
  });

  it("ignores storage events from sessionStorage", () => {
    const onExternalAdjustmentResolved = vi.fn();

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        onExternalAdjustmentResolved,
      }),
    );

    act(() => {
      savePendingInventoryAdjustment(pending);
      dispatchStorageChange(sessionStorage);
    });

    expect(result.current.pending).toBeNull();
    expect(onExternalAdjustmentResolved).not.toHaveBeenCalled();
  });

  it("preserves error feedback when an unrelated storage key changes", async () => {
    submissionMock.mockResolvedValueOnce({
      status: "rejected",
      message: "Invalid adjustment quantity.",
    });

    const { result } = renderHook(() => useInventoryAdjustment(context));

    await act(async () => {
      await result.current.submit(inventoryId, request);
    });

    act(() => {
      localStorage.setItem("unrelated-preference", "value");

      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "unrelated-preference",
          storageArea: localStorage,
        }),
      );
    });

    expect(result.current.error).toBe("Invalid adjustment quantity.");
    expect(result.current.canSubmit).toBe(true);
  });

  it.each(["userId", "businessId"] as const)(
    "ignores adjustment storage changes belonging to another %s",
    async (field) => {
      const onExternalAdjustmentResolved = vi.fn();

      submissionMock.mockResolvedValueOnce({
        status: "rejected",
        message: "Invalid adjustment quantity.",
      });

      const { result } = renderHook(() =>
        useInventoryAdjustment({
          ...context,
          onExternalAdjustmentResolved,
        }),
      );

      await act(async () => {
        await result.current.submit(inventoryId, request);
      });

      act(() => {
        savePendingInventoryAdjustment({
          ...pending,
          [field]: "00000000-0000-4000-8000-000000000005",
        });

        const key = localStorage.key(0);

        if (key === null) {
          throw new Error("Expected persisted adjustment.");
        }

        const oldValue = localStorage.getItem(key);

        localStorage.removeItem(key);

        dispatchStorageChange(localStorage, {
          key,
          oldValue,
          newValue: null,
        });
      });

      expect(result.current.pending).toBeNull();
      expect(result.current.error).toBe("Invalid adjustment quantity.");
      expect(result.current.canSubmit).toBe(true);
      expect(onExternalAdjustmentResolved).not.toHaveBeenCalled();
    },
  );

  it("synchronizes pending updates without requesting an inventory refresh", () => {
    savePendingInventoryAdjustment(pending);

    const key = localStorage.key(0);

    if (key === null) {
      throw new Error("Expected persisted adjustment.");
    }

    const onExternalAdjustmentResolved = vi.fn();

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        onExternalAdjustmentResolved,
      }),
    );

    const updatedPending = {
      ...pending,
      submittedAt: "2026-12-19T10:05:00.000Z",
    };

    act(() => {
      const oldValue = localStorage.getItem(key);
      const newValue = JSON.stringify(updatedPending);

      localStorage.setItem(key, newValue);

      dispatchStorageChange(localStorage, {
        key,
        oldValue,
        newValue,
      });
    });

    expect(result.current.pending).toEqual(updatedPending);
    expect(result.current.canSubmit).toBe(false);
    expect(onExternalAdjustmentResolved).not.toHaveBeenCalled();
  });

  it("blocks adjustments without refreshing when external recovery data is corrupted", () => {
    savePendingInventoryAdjustment(pending);

    const key = localStorage.key(0);

    if (key === null) {
      throw new Error("Expected persisted adjustment.");
    }

    const onExternalAdjustmentResolved = vi.fn();

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        onExternalAdjustmentResolved,
      }),
    );

    act(() => {
      const oldValue = localStorage.getItem(key);
      const newValue = "{invalid-json";

      localStorage.setItem(key, newValue);

      dispatchStorageChange(localStorage, {
        key,
        oldValue,
        newValue,
      });
    });

    expect(result.current.pending).toBeNull();
    expect(result.current.recoveryRequired).toBe(true);
    expect(result.current.canSubmit).toBe(false);
    expect(result.current.error).toContain("could not be recovered safely");
    expect(onExternalAdjustmentResolved).not.toHaveBeenCalled();
    expect(submissionMock).not.toHaveBeenCalled();
  });

  it("requests an inventory refresh after a storage-wide clear event", () => {
    savePendingInventoryAdjustment(pending);

    const onExternalAdjustmentResolved = vi.fn();

    const { result } = renderHook(() =>
      useInventoryAdjustment({
        ...context,
        onExternalAdjustmentResolved,
      }),
    );

    act(() => {
      localStorage.clear();
      dispatchStorageChange();
    });

    expect(result.current.pending).toBeNull();
    expect(result.current.recoveryRequired).toBe(false);
    expect(result.current.canSubmit).toBe(true);
    expect(result.current.success).toBeNull();
    expect(onExternalAdjustmentResolved).toHaveBeenCalledTimes(1);
    expect(submissionMock).not.toHaveBeenCalled();
  });

  it.each(["success", "unresolved"] as const)(
    "reconciles external recovery resolution during an active retry with a %s outcome",
    async (status) => {
      savePendingInventoryAdjustment(pending);

      const key = localStorage.key(0);

      if (key === null) {
        throw new Error("Expected persisted adjustment.");
      }

      const deferred = createDeferredSubmission();
      const onExternalAdjustmentResolved = vi.fn();

      submissionMock.mockReturnValueOnce(deferred.promise);

      const { result } = renderHook(() =>
        useInventoryAdjustment({
          ...context,
          onExternalAdjustmentResolved,
        }),
      );

      let retrySubmission!: Promise<InventoryAdjustmentResponse | null>;

      act(() => {
        retrySubmission = result.current.retry();
      });

      expect(result.current.submitting).toBe(true);

      act(() => {
        const oldValue = localStorage.getItem(key);

        clearPendingInventoryAdjustment(
          context.userId,
          context.businessId,
          pending.request.idempotencyKey,
        );

        dispatchStorageChange(localStorage, {
          key,
          oldValue,
          newValue: null,
        });
      });

      // External resolution must not interrupt the active retry.
      expect(result.current.submitting).toBe(true);
      expect(result.current.pending).toEqual(pending);
      expect(result.current.canSubmit).toBe(false);
      expect(onExternalAdjustmentResolved).not.toHaveBeenCalled();

      await act(async () => {
        deferred.resolve(
          status === "success"
            ? {
                status: "success",
                response,
                recoveryRequired: false,
              }
            : {
                status: "unresolved",
                message: "Adjustment could not be confirmed.",
              },
        );

        expect(await retrySubmission).toEqual(
          status === "success" ? response : null,
        );
      });

      expect(result.current.submitting).toBe(false);
      expect(result.current.pending).toBeNull();
      expect(result.current.recoveryRequired).toBe(false);
      expect(result.current.canSubmit).toBe(true);
      expect(result.current.success).toEqual(
        status === "success" ? response : null,
      );

      // A confirmed local submission is refreshed by the consuming page.
      expect(onExternalAdjustmentResolved).toHaveBeenCalledTimes(
        status === "success" ? 0 : 1,
      );

      expect(submissionMock).toHaveBeenCalledTimes(1);
    },
  );

  it("removes its storage listener on unmount", () => {
    const addListener = vi.spyOn(window, "addEventListener");
    const removeListener = vi.spyOn(window, "removeEventListener");

    const { unmount } = renderHook(() => useInventoryAdjustment(context));

    const registration = addListener.mock.calls.find(
      ([eventName]) => eventName === "storage",
    );

    expect(registration).toBeDefined();

    unmount();

    expect(removeListener).toHaveBeenCalledWith("storage", registration?.[1]);
  });
});
