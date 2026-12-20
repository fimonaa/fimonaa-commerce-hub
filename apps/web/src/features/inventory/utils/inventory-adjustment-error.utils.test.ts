import { describe, expect, it } from "vitest";
import { ApiError } from "../../../services/api/client";
import { getInventoryAdjustmentError } from "./inventory-adjustment-error.utils";

describe("getInventoryAdjustmentError", () => {
  it("classifies a validation failure as a confirmed rejection", () => {
    const result = getInventoryAdjustmentError(
      new ApiError(400, "Bad Request"),
    );

    expect(result.outcomeUncertain).toBe(false);
    expect(result.message).toContain("quantity");
  });

  // Preserve recovery information when the original outcome
  // cannot be established from the current API response.
  it.each([
    [401, "Unauthorized", "session"],
    [403, "Forbidden", "permission"],
    [404, "Not Found", "accessible"],
    [409, "Conflict", "conflict"],
  ] as const)(
    "preserves recovery for HTTP %i",
    (status, statusText, expectedMessage) => {
      const result = getInventoryAdjustmentError(
        new ApiError(status, statusText),
      );

      expect(result.outcomeUncertain).toBe(true);
      expect(result.message).toContain(expectedMessage);
    },
  );

  it.each([408, 429, 500, 502, 503, 504])(
    "treats HTTP %i as an uncertain outcome",
    (status) => {
      const result = getInventoryAdjustmentError(
        new ApiError(status, "Request failed"),
      );

      expect(result.outcomeUncertain).toBe(true);
      expect(result.message).toContain("Retry the original request");
    },
  );

  it.each([
    new TypeError("Failed to fetch"),
    new DOMException("Request aborted", "AbortError"),
    new Error("Unexpected failure"),
    null,
    undefined,
  ])("handles unexpected failures conservatively: %s", (error) => {
    const result = getInventoryAdjustmentError(error);

    expect(result.outcomeUncertain).toBe(true);
    expect(result.message).toContain("Retry the original request");
  });

  it("does not expose raw backend error details", () => {
    const result = getInventoryAdjustmentError(
      new ApiError(500, "Internal Server Error", {
        message: "Internal database details",
      }),
    );

    expect(result.message).not.toContain("Internal database details");
  });
});
