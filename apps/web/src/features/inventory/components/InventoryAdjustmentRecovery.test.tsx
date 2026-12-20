import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type {
  PendingInventoryAdjustment,
} from "../utils/pending-inventory-adjustment.utils";
import InventoryAdjustmentRecovery from "./InventoryAdjustmentRecovery";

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

type RecoveryProps = ComponentProps<typeof InventoryAdjustmentRecovery>;

function renderRecovery(overrides: Partial<RecoveryProps> = {}) {
  const props: RecoveryProps = {
    pending,
    submitting: false,
    canAdjust: true,
    error: null,
    onRetry: vi.fn(),
    ...overrides,
  };

  const user = userEvent.setup();
  const view = render(<InventoryAdjustmentRecovery {...props} />);

  return { ...view, user, props };
}

function getRecoveryRegion() {
  return screen.getByRole("region", {
    name: "Inventory adjustment requires attention",
  });
}

function getRetryButton() {
  return screen.getByRole("button", {
    name: "Retry original adjustment",
  });
}

describe("InventoryAdjustmentRecovery", () => {
  it("displays an accessible recovery region", () => {
    renderRecovery();

    expect(getRecoveryRegion()).toBeVisible();

    expect(
      screen.getByText(
        "A previous adjustment requires confirmation. Retry the original request before creating another adjustment.",
      ),
    ).toBeVisible();
  });

  it("displays the original adjustment details", () => {
    renderRecovery();

    expect(screen.getByText("Increase stock")).toBeVisible();
    expect(screen.getByText("5")).toBeVisible();
    expect(screen.getByText(pending.request.reason)).toBeVisible();
    expect(screen.getByText(pending.request.notes!)).toBeVisible();
    expect(screen.getByText(pending.inventoryId)).toBeVisible();

    expect(
      screen.getByText(pending.request.idempotencyKey),
    ).toBeVisible();

    expect(
      screen.getByText(
        new Date(pending.submittedAt).toLocaleString("en-IN"),
      ),
    ).toBeVisible();
  });

  it("displays a stock decrease using an absolute quantity", () => {
    renderRecovery({
      pending: {
        ...pending,
        request: {
          ...pending.request,
          quantityDelta: -5,
        },
      },
    });

    expect(screen.getByText("Decrease stock")).toBeVisible();
    expect(screen.getByText("5")).toBeVisible();
    expect(screen.queryByText("-5")).not.toBeInTheDocument();
  });

  it.each([undefined, ""])(
    "omits the notes section when notes are %s",
    (notes) => {
      renderRecovery({
        pending: {
          ...pending,
          request: {
            ...pending.request,
            notes,
          },
        },
      });

      expect(screen.queryByText("Notes")).not.toBeInTheDocument();
    },
  );

  it("displays recovery errors as accessible alerts", () => {
    renderRecovery({
      error: "The adjustment could not be confirmed.",
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The adjustment could not be confirmed.",
    );
  });

  it("does not display an alert when no error exists", () => {
    renderRecovery();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("allows an authorized user to retry the original adjustment", async () => {
    const { user, props } = renderRecovery();

    expect(getRetryButton()).toBeEnabled();

    await user.click(getRetryButton());

    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables retry while confirmation is in progress", async () => {
    const { user, props } = renderRecovery({
      submitting: true,
    });

    const button = screen.getByRole("button", {
      name: "Confirming adjustment…",
    });

    expect(button).toBeDisabled();
    expect(getRecoveryRegion()).toHaveAttribute("aria-busy", "true");

    await user.click(button);

    expect(props.onRetry).not.toHaveBeenCalled();
  });

  it("restores the retry control when submission finishes", () => {
    const { props, rerender } = renderRecovery({
      submitting: true,
    });

    rerender(
      <InventoryAdjustmentRecovery {...props} submitting={false} />,
    );

    expect(getRetryButton()).toBeEnabled();
    expect(getRecoveryRegion()).toHaveAttribute("aria-busy", "false");
  });

  it("prevents unauthorized users from retrying an adjustment", () => {
    renderRecovery({
      canAdjust: false,
    });

    expect(
      screen.queryByRole("button", {
        name: "Retry original adjustment",
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByText(/Your current role does not permit stock adjustments/),
    ).toBeVisible();

    // Recovery details remain visible for investigation.
    expect(screen.getByText(pending.request.reason)).toBeVisible();
  });

  it("blocks retry when the original request cannot be recovered", () => {
    renderRecovery({
      pending: null,
    });

    expect(
      screen.getByText(
        "Saved adjustment data could not be recovered safely. New adjustments are temporarily blocked.",
      ),
    ).toBeVisible();

    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    expect(
      screen.queryByText("Request reference"),
    ).not.toBeInTheDocument();
  });

  it("displays recovery failure details without offering an unsafe retry", () => {
    renderRecovery({
      pending: null,
      error: "Saved adjustment data could not be recovered safely.",
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Saved adjustment data could not be recovered safely.",
    );

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
