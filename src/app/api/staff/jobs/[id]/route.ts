import { NextResponse } from "next/server";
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
} from "@/server/auth/session";
import {
  findStaffAssignedBooking,
  jsonError,
  serializeStaffJobDetail,
} from "../../_helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole([UserRole.STAFF]);
    const { id } = await context.params;

    const booking = await findStaffAssignedBooking(id, user.id);
    if (!booking) {
      return jsonError(404, "NOT_FOUND", "Assigned job not found.");
    }

    return NextResponse.json({
      data: {
        job: serializeStaffJobDetail(booking),
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/staff/jobs/[id]] Database unavailable:", error);
      return jsonError(
        503,
        DATABASE_UNAVAILABLE_CODE,
        DATABASE_UNAVAILABLE_MESSAGE
      );
    }
    console.error("[GET /api/staff/jobs/[id]] Unexpected error:", error);
    return jsonError(500, "INTERNAL_ERROR", "Failed to load job details.");
  }
}
