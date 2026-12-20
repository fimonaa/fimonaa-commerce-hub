const {
  validateLocalDatabase,
} = require("./validate-local-database.cjs");

const ALLOWED_DATABASE = "fimonaa_commerce_dev";

/**
 * Enforce the local development database policy using the shared
 * connection validator before any database connection is established.
 */
function validateLocalDevDatabase(databaseUrl) {
  const result = validateLocalDatabase(
    databaseUrl,
    ALLOWED_DATABASE
  );

  if (!result.valid) {
    switch (result.reason) {
      case "missing":
        throw new Error("DATABASE_URL is missing.");

      case "invalid_url":
        throw new Error("DATABASE_URL is invalid.");

      default:
        throw new Error(
          "Database connection is not the approved local development database.",
        );
    }
  }

  return {
    databaseName: result.databaseName,
  };
}

module.exports = {
  validateLocalDevDatabase,
};
