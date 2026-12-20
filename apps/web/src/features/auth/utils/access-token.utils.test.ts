import { describe, expect, it } from "vitest";
import { getAccessTokenUserId } from "./access-token.utils";

const userId = "abcdef12-3456-4789-8abc-123456789abc";

// Generate synthetic JWT payloads without using real credentials.
function createToken(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));

  const encoded = btoa(
    Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  return `header.${encoded}.signature`;
}

describe("getAccessTokenUserId", () => {
  it("extracts a valid user identifier", () => {
    expect(
      getAccessTokenUserId(createToken({ sub: userId })),
    ).toBe(userId);
  });

  it("normalizes uppercase UUIDs", () => {
    expect(
      getAccessTokenUserId(
        createToken({ sub: userId.toUpperCase() }),
      ),
    ).toBe(userId);
  });

  it("supports additional JWT claims", () => {
    expect(
      getAccessTokenUserId(
        createToken({
          sub: userId,
          exp: 1800000000,
          iss: "commerce-hub",
        }),
      ),
    ).toBe(userId);
  });

  it("supports UTF-8 encoded payloads", () => {
    expect(
      getAccessTokenUserId(
        createToken({ sub: userId, name: "Müller" }),
      ),
    ).toBe(userId);
  });

  it.each([null, undefined, "", " "])(
    "returns null for a missing token: %s",
    (token) => {
      expect(getAccessTokenUserId(token)).toBeNull();
    },
  );

  it.each([
    "invalid-token",
    "header.payload",
    "header.payload.signature.extra",
    ".payload.signature",
    "header..signature",
    "header.payload.",
  ])("rejects malformed token structure: %s", (token) => {
    expect(getAccessTokenUserId(token)).toBeNull();
  });

  it("rejects invalid Base64 payloads", () => {
    expect(
      getAccessTokenUserId("header.@@@.signature"),
    ).toBeNull();
  });

  it("rejects invalid JSON payloads", () => {
    expect(
      getAccessTokenUserId(
        `header.${btoa("not-json")}.signature`,
      ),
    ).toBeNull();
  });

  it.each([
    null,
    [],
    "payload",
    123,
    {},
    { sub: null },
    { sub: 123 },
    { sub: {} },
    { sub: "" },
    { sub: "invalid-uuid" },
  ])("rejects invalid payload or subject: %j", (payload) => {
    expect(
      getAccessTokenUserId(createToken(payload)),
    ).toBeNull();
  });
});
