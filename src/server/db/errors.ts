export const DATABASE_UNAVAILABLE_CODE = "DATABASE_UNAVAILABLE" as const;

export const DATABASE_UNAVAILABLE_MESSAGE =
  "Database is temporarily unavailable. Please verify PostgreSQL is running and try again.";

const DATABASE_UNAVAILABLE_ERROR_CODES = new Set([
  "P1001",
  "P1002",
  "P1003",
  "P1008",
  "P1017",
  "ECONNREFUSED",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "57P01",
  "57P02",
  "57P03",
  "08001",
  "08004",
  "08006",
]);

const DATABASE_UNAVAILABLE_MESSAGE_PATTERNS = [
  "connection terminated",
  "timeout exceeded when trying to connect",
  "connect econnrefused",
  "can't reach database server",
  "cannot reach database server",
  "connection refused",
  "the database system is starting up",
  "the database system is shutting down",
  "server closed the connection unexpectedly",
  "database_url environment variable is not set",
];

function matchesDatabaseUnavailable(
  error: unknown,
  visited: Set<object>
): boolean {
  if (error === null || error === undefined) {
    return false;
  }

  if (typeof error === "string") {
    const lower = error.toLowerCase();
    return DATABASE_UNAVAILABLE_MESSAGE_PATTERNS.some((pattern) =>
      lower.includes(pattern)
    );
  }

  if (typeof error !== "object") {
    return false;
  }

  if (visited.has(error)) {
    return false;
  }
  visited.add(error);

  const record = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown;
  };

  if (record.name === "PrismaClientInitializationError") {
    return true;
  }

  if (typeof record.code === "string") {
    const upperCode = record.code.trim().toUpperCase();
    if (DATABASE_UNAVAILABLE_ERROR_CODES.has(upperCode)) {
      return true;
    }
  }

  if (typeof record.message === "string") {
    const lowerMessage = record.message.toLowerCase();
    if (
      DATABASE_UNAVAILABLE_MESSAGE_PATTERNS.some((pattern) =>
        lowerMessage.includes(pattern)
      )
    ) {
      return true;
    }
  }

  if (record.cause !== undefined && matchesDatabaseUnavailable(record.cause, visited)) {
    return true;
  }

  if (Array.isArray(record.errors)) {
    for (const inner of record.errors) {
      if (matchesDatabaseUnavailable(inner, visited)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Pure structural inspection helper for detecting unreachable/offline PostgreSQL
 * or Prisma initialization failures without importing Prisma client runtime modules.
 */
export function isDatabaseUnavailableError(error: unknown): boolean {
  return matchesDatabaseUnavailable(error, new Set<object>());
}
