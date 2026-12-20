import { describe, expect, it } from "vitest";
import {
  getQuantityDelta,
  validateInventoryAdjustment,
  type InventoryAdjustmentForm,
} from "./inventory-adjustment-validation.utils";

const validForm: InventoryAdjustmentForm = {
  direction: "increase",
  quantity: "5",
  reason: "Stock reconciliation",
  notes: "",
};

describe("getQuantityDelta", () => {
  it("returns a positive delta for stock increases", () => {
    expect(getQuantityDelta("increase", 5)).toBe(5);
  });

  it("returns a negative delta for stock decreases", () => {
    expect(getQuantityDelta("decrease", 5)).toBe(-5);
  });
});

describe("validateInventoryAdjustment", () => {
  it("accepts a valid stock increase", () => {
    expect(validateInventoryAdjustment(validForm, 10)).toEqual({});
  });

  it("accepts a valid stock decrease", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, direction: "decrease" },
        10,
      ),
    ).toEqual({});
  });

  it.each(["", " ", "0", "-1", "1.5", "abc", "1e2", "2147483648"])(
    "rejects invalid quantity %j",
    (quantity) => {
      expect(
        validateInventoryAdjustment({ ...validForm, quantity }, 10)
          .quantity,
      ).toBeDefined();
    },
  );

  // Zero stock is valid, but negative stock must never be permitted.
  it("allows stock to decrease to exactly zero", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, direction: "decrease" },
        5,
      ),
    ).toEqual({});
  });

  it("rejects a decrease exceeding available stock", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, direction: "decrease" },
        4,
      ).quantity,
    ).toBeDefined();
  });

  it("allows the maximum supported stock quantity", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, quantity: "1" },
        2_147_483_646,
      ),
    ).toEqual({});
  });

  it("rejects stock exceeding the database integer limit", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, quantity: "1" },
        2_147_483_647,
      ).quantity,
    ).toBeDefined();
  });

  it.each(["", "   "])(
    "rejects an empty adjustment reason",
    (reason) => {
      expect(
        validateInventoryAdjustment({ ...validForm, reason }, 10)
          .reason,
      ).toBeDefined();
    },
  );

  it("accepts a reason containing exactly 100 characters", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, reason: "a".repeat(100) },
        10,
      ),
    ).toEqual({});
  });

  it("rejects reasons exceeding 100 characters", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, reason: "a".repeat(101) },
        10,
      ).reason,
    ).toBeDefined();
  });

  it("accepts notes containing exactly 1000 characters", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, notes: "a".repeat(1000) },
        10,
      ),
    ).toEqual({});
  });

  it("rejects notes exceeding 1000 characters", () => {
    expect(
      validateInventoryAdjustment(
        { ...validForm, notes: "a".repeat(1001) },
        10,
      ).notes,
    ).toBeDefined();
  });

  it("reports multiple invalid fields together", () => {
    const errors = validateInventoryAdjustment(
      {
        ...validForm,
        quantity: "0",
        reason: "",
        notes: "a".repeat(1001),
      },
      10,
    );

    expect(Object.keys(errors).sort()).toEqual([
      "notes",
      "quantity",
      "reason",
    ]);
  });
});
