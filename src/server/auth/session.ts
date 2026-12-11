import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { UserRole } from "@/server/db/prisma";

export const SESSION_COOKIE_NAME = "parkshine_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  locationId: string | null;
}

interface SessionJWTPayload extends JWTPayload {
  email: string;
  name: string;
  role: UserRole;
  locationId: string | null;
}

export class AuthError extends Error {
  readonly status: 401 | 403;
  readonly code: "UNAUTHORIZED" | "FORBIDDEN";

  constructor(status: 401 | 403, message: string) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = status === 401 ? "UNAUTHORIZED" : "FORBIDDEN";
  }
}

function getAuthSecretBytes(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET environment variable must be set and at least 16 characters long"
    );
  }
  return new TextEncoder().encode(secret);
}

function isValidUserRole(value: unknown): value is UserRole {
  return (
    value === UserRole.CUSTOMER ||
    value === UserRole.STAFF ||
    value === UserRole.ADMIN
  );
}

/**
 * Signs a JWT for the given authenticated user.
 */
export async function signSessionToken(user: SessionUser): Promise<string> {
  const secret = getAuthSecretBytes();
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role,
    locationId: user.locationId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secret);
}

/**
 * Verifies a session JWT and extracts the SessionUser, or returns null if invalid/expired.
 */
export async function verifySessionToken(
  token: string
): Promise<SessionUser | null> {
  if (!token) {
    return null;
  }

  try {
    const secret = getAuthSecretBytes();
    const { payload } = await jwtVerify<SessionJWTPayload>(token, secret, {
      algorithms: ["HS256"],
    });

    if (
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      !isValidUserRole(payload.role)
    ) {
      return null;
    }

    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
      locationId:
        typeof payload.locationId === "string" ? payload.locationId : null,
    };
  } catch {
    return null;
  }
}

export function getSessionCookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export function setSessionCookieOnResponse(
  response: NextResponse,
  token: string
): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
}

export function clearSessionCookieOnResponse(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...getSessionCookieOptions(0),
    expires: new Date(0),
  });
}

/**
 * Reads and verifies the current session user from the `parkshine_session` cookie.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

/**
 * Requires an authenticated session user; throws AuthError(401) otherwise.
 */
export async function requireAuth(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new AuthError(401, "Authentication required");
  }
  return user;
}

/**
 * Requires an authenticated session user with one of the allowed roles;
 * throws AuthError(401) if unauthenticated or AuthError(403) if role is not permitted.
 */
export async function requireRole(roles: UserRole[]): Promise<SessionUser> {
  const user = await requireAuth();
  if (!roles.includes(user.role)) {
    throw new AuthError(403, "Insufficient permissions");
  }
  return user;
}

/**
 * Converts an AuthError into a structured 401/403 JSON NextResponse.
 */
export function authErrorResponse(error: AuthError): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: error.code,
        message: error.message,
      },
    },
    { status: error.status }
  );
}
