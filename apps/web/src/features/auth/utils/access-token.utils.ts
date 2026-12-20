const USER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extract the user identifier for client-side state association.
 * Decoding a JWT does not verify its authenticity or grant permissions.
 * Authentication and authorization remain backend responsibilities.
 */
export function getAccessTokenUserId(
  accessToken: string | null | undefined,
): string | null {
  if (!accessToken) {
    return null;
  }

  try {
    const parts = accessToken.split(".");

    if (parts.length !== 3 || parts.some((part) => !part)) {
      return null;
    }

    // JWT payloads use Base64URL rather than standard Base64.
    const base64 = parts[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded = base64.padEnd(
      Math.ceil(base64.length / 4) * 4,
      "=",
    );

    const bytes = Uint8Array.from(
      atob(padded),
      (character) => character.charCodeAt(0),
    );

    const payload: unknown = JSON.parse(
      new TextDecoder().decode(bytes),
    );

    if (
      typeof payload !== "object" ||
      payload === null ||
      !("sub" in payload) ||
      typeof payload.sub !== "string" ||
      !USER_ID_PATTERN.test(payload.sub)
    ) {
      return null;
    }

    return payload.sub.toLowerCase();
  } catch {
    return null;
  }
}
