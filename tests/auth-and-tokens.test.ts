import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/server/db/prisma", async () => {
  const enums = await import("../src/generated/prisma/enums");
  return { ...enums };
});

import { hashPassword, verifyPassword } from "@/server/auth/password";
import { signSessionToken, verifySessionToken } from "@/server/auth/session";
import {
  generateBookingToken,
  hashBookingToken,
  verifyBookingToken,
} from "@/server/auth/booking-token";
import { UserRole } from "@/generated/prisma/enums";

describe("password hashing & verification", () => {
  it("hashes and verifies a password with bcryptjs", async () => {
    const hash = await hashPassword("Admin@1234");
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    expect(await verifyPassword("Admin@1234", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("rejects empty password on hash", async () => {
    await expect(hashPassword("")).rejects.toThrow();
  });
});

describe("JWT session sign & verify", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET =
      "test-auth-secret-with-at-least-32-characters-1234";
  });

  it("signs and verifies a valid session token", async () => {
    const user = {
      id: "user_admin_1",
      email: "admin@parkshine.in",
      name: "ParkShine Admin",
      role: UserRole.ADMIN,
      locationId: "loc_bhive",
    };

    const token = await signSessionToken(user);
    expect(typeof token).toBe("string");

    const verified = await verifySessionToken(token);
    expect(verified).toEqual(user);
  });

  it("returns null for tampered or invalid tokens", async () => {
    expect(await verifySessionToken("")).toBeNull();
    expect(await verifySessionToken("not.a.jwt")).toBeNull();

    const token = await signSessionToken({
      id: "u1",
      email: "staff1@parkshine.in",
      name: "Ramesh",
      role: UserRole.STAFF,
      locationId: "loc_bhive",
    });
    const tampered = token.slice(0, -4) + "xxxx";
    expect(await verifySessionToken(tampered)).toBeNull();
  });
});

describe("booking access tokens", () => {
  it("generates URL-safe tokens and verifies with SHA-256 timing-safe check", () => {
    const { token, tokenHash } = generateBookingToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(tokenHash).toBe(hashBookingToken(token));
    expect(tokenHash).toHaveLength(64);

    expect(verifyBookingToken(token, tokenHash)).toBe(true);
    expect(verifyBookingToken(token + "a", tokenHash)).toBe(false);
    expect(verifyBookingToken("", tokenHash)).toBe(false);
    expect(verifyBookingToken(token, "badhash")).toBe(false);
  });
});
