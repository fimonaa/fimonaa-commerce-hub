import type { ApiRequestOptions } from "../../../services/api/client";
import { getAccessTokenUserId } from "../../auth/utils/access-token.utils";
import type { InventoryAdjustmentResponse } from "../types/inventory.types";
import {
  getInventoryAdjustmentError,
} from "../utils/inventory-adjustment-error.utils";
import {
  clearPendingInventoryAdjustment,
  getPendingInventoryAdjustment,
  savePendingInventoryAdjustment,
  type PendingInventoryAdjustment,
} from "../utils/pending-inventory-adjustment.utils";
import { createInventoryAdjustment } from "./inventory.service";

export type InventoryAdjustmentSubmissionResult =
  | {
      status: "success";
      response: InventoryAdjustmentResponse;
      recoveryRequired: boolean;
    }
  | {
      status: "rejected" | "unresolved";
      message: string;
    };

/**
 * Coordinate persistence and submission without depending on React.
 * Retrying an unresolved adjustment must never create a new request.
 */
export async function submitInventoryAdjustment(
  pending: PendingInventoryAdjustment,
  options: ApiRequestOptions,
  isRetry: boolean,
): Promise<InventoryAdjustmentSubmissionResult> {
  // Coordinate persistence and submission across tabs belonging
  // to the same user and workspace.
  if (!navigator.locks) {
    throw new Error(
      "This browser does not support safe inventory adjustment coordination. Please use a supported browser.",
    );
  }

  const lockName =
    `commerce-hub:inventory-adjustment:${pending.userId}:${pending.businessId}`;

  return navigator.locks.request(
    lockName,
    { mode: "exclusive", ifAvailable: true },
    async (lock) => {
      if (!lock) {
        throw new Error(
          "An inventory adjustment is being processed in another tab. Please wait and try again.",
        );
      }

      return executeInventoryAdjustment(pending, options, isRetry);
    },
  );
}

async function executeInventoryAdjustment(
  pending: PendingInventoryAdjustment,
  options: ApiRequestOptions,
  isRetry: boolean,
): Promise<InventoryAdjustmentSubmissionResult> {
  const { userId, businessId, inventoryId, request } = pending;

  // Never submit a saved request under another authenticated identity.
  if (
    getAccessTokenUserId(options.accessToken) !== userId ||
    options.businessId !== businessId
  ) {
    throw new Error(
      "The adjustment does not belong to the current workspace session.",
    );
  }

  if (isRetry) {
    const existing = getPendingInventoryAdjustment(userId, businessId);

    if (
      existing === null ||
      existing.inventoryId !== inventoryId ||
      existing.request.idempotencyKey !== request.idempotencyKey ||
      existing.request.quantityDelta !== request.quantityDelta ||
      existing.request.reason !== request.reason ||
      (existing.request.notes ?? "") !== (request.notes ?? "")
    ) {
      throw new Error(
        "The original adjustment could not be recovered safely.",
      );
    }
  } else {
    // Persist before transmission to support interrupted requests.
    savePendingInventoryAdjustment(pending);
  }

  let response: InventoryAdjustmentResponse;

  try {
    response = await createInventoryAdjustment(
      inventoryId,
      request,
      options,
    );
  } catch (error) {
    const failure = getInventoryAdjustmentError(error);

    // A rejected retry does not establish whether an earlier attempt
    // committed successfully.
    if (isRetry || failure.outcomeUncertain) {
      return {
        status: "unresolved",
        message: failure.message,
      };
    }

    try {
      clearPendingInventoryAdjustment(
        userId,
        businessId,
        request.idempotencyKey,
      );
    } catch {
      return {
        status: "unresolved",
        message:
          "The adjustment was rejected, but its saved request could not be cleared.",
      };
    }

    return {
      status: "rejected",
      message: failure.message,
    };
  }

  // Storage cleanup failure must not turn a confirmed API success
  // into an apparent adjustment failure.
  try {
    clearPendingInventoryAdjustment(
      userId,
      businessId,
      request.idempotencyKey,
    );

    return {
      status: "success",
      response,
      recoveryRequired: false,
    };
  } catch {
    return {
      status: "success",
      response,
      recoveryRequired: true,
    };
  }
}
