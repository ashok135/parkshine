import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { UserRole, prisma } from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import {
  AuthError,
  authErrorResponse,
  requireRole,
} from "@/server/auth/session";
import {
  ACTIVE_STAFF_STATUSES,
  HISTORY_STAFF_STATUSES,
  serializeStaffJobSummary,
  staffJobInclude,
} from "../_helpers";

export async function GET() {
  try {
    const user = await requireRole([UserRole.STAFF]);

    const [activeAssignments, historyAssignments] = await Promise.all([
      prisma.staffAssignment.findMany({
        where: {
          staffId: user.id,
          booking: {
            status: {
              in: [...ACTIVE_STAFF_STATUSES],
            },
          },
        },
        include: {
          booking: {
            include: staffJobInclude,
          },
        },
        orderBy: {
          booking: {
            scheduledStart: "asc",
          },
        },
      }),
      prisma.staffAssignment.findMany({
        where: {
          staffId: user.id,
          booking: {
            status: {
              in: [...HISTORY_STAFF_STATUSES],
            },
          },
        },
        include: {
          booking: {
            include: staffJobInclude,
          },
        },
        orderBy: {
          booking: {
            updatedAt: "desc",
          },
        },
        take: 50,
      }),
    ]);

    const active = activeAssignments.map((a) =>
      serializeStaffJobSummary(a.booking)
    );

    const history = historyAssignments.map((a) =>
      serializeStaffJobSummary(a.booking)
    );

    return NextResponse.json({
      data: {
        active,
        history,
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/staff/jobs] Database unavailable:", error);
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
    console.error("[GET /api/staff/jobs] Unexpected error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to load staff jobs.",
        },
      },
      { status: 500 }
    );
  }
}
