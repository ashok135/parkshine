import bcrypt from "bcryptjs";

export const BCRYPT_COST = 12;

/**
 * Hashes a plaintext password with bcryptjs using cost factor 12.
 */
export async function hashPassword(plain: string): Promise<string> {
  if (!plain) {
    throw new Error("Password must not be empty");
  }
  return bcrypt.hash(plain, BCRYPT_COST);
}

/**
 * Verifies a plaintext password against a stored bcrypt hash.
 */
export async function verifyPassword(
  plain: string,
  hash: string
): Promise<boolean> {
  if (!plain || !hash) {
    return false;
  }
  return bcrypt.compare(plain, hash);
}
