export const DATABASE_UNAVAILABLE_CODE = "DATABASE_UNAVAILABLE" as const;

export const DATABASE_UNAVAILABLE_MESSAGE =
  "Database is temporarily unavailable. Please verify PostgreSQL is running and try again.";

const DATABASE_UNAVAILABLE_ERROR_CODES = new Set([
  "P1001",
  "P1002",
  "P1003",
  "P1008",
  "P1011",
  "P1017",
  "P2024",
  "P2037",
  "XX000",
  "53300",
  "53400",
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "08007",
  "08P01",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "57P01",
  "57P02",
  "57P03",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
]);

const DATABASE_UNAVAILABLE_KINDS = new Set([
  "TooManyConnections",
  "DatabaseNotReachable",
  "ConnectionClosed",
  "SocketTimeout",
  "TlsConnectionError",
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
  "maxclientsinsessionmode",
  "max clients reached",
  "too many clients",
  "too many connections",
  "remaining connection slots",
  "connection ended unexpectedly",
  "client has encountered a connection error",
  "query read timeout",
  "connection timeout",
  "timed out fetching a new connection",
  "there was an error establishing an ssl connection",
  "the server does not support ssl connections",
  "tls connection",
  "self-signed certificate",
  "unable to verify the first certificate",
];

function matchesErrorCode(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  return DATABASE_UNAVAILABLE_ERROR_CODES.has(value.trim().toUpperCase());
}

function matchesErrorMessage(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const lower = value.toLowerCase();
  return DATABASE_UNAVAILABLE_MESSAGE_PATTERNS.some((pattern) =>
    lower.includes(pattern)
  );
}

function matchesDatabaseUnavailable(
  error: unknown,
  visited: Set<object>
): boolean {
  if (error === null || error === undefined) {
    return false;
  }

  if (typeof error === "string") {
    return matchesErrorMessage(error);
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
    kind?: unknown;
    code?: unknown;
    originalCode?: unknown;
    message?: unknown;
    originalMessage?: unknown;
    reason?: unknown;
    detail?: unknown;
    meta?: unknown;
    driverAdapterError?: unknown;
    cause?: unknown;
    errors?: unknown;
  };

  if (record.name === "PrismaClientInitializationError") {
    return true;
  }

  if (
    typeof record.kind === "string" &&
    DATABASE_UNAVAILABLE_KINDS.has(record.kind)
  ) {
    return true;
  }

  if (matchesErrorCode(record.code) || matchesErrorCode(record.originalCode)) {
    return true;
  }

  if (
    matchesErrorMessage(record.message) ||
    matchesErrorMessage(record.originalMessage) ||
    matchesErrorMessage(record.reason) ||
    matchesErrorMessage(record.detail)
  ) {
    return true;
  }

  if (
    record.meta !== undefined &&
    matchesDatabaseUnavailable(record.meta, visited)
  ) {
    return true;
  }

  if (
    record.driverAdapterError !== undefined &&
    matchesDatabaseUnavailable(record.driverAdapterError, visited)
  ) {
    return true;
  }

  if (
    record.cause !== undefined &&
    matchesDatabaseUnavailable(record.cause, visited)
  ) {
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
