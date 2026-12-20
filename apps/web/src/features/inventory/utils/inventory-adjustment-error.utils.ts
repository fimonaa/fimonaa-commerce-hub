import { ApiError } from "../../../services/api/client";

export interface InventoryAdjustmentError {
  message: string;
  outcomeUncertain: boolean;
}

/**
 * Distinguish rejected adjustments from requests whose outcome is
 * unknown. An uncertain request must retain its original payload
 * and idempotency key until its outcome is resolved.
 */
export function getInventoryAdjustmentError(
  error: unknown,
): InventoryAdjustmentError {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return {
          message:
            "The adjustment could not be applied. Check the quantity, available stock and adjustment details.",
          outcomeUncertain: false,
        };

      case 401:
        return {
          message: "Your session has expired. Please sign in again.",
          outcomeUncertain: true,
        };

      case 403:
        return {
          message: "You do not have permission to adjust inventory.",
          outcomeUncertain: true,
        };

      case 404:
        return {
          message: "The inventory record is no longer accessible.",
          outcomeUncertain: true,
        };

      case 409:
        return {
          message:
            "An adjustment conflict occurred. Review the existing adjustment before proceeding.",
          outcomeUncertain: true,
        };
    }
  }

  return {
    message:
      "The adjustment could not be confirmed. Retry the original request to avoid applying the adjustment twice.",
    outcomeUncertain: true,
  };
}
