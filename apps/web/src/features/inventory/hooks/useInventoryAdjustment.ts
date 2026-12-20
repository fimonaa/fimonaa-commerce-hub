import { useEffect, useRef, useState } from "react";

import { submitInventoryAdjustment } from "../services/inventory-adjustment.service";
import type {
  InventoryAdjustmentRequest,
  InventoryAdjustmentResponse,
} from "../types/inventory.types";
import {
  getPendingInventoryAdjustment,
  isPendingInventoryAdjustmentStorageKey,
  type PendingInventoryAdjustment,
} from "../utils/pending-inventory-adjustment.utils";

interface InventoryAdjustmentContext {
  userId: string;
  businessId: string;
  accessToken: string;
  canAdjust: boolean;
  onExternalAdjustmentResolved?: () => void;
}

interface InventoryAdjustmentState {
  pending: PendingInventoryAdjustment | null;
  submitting: boolean;
  error: string | null;
  success: InventoryAdjustmentResponse | null;
  recoveryRequired: boolean;
}

function readInitialState(
  userId: string,
  businessId: string,
): InventoryAdjustmentState {
  const initialState: InventoryAdjustmentState = {
    pending: null,
    submitting: false,
    error: null,
    success: null,
    recoveryRequired: false,
  };

  try {
    return {
      ...initialState,
      pending: getPendingInventoryAdjustment(userId, businessId),
    };
  } catch {
    return {
      ...initialState,
      error: "Saved adjustment data could not be recovered safely.",
      recoveryRequired: true,
    };
  }
}

/**
 * Manage adjustments for a single authenticated workspace session.
 * The consuming component must remount when user or business changes.
 */
export function useInventoryAdjustment(context: InventoryAdjustmentContext) {
  const {
    userId,
    businessId,
    accessToken,
    canAdjust,
    onExternalAdjustmentResolved,
  } = context;

  const [state, setState] = useState<InventoryAdjustmentState>(() =>
    readInitialState(userId, businessId),
  );

  // A synchronous lock prevents repeated submissions before React
  // has rendered the disabled button state.
  const submittingRef = useRef(false);

  // Defer external storage changes until the active submission finishes
  // so recovery state and inventory refresh notifications are not lost.
  const deferredStorageChangeRef = useRef({
    requiresSync: false,
    requiresRefresh: false,
  });

  // Synchronize persisted recovery state when another browser tab
  // creates or resolves an adjustment for this workspace.
  useEffect(() => {
    function handleStorageChange(event: StorageEvent) {
      if (
        event.storageArea !== localStorage ||
        !isPendingInventoryAdjustmentStorageKey(event.key, userId, businessId)
      ) {
        return;
      }

      const requiresRefresh =
        event.newValue === null &&
        (event.oldValue !== null || event.key === null);

      // Preserve relevant external events without interrupting
      // an adjustment that is currently being submitted.
      if (submittingRef.current) {
        deferredStorageChangeRef.current.requiresSync = true;
        deferredStorageChangeRef.current.requiresRefresh ||= requiresRefresh;

        return;
      }

      const recovered = readInitialState(userId, businessId);

      // Removal alone does not confirm adjustment success.
      if (
        requiresRefresh &&
        !recovered.pending &&
        !recovered.recoveryRequired
      ) {
        onExternalAdjustmentResolved?.();
      }

      setState((current) => ({
        ...current,
        pending: recovered.pending,
        recoveryRequired: recovered.recoveryRequired,
        error: recovered.error,
      }));
    }

    window.addEventListener("storage", handleStorageChange);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
    };
  }, [userId, businessId, onExternalAdjustmentResolved]);

  async function execute(
    pending: PendingInventoryAdjustment,
    isRetry: boolean,
  ): Promise<InventoryAdjustmentResponse | null> {
    if (submittingRef.current || !canAdjust) {
      return null;
    }

    submittingRef.current = true;

    setState((current) => ({
      ...current,
      submitting: true,
      error: null,
      success: null,
    }));

    let adjustmentConfirmed = false;

    try {
      const result = await submitInventoryAdjustment(
        pending,
        { accessToken, businessId },
        isRetry,
      );

      if (result.status === "success") {
        adjustmentConfirmed = true;
        setState({
          pending: result.recoveryRequired ? pending : null,
          submitting: false,
          error: result.recoveryRequired
            ? "Adjustment applied, but local recovery data could not be cleared."
            : null,
          success: result.response,
          recoveryRequired: result.recoveryRequired,
        });

        return result.response;
      }

      setState({
        pending: result.status === "unresolved" ? pending : null,
        submitting: false,
        error: result.message,
        success: null,
        recoveryRequired: result.status === "unresolved",
      });

      return null;
    } catch (error) {
      // Re-read storage instead of assuming persistence succeeded.
      const recovered = readInitialState(userId, businessId);

      setState({
        ...recovered,
        error:
          recovered.error ??
          (error instanceof Error
            ? error.message
            : "Unable to submit the inventory adjustment."),
      });

      return null;
    } finally {
      submittingRef.current = false;

      const deferred = deferredStorageChangeRef.current;

      deferredStorageChangeRef.current = {
        requiresSync: false,
        requiresRefresh: false,
      };

      if (deferred.requiresSync) {
        const recovered = readInitialState(userId, businessId);

        // Reconcile deferred changes against the latest persisted state
        // without discarding confirmed submission feedback.
        setState((current) => ({
          ...current,
          pending: recovered.pending,
          recoveryRequired: recovered.recoveryRequired,
          error: recovered.error ?? current.error,
        }));

        // Successful local submissions already trigger an inventory refresh.
        if (
          deferred.requiresRefresh &&
          !adjustmentConfirmed &&
          !recovered.pending &&
          !recovered.recoveryRequired
        ) {
          onExternalAdjustmentResolved?.();
        }
      }
    }
  }

  async function submit(
    inventoryId: string,
    request: Omit<InventoryAdjustmentRequest, "idempotencyKey">,
  ): Promise<InventoryAdjustmentResponse | null> {
    if (
      !canAdjust ||
      submittingRef.current ||
      state.pending ||
      state.recoveryRequired
    ) {
      return null;
    }

    const pending: PendingInventoryAdjustment = {
      userId,
      businessId,
      inventoryId,
      request: {
        ...request,
        idempotencyKey: crypto.randomUUID(),
      },
      submittedAt: new Date().toISOString(),
    };

    return execute(pending, false);
  }

  async function retry(): Promise<InventoryAdjustmentResponse | null> {
    if (!state.pending || !canAdjust || submittingRef.current) {
      return null;
    }

    return execute(state.pending, true);
  }

  function clearFeedback(): void {
    setState((current) => ({
      ...current,
      success: null,
      error: current.pending || current.recoveryRequired ? current.error : null,
    }));
  }

  return {
    ...state,
    canSubmit:
      canAdjust &&
      !state.submitting &&
      !state.pending &&
      !state.recoveryRequired,
    submit,
    retry,
    clearFeedback,
  };
}
