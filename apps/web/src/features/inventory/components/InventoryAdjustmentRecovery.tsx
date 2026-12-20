import { AlertTriangle, RefreshCw } from "lucide-react";

import type {
  PendingInventoryAdjustment,
} from "../utils/pending-inventory-adjustment.utils";

interface InventoryAdjustmentRecoveryProps {
  pending: PendingInventoryAdjustment | null;
  submitting: boolean;
  canAdjust: boolean;
  error: string | null;
  onRetry: () => void;
}

/**
 * Recover an interrupted adjustment independently of the inventory
 * table so filtering and pagination cannot hide an unresolved request.
 */
export default function InventoryAdjustmentRecovery({
  pending,
  submitting,
  canAdjust,
  error,
  onRetry,
}: InventoryAdjustmentRecoveryProps) {
  return (
    <section
      aria-labelledby="adjustment-recovery-title"
      aria-busy={submitting}
      className="rounded-2xl border border-amber-200 bg-amber-50 p-5"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          size={20}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-amber-700"
        />

        <div className="min-w-0 flex-1">
          <h3
            id="adjustment-recovery-title"
            className="text-sm font-semibold text-amber-900"
          >
            Inventory adjustment requires attention
          </h3>

          <p className="mt-2 text-sm leading-6 text-amber-800">
            {pending
              ? "A previous adjustment requires confirmation. Retry the original request before creating another adjustment."
              : "Saved adjustment data could not be recovered safely. New adjustments are temporarily blocked."}
          </p>

          {pending && (
            <dl className="mt-4 grid gap-3 rounded-xl border border-amber-200 bg-white/70 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-amber-800">Adjustment type</dt>
                <dd className="mt-1 font-semibold text-[#34272d]">
                  {pending.request.quantityDelta > 0
                    ? "Increase stock"
                    : "Decrease stock"}
                </dd>
              </div>

              <div>
                <dt className="text-amber-800">Quantity</dt>
                <dd className="mt-1 font-semibold text-[#34272d]">
                  {Math.abs(
                    pending.request.quantityDelta,
                  ).toLocaleString("en-IN")}
                </dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="text-amber-800">Reason</dt>
                <dd className="mt-1 break-words font-medium text-[#34272d]">
                  {pending.request.reason}
                </dd>
              </div>

              {pending.request.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-amber-800">Notes</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words text-[#34272d]">
                    {pending.request.notes}
                  </dd>
                </div>
              )}

              <div className="sm:col-span-2">
                <dt className="text-amber-800">Submitted at</dt>
                <dd className="mt-1 text-[#34272d]">
                  {new Date(pending.submittedAt).toLocaleString("en-IN")}
                </dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="text-amber-800">Inventory record ID</dt>
                <dd className="mt-1 break-all font-mono text-[#34272d]">
                  {pending.inventoryId}
                </dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="text-amber-800">Request reference</dt>
                <dd className="mt-1 break-all font-mono text-[#34272d]">
                  {pending.request.idempotencyKey}
                </dd>
              </div>
            </dl>
          )}

          {error && (
            <p role="alert" className="mt-4 text-sm text-amber-900">
              {error}
            </p>
          )}

          {pending && !canAdjust && (
            <p className="mt-4 text-xs text-amber-800">
              Your current role does not permit stock adjustments.
              Contact your workspace administrator for assistance.
            </p>
          )}

          {pending && canAdjust && (
            <button
              type="button"
              disabled={submitting}
              onClick={onRetry}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-800 px-4 py-3 text-xs font-semibold text-white transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                size={15}
                aria-hidden="true"
                className={submitting ? "animate-spin" : undefined}
              />
              {submitting
                ? "Confirming adjustment…"
                : "Retry original adjustment"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
