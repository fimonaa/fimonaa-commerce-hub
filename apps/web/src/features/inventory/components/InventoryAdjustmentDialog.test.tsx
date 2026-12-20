import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { InventoryItem } from "../types/inventory.types";
import InventoryAdjustmentDialog from "./InventoryAdjustmentDialog";

const item: InventoryItem = {
  id: "00000000-0000-4000-8000-000000000001",
  sku: "TEST-SKU-001",
  productName: "Test inventory product",
  initialStock: 20,
  availableStock: 10,
  stockStatus: "in_stock",
  sourceSheet: "Synthetic test data",
  sourceRow: 1,
  updatedAt: "2026-12-19T10:00:00.000Z",
};

type DialogProps = ComponentProps<typeof InventoryAdjustmentDialog>;

function renderDialog(overrides: Partial<DialogProps> = {}) {
  const props: DialogProps = {
    item,
    submitting: false,
    error: null,
    onClose: vi.fn(),
    onSubmit: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  const user = userEvent.setup();
  const view = render(<InventoryAdjustmentDialog {...props} />);

  return { ...view, user, props };
}

function getDialog() {
  return screen.getByRole("dialog", { name: "Adjust stock" });
}

function getQuantityInput() {
  return screen.getByRole("textbox", { name: "Quantity" });
}

function getReasonInput() {
  return screen.getByRole("textbox", { name: "Reason" });
}

function getNotesInput() {
  return screen.getByRole("textbox", { name: "Notes (optional)" });
}

function getApplyButton() {
  return screen.getByRole("button", { name: "Apply adjustment" });
}

function getEstimatedStock() {
  const region = getDialog().querySelector('[aria-live="polite"]');

  if (!(region instanceof HTMLElement)) {
    throw new Error("Expected estimated stock live region.");
  }

  return within(region);
}

describe("InventoryAdjustmentDialog", () => {
  it("opens an accessible dialog with the selected inventory details", () => {
    renderDialog();

    expect(getDialog()).toHaveAttribute("open");
    expect(screen.getByText(item.productName)).toBeVisible();
    expect(screen.getByText(item.sku)).toBeVisible();
    expect(screen.getByText("Available stock")).toBeVisible();
    expect(screen.getByText("10")).toBeVisible();
  });

  it("defaults to increasing stock", () => {
    renderDialog();

    expect(
      screen.getByRole("radio", { name: "Increase stock" }),
    ).toBeChecked();

    expect(
      screen.getByRole("radio", { name: "Decrease stock" }),
    ).not.toBeChecked();
  });

  it("does not display validation errors before submission", () => {
    renderDialog();

    expect(getQuantityInput()).toHaveAttribute("aria-invalid", "false");
    expect(getReasonInput()).toHaveAttribute("aria-invalid", "false");

    expect(
      screen.queryByText("Enter a valid positive whole number."),
    ).not.toBeInTheDocument();

    expect(
      getEstimatedStock().getByText("Not calculated"),
    ).toBeVisible();
  });

  it("displays accessible validation feedback for required fields", async () => {
    const { user, props } = renderDialog();

    await user.click(getApplyButton());

    expect(getQuantityInput()).toHaveAttribute("aria-invalid", "true");
    expect(getReasonInput()).toHaveAttribute("aria-invalid", "true");

    expect(getQuantityInput()).toHaveAccessibleDescription(
      "Enter a valid positive whole number.",
    );

    expect(getReasonInput()).toHaveAccessibleDescription(
      "Enter a reason for this adjustment.",
    );

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("updates estimated stock when the quantity changes", async () => {
    const { user } = renderDialog();

    await user.type(getQuantityInput(), "5");

    expect(getEstimatedStock().getByText("15")).toBeVisible();
  });

  it("updates estimated stock when the adjustment direction changes", async () => {
    const { user } = renderDialog();

    await user.type(getQuantityInput(), "3");

    expect(getEstimatedStock().getByText("13")).toBeVisible();

    await user.click(
      screen.getByRole("radio", { name: "Decrease stock" }),
    );

    expect(getEstimatedStock().getByText("7")).toBeVisible();
  });

  it("prevents a decrease exceeding available stock", async () => {
    const { user, props } = renderDialog();

    await user.click(
      screen.getByRole("radio", { name: "Decrease stock" }),
    );

    await user.type(getQuantityInput(), "11");
    await user.type(getReasonInput(), "Stock reconciliation");
    await user.click(getApplyButton());

    expect(getQuantityInput()).toHaveAccessibleDescription(
      "Quantity exceeds the available stock.",
    );

    expect(
      getEstimatedStock().getByText("Not calculated"),
    ).toBeVisible();

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("submits a valid increase with normalized adjustment details", async () => {
    const { user, props } = renderDialog();

    await user.type(getQuantityInput(), "5");
    await user.type(getReasonInput(), "  Stock reconciliation  ");
    await user.type(getNotesInput(), "  Physical stock verified  ");
    await user.click(getApplyButton());

    expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith({
      quantityDelta: 5,
      reason: "Stock reconciliation",
      notes: "Physical stock verified",
    });
  });

  it("submits a negative delta for a valid stock decrease", async () => {
    const { user, props } = renderDialog();

    await user.click(
      screen.getByRole("radio", { name: "Decrease stock" }),
    );

    await user.type(getQuantityInput(), "4");
    await user.type(getReasonInput(), "Damaged stock");
    await user.click(getApplyButton());

    expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith({
      quantityDelta: -4,
      reason: "Damaged stock",
      notes: "",
    });
  });

  it("allows a valid decrease resulting in zero stock", async () => {
    const { user, props } = renderDialog();

    await user.click(
      screen.getByRole("radio", { name: "Decrease stock" }),
    );

    await user.type(getQuantityInput(), "10");
    await user.type(getReasonInput(), "Stock count correction");

    expect(getEstimatedStock().getByText("0")).toBeVisible();

    await user.click(getApplyButton());

    expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith({
      quantityDelta: -10,
      reason: "Stock count correction",
      notes: "",
    });
  });

  it("removes validation feedback after the fields are corrected", async () => {
    const { user } = renderDialog();

    await user.click(getApplyButton());

    await user.type(getQuantityInput(), "2");
    await user.type(getReasonInput(), "Stock reconciliation");

    expect(getQuantityInput()).toHaveAttribute("aria-invalid", "false");
    expect(getReasonInput()).toHaveAttribute("aria-invalid", "false");
  });

  it("displays a submission error as an accessible alert", () => {
    renderDialog({
      error: "The adjustment could not be applied.",
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The adjustment could not be applied.",
    );
  });

  it("closes the dialog through the cancel button", async () => {
    const { user, props } = renderDialog();

    await user.click(
      screen.getByRole("button", { name: "Cancel" }),
    );

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("closes the dialog through the accessible close button", async () => {
    const { user, props } = renderDialog();

    await user.click(
      screen.getByRole("button", { name: "Close adjustment dialog" }),
    );

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("handles the native dialog cancellation event", () => {
    const { props } = renderDialog();

    const event = new Event("cancel", {
      cancelable: true,
      bubbles: false,
    });

    fireEvent(getDialog(), event);

    expect(event.defaultPrevented).toBe(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("disables adjustment controls while submission is active", () => {
    renderDialog({ submitting: true });

    expect(getQuantityInput()).toBeDisabled();
    expect(getReasonInput()).toBeDisabled();
    expect(getNotesInput()).toBeDisabled();

    expect(
      screen.getByRole("radio", { name: "Increase stock" }),
    ).toBeDisabled();

    expect(
      screen.getByRole("radio", { name: "Decrease stock" }),
    ).toBeDisabled();

    expect(
      screen.getByRole("button", { name: "Applying adjustment…" }),
    ).toBeDisabled();

    expect(
      screen.getByRole("button", { name: "Cancel" }),
    ).toBeDisabled();

    expect(
      screen.getByRole("button", { name: "Close adjustment dialog" }),
    ).toBeDisabled();

    expect(getQuantityInput().closest("form")).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("prevents cancellation while submission is active", () => {
    const { props } = renderDialog({ submitting: true });

    const event = new Event("cancel", {
      cancelable: true,
      bubbles: false,
    });

    fireEvent(getDialog(), event);

    expect(event.defaultPrevented).toBe(true);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("rejects form submission events while already submitting", async () => {
    const { user, props, rerender } = renderDialog();

    await user.type(getQuantityInput(), "5");
    await user.type(getReasonInput(), "Stock reconciliation");

    rerender(
      <InventoryAdjustmentDialog {...props} submitting={true} />,
    );

    const form = getQuantityInput().closest("form");

    if (!form) {
      throw new Error("Expected adjustment form.");
    }

    fireEvent.submit(form);

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("closes the native dialog when the component unmounts", () => {
    const { unmount } = renderDialog();

    const dialog = getDialog();

    expect(dialog).toHaveAttribute("open");

    unmount();

    expect(dialog).not.toHaveAttribute("open");
  });
});
