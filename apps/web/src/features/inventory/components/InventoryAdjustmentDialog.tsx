import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { X } from "lucide-react";

import type {
  InventoryAdjustmentRequest,
  InventoryItem,
} from "../types/inventory.types";
import {
  getQuantityDelta,
  validateInventoryAdjustment,
  type InventoryAdjustmentForm,
} from "../utils/inventory-adjustment-validation.utils";

interface InventoryAdjustmentDialogProps {
  item: InventoryItem;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (
    request: Omit<InventoryAdjustmentRequest, "idempotencyKey">,
  ) => Promise<void>;
}

const FIELD_CLASS =
  "w-full rounded-xl border border-[#e9dfe1] bg-[#fdfbfa] px-4 py-2.5 text-sm outline-none transition focus:border-[#c87898] focus:ring-2 focus:ring-[#f8e7ee] disabled:opacity-60";

const LABEL_CLASS =
  "mb-2 block text-xs font-semibold text-[#756b6e]";

export default function InventoryAdjustmentDialog({
  item,
  submitting,
  error,
  onClose,
  onSubmit,
}: InventoryAdjustmentDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [form, setForm] = useState<InventoryAdjustmentForm>({
    direction: "increase",
    quantity: "",
    reason: "",
    notes: "",
  });

  const [validationAttempted, setValidationAttempted] = useState(false);

  const errors = validateInventoryAdjustment(
    form,
    item.availableStock,
  );

  const estimatedStock = form.quantity.trim() && !errors.quantity
    ? item.availableStock +
      getQuantityDelta(form.direction, Number(form.quantity))
    : null;

  // Native modal behaviour provides focus containment and prevents
  // interaction with the inventory page while the dialog is open.
  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog) return;

    dialog.showModal();

    // Prevent background scrolling and restore the previous style on close.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      if (dialog.open) {
        dialog.close();
      }

      document.body.style.overflow = previousOverflow;
    };
  }, []);

  function updateField<K extends keyof InventoryAdjustmentForm>(
    field: K,
    value: InventoryAdjustmentForm[K],
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) return;

    setValidationAttempted(true);

    if (Object.keys(errors).length > 0) return;

    await onSubmit({
      quantityDelta: getQuantityDelta(
        form.direction,
        Number(form.quantity),
      ),
      reason: form.reason.trim(),
      notes: form.notes.trim(),
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="inventory-adjustment-title"
      onCancel={(event) => {
        event.preventDefault();

        if (!submitting) {
          onClose();
        }
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl border border-[#eee5e4] bg-white p-0 text-[#34272d] shadow-xl backdrop:bg-black/40 open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#f1e9e8] px-6 py-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a92f62]">
            Inventory control
          </p>
          <h2
            id="inventory-adjustment-title"
            className="mt-2 text-xl font-semibold"
          >
            Adjust stock
          </h2>
          <p className="mt-1 text-xs text-[#887c7f]">
            Record an audited inventory adjustment.
          </p>
        </div>

        <button
          type="button"
          aria-label="Close adjustment dialog"
          disabled={submitting}
          onClick={onClose}
          className="rounded-lg p-2 text-[#887c7f] hover:bg-[#f8e7ee] disabled:opacity-40"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        aria-busy={submitting}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-4">
          <div className="rounded-xl border border-[#eee5e4] bg-[#fdfbfa] p-3">
            <p className="text-sm font-semibold">
              {item.productName}
            </p>
            <p className="mt-1 break-all font-mono text-xs text-[#887c7f]">
              {item.sku}
            </p>

            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs text-[#756b6e]">
                Available stock
              </span>
              <span className="text-lg font-semibold">
                {item.availableStock.toLocaleString("en-IN")}
              </span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          <fieldset disabled={submitting} className="min-w-0 space-y-4">
            <fieldset>
              <legend className={LABEL_CLASS}>
                Adjustment type
              </legend>

              <div className="grid grid-cols-2 gap-3">
                {(["increase", "decrease"] as const).map((direction) => (
                  <label
                    key={direction}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium ${
                      form.direction === direction
                        ? "border-[#c87898] bg-[#f8e7ee] text-[#a92f62]"
                        : "border-[#e9dfe1] text-[#756b6e]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="adjustment-direction"
                      value={direction}
                      checked={form.direction === direction}
                      onChange={() => updateField("direction", direction)}
                      className="accent-[#a92f62]"
                    />
                    {direction === "increase"
                      ? "Increase stock"
                      : "Decrease stock"}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="adjustment-quantity" className={LABEL_CLASS}>
                Quantity
              </label>
              <input
                id="adjustment-quantity"
                type="text"
                inputMode="numeric"
                required
                value={form.quantity}
                onChange={(event) =>
                  updateField("quantity", event.target.value)
                }
                placeholder="Enter quantity"
                aria-invalid={validationAttempted && !!errors.quantity}
                aria-describedby={
                  validationAttempted && errors.quantity
                    ? "adjustment-quantity-error"
                    : undefined
                }
                className={FIELD_CLASS}
              />

              {validationAttempted && errors.quantity && (
                <p
                  id="adjustment-quantity-error"
                  className="mt-2 text-xs text-rose-700"
                >
                  {errors.quantity}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="adjustment-reason" className={LABEL_CLASS}>
                Reason
              </label>
              <input
                id="adjustment-reason"
                type="text"
                required
                maxLength={100}
                value={form.reason}
                onChange={(event) =>
                  updateField("reason", event.target.value)
                }
                placeholder="e.g. Damaged stock, stock count correction"
                aria-invalid={validationAttempted && !!errors.reason}
                aria-describedby={
                  validationAttempted && errors.reason
                    ? "adjustment-reason-error"
                    : undefined
                }
                className={FIELD_CLASS}
              />

              {validationAttempted && errors.reason && (
                <p
                  id="adjustment-reason-error"
                  className="mt-2 text-xs text-rose-700"
                >
                  {errors.reason}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="adjustment-notes" className={LABEL_CLASS}>
                Notes (optional)
              </label>
              <textarea
                id="adjustment-notes"
                rows={2}
                maxLength={1000}
                value={form.notes}
                onChange={(event) =>
                  updateField("notes", event.target.value)
                }
                placeholder="Add supporting details"
                aria-invalid={validationAttempted && !!errors.notes}
                aria-describedby={
                  validationAttempted && errors.notes
                    ? "adjustment-notes-error"
                    : undefined
                }
                className={`${FIELD_CLASS} resize-y`}
              />

              {validationAttempted && errors.notes && (
                <p
                  id="adjustment-notes-error"
                  className="mt-2 text-xs text-rose-700"
                >
                  {errors.notes}
                </p>
              )}
            </div>
          </fieldset>

          <div
            aria-live="polite"
            className="rounded-xl border border-[#eee5e4] bg-[#fdfbfa] p-3"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#756b6e]">
                Estimated stock after adjustment
              </span>
              <span className="text-xl font-semibold text-[#a92f62]">
                {estimatedStock === null
                  ? "Not calculated"
                  : estimatedStock.toLocaleString("en-IN")}
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-[#887c7f]">
              Final stock is calculated by the server using the latest
              available quantity.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-[#f1e9e8] bg-white px-6 py-4">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-[#e9dfe1] px-4 py-3 text-sm font-medium text-[#594d51] disabled:opacity-40"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-[#a92f62] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#922653] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "Applying adjustment…" : "Apply adjustment"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
