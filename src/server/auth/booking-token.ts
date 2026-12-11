import { createHash, randomBytes, timingSafeEqual } from "crypto";

const TOKEN_BYTE_LENGTH = 32;

/**
 * Computes the SHA-256 hex digest of a booking access token.
 */
export function hashBookingToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Generates a cryptographically random URL-safe token and its SHA-256 hash
 * for frictionless customer booking and photo access.
 */
export function generateBookingToken(): {
  token: string;
  tokenHash: string;
} {
  const token = randomBytes(TOKEN_BYTE_LENGTH).toString("base64url");
  const tokenHash = hashBookingToken(token);
  return { token, tokenHash };
}

/**
 * Constant-time comparison between a raw booking token and a stored SHA-256 hex hash.
 */
export function verifyBookingToken(
  token: string,
  expectedHash: string
): boolean {
  if (!token || !expectedHash) {
    return false;
  }
  const actualHash = hashBookingToken(token);
  const actualBuf = Buffer.from(actualHash, "utf8");
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}
