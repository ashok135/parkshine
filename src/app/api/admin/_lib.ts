import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { UserRole } from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import {
  AuthError,
  authErrorResponse,
  requireRole,
  type SessionUser,
} from "@/server/auth/session";
import { formatIstDateKey } from "@/server/utils/format";

export async function requireAdminSession(): Promise<SessionUser> {
  return requireRole([UserRole.ADMIN]);
}

export function handleAdminApiError(error: unknown): NextResponse {
  unstable_rethrow(error);

  if (error instanceof AuthError) {
    return authErrorResponse(error);
  }

  if (isDatabaseUnavailableError(error)) {
    console.error("[ParkShine:AdminAPI] Database unavailable:", error);
    return apiError(
      DATABASE_UNAVAILABLE_CODE,
      DATABASE_UNAVAILABLE_MESSAGE,
      503
    );
  }

  console.error("[ParkShine:AdminAPI]", error);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred",
      },
    },
    { status: 500 }
  );
}

export function apiError(
  code: string,
  message: string,
  status: number
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
      },
    },
    { status }
  );
}

export async function parseJsonBody(
  request: NextRequest
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: apiError("INVALID_JSON", "Request body must be valid JSON", 400),
    };
  }
}

export function getClientIp(request: NextRequest): string | null {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}

/**
 * Returns UTC Date bounds for an IST (Asia/Kolkata) calendar day (`YYYY-MM-DD`).
 * Defaults to today's IST date when `dateKey` is omitted.
 */
export function getIstDayBounds(dateKey?: string): {
  dateKey: string;
  start: Date;
  end: Date;
} {
  const resolvedKey = dateKey ?? formatIstDateKey(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(resolvedKey)) {
    throw new Error(`Invalid date format: ${resolvedKey}. Expected YYYY-MM-DD.`);
  }

  const start = new Date(`${resolvedKey}T00:00:00.000+05:30`);
  const end = new Date(`${resolvedKey}T23:59:59.999+05:30`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error(`Invalid date value: ${resolvedKey}`);
  }

  return { dateKey: resolvedKey, start, end };
}
