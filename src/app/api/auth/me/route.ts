import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { prisma } from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { getSessionUser } from "@/server/auth/session";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required",
          },
        },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        locationId: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required",
          },
        },
        { status: 401 }
      );
    }

    return NextResponse.json({
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          locationId: user.locationId,
        },
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/auth/me] Database unavailable:", error);
      return NextResponse.json(
        {
          error: {
            code: DATABASE_UNAVAILABLE_CODE,
            message: DATABASE_UNAVAILABLE_MESSAGE,
          },
        },
        { status: 503 }
      );
    }

    console.error("[GET /api/auth/me] Unexpected error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to verify session.",
        },
      },
      { status: 500 }
    );
  }
}
