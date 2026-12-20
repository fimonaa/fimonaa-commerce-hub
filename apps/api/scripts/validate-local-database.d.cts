export type LocalDatabaseValidationFailureReason =
  | "missing"
  | "invalid_url"
  | "invalid_protocol"
  | "connection_parameters"
  | "invalid_host"
  | "invalid_database";

/**
 * Represent validation outcomes without exposing connection credentials.
 * The discriminant allows TypeScript to safely narrow each result.
 */
export type LocalDatabaseValidationResult =
  | {
      valid: true;
      databaseName: string;
    }
  | {
      valid: false;
      reason: LocalDatabaseValidationFailureReason;
    };

/**
 * Validate a local PostgreSQL connection against an explicitly
 * permitted database without establishing a connection.
 */
export function validateLocalDatabase(
  databaseUrl: string | undefined,
  allowedDatabase: string,
): LocalDatabaseValidationResult;
