const ALLOWED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
]);

const ALLOWED_PROTOCOLS = new Set([
  "postgres:",
  "postgresql:",
]);

/**
 * Validate a local PostgreSQL connection against an explicitly
 * permitted database name without establishing a connection.
 *
 * Environment-specific validators remain responsible for selecting
 * the permitted database and reporting context-specific errors.
 */
function validateLocalDatabase(databaseUrl, allowedDatabase) {
  if (
    typeof databaseUrl !== "string" ||
    databaseUrl.trim().length === 0
  ) {
    return { valid: false, reason: "missing" };
  }

  let parsedUrl;
  let databaseName;

  try {
    parsedUrl = new URL(databaseUrl);
    databaseName = decodeURIComponent(
      parsedUrl.pathname.slice(1)
    );
  } catch {
    return { valid: false, reason: "invalid_url" };
  }

  if (!ALLOWED_PROTOCOLS.has(parsedUrl.protocol)) {
    return { valid: false, reason: "invalid_protocol" };
  }

  // Reject parameters that could override the connection target.
  if (parsedUrl.search || parsedUrl.hash) {
    return { valid: false, reason: "connection_parameters" };
  }

  if (!ALLOWED_HOSTS.has(parsedUrl.hostname)) {
    return { valid: false, reason: "invalid_host" };
  }

  if (databaseName !== allowedDatabase) {
    return { valid: false, reason: "invalid_database" };
  }

  return {
    valid: true,
    databaseName,
  };
}

module.exports = {
  validateLocalDatabase,
};
