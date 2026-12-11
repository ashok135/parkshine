import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";

export const CUSTOMER_SESSION_COOKIE = "parkshine_customer";
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CUSTOMER_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function getSecretBytes(): Uint8Array {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET environment variable must be set (minimum 16 characters)."
    );
  }
  return new TextEncoder().encode(secret);
}

/**
 * Normalizes an Indian mobile string to 10 digits (e.g., "+91 98765-43210" -> "9876543210").
 */
export function normalizeIndianMobile10(raw: string): string {
  const trimmed = raw.trim();
  const hadPlus91 = /^\+91[\s-]*/.test(trimmed);
  let digits = trimmed.replace(/\D/g, "");

  if (hadPlus91 && digits.startsWith("91")) {
    digits = digits.slice(2);
  }
  while (digits.startsWith("0") && digits.length > 1) {
    digits = digits.slice(1);
  }
  if (!hadPlus91 && digits.length >= 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
    while (digits.startsWith("0") && digits.length > 1) {
      digits = digits.slice(1);
    }
  }
  return digits.slice(0, 10);
}

export function isValidIndianMobile10(mobile10: string): boolean {
  return /^[6-9]\d{9}$/.test(mobile10);
}

export function getMobileLookupVariants(mobile10: string): string[] {
  const clean = normalizeIndianMobile10(mobile10);
  if (!clean) return [];
  return Array.from(new Set([clean, `+91${clean}`, `91${clean}`, `0${clean}`]));
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_TOKEN?.trim() && process.env.WHATSAPP_PHONE_ID?.trim()
  );
}

function signOtpPayload(mobile10: string, otp: string, expiresAt: number): string {
  const secret = getSecretBytes();
  const data = `${mobile10}:${otp}:${expiresAt}`;
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function createOtpChallenge(mobileInput: string): {
  mobile10: string;
  otp: string;
  expiresAt: number;
  challengeToken: string;
} {
  const mobile10 = normalizeIndianMobile10(mobileInput);
  if (!isValidIndianMobile10(mobile10)) {
    throw new Error("Invalid 10-digit Indian mobile number.");
  }
  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = Date.now() + OTP_TTL_MS;
  const sig = signOtpPayload(mobile10, otp, expiresAt);
  const challengeToken = `${expiresAt}.${sig}`;
  return { mobile10, otp, expiresAt, challengeToken };
}

export function verifyOtpChallenge(params: {
  mobileInput: string;
  otpInput: string;
  challengeToken: string;
}): { valid: boolean; reason?: string; mobile10: string } {
  const mobile10 = normalizeIndianMobile10(params.mobileInput);
  const otp = params.otpInput.trim();

  if (!isValidIndianMobile10(mobile10)) {
    return { valid: false, reason: "Invalid mobile number.", mobile10 };
  }
  if (!/^\d{6}$/.test(otp)) {
    return { valid: false, reason: "Enter the 6-digit OTP.", mobile10 };
  }

  const parts = params.challengeToken.trim().split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "Invalid OTP challenge.", mobile10 };
  }

  const expiresAt = Number(parts[0]);
  const providedSig = parts[1];
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return {
      valid: false,
      reason: "OTP has expired. Please request a new one.",
      mobile10,
    };
  }

  const expectedSig = signOtpPayload(mobile10, otp, expiresAt);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Incorrect OTP. Please try again.", mobile10 };
  }

  return { valid: true, mobile10 };
}

export async function signCustomerSessionToken(mobile10: string): Promise<string> {
  return new SignJWT({ mobile10, kind: "customer" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${CUSTOMER_SESSION_TTL_SECONDS}s`)
    .sign(getSecretBytes());
}

export async function verifyCustomerSessionToken(
  token: string
): Promise<{ mobile10: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (
      payload.kind === "customer" &&
      typeof payload.mobile10 === "string" &&
      isValidIndianMobile10(payload.mobile10)
    ) {
      return { mobile10: payload.mobile10 };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getCustomerSessionFromRequest(
  request: NextRequest
): Promise<{ mobile10: string } | null> {
  const token = request.cookies.get(CUSTOMER_SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifyCustomerSessionToken(token);
}

export async function getCustomerSession(): Promise<{ mobile10: string } | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(CUSTOMER_SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifyCustomerSessionToken(token);
}

export const CUSTOMER_SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: CUSTOMER_SESSION_TTL_SECONDS,
};
