export type InventoryAdjustmentDirection = "increase" | "decrease";

export interface InventoryAdjustmentForm {
  direction: InventoryAdjustmentDirection;
  quantity: string;
  reason: string;
  notes: string;
}

export type InventoryAdjustmentFormErrors = Partial<
  Record<keyof InventoryAdjustmentForm, string>
>;

// PostgreSQL INTEGER defines the supported stock quantity range.
const MAX_STOCK_QUANTITY = 2_147_483_647;

export function getQuantityDelta(
  direction: InventoryAdjustmentDirection,
  quantity: number,
): number {
  return direction === "increase" ? quantity : -quantity;
}

/**
 * Validate the form against the currently displayed stock.
 * The backend validates the actual stock within its transaction.
 */
export function validateInventoryAdjustment(
  form: InventoryAdjustmentForm,
  availableStock: number,
): InventoryAdjustmentFormErrors {
  const errors: InventoryAdjustmentFormErrors = {};
  const quantity = Number(form.quantity);

  if (
    !/^\d+$/.test(form.quantity.trim()) ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    quantity > MAX_STOCK_QUANTITY
  ) {
    errors.quantity = "Enter a valid positive whole number.";
  } else {
    const estimatedStock =
      availableStock + getQuantityDelta(form.direction, quantity);

    if (estimatedStock < 0) {
      errors.quantity = "Quantity exceeds the available stock.";
    } else if (estimatedStock > MAX_STOCK_QUANTITY) {
      errors.quantity = "The resulting stock exceeds the supported limit.";
    }
  }

  const reason = form.reason.trim();

  if (!reason) {
    errors.reason = "Enter a reason for this adjustment.";
  } else if (reason.length > 100) {
    errors.reason = "Reason must not exceed 100 characters.";
  }

  if (form.notes.trim().length > 1000) {
    errors.notes = "Notes must not exceed 1,000 characters.";
  }

  return errors;
}
