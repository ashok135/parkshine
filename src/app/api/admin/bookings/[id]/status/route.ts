import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BookingStatus, prisma } from "@/server/db/prisma";
import {
  InvalidBookingTransitionError,
  transitionBookingStatus,
} from "@/server/services/booking-state";
import { logAudit } from "@/server/services/audit";
import {
  apiError,
  getClientIp,
  handleAdminApiError,
  parseJsonBody,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const statusSchema = z.object({
  status: z.nativeEnum(BookingStatus),
  reason: z.string().trim().max(500).optional().nullable(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdminSession();
    const { id } = await context.params;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = statusSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid status payload",
        400
      );
    }

    const existing = await prisma.booking.findUnique({
      where: { id },
      select: { id: true, status: true, bookingCode: true },
    });

    if (!existing) {
      return apiError("NOT_FOUND", "Booking not found", 404);
    }

    const ipAddress = getClientIp(request);

    try {
      const updatedBooking = await prisma.$transaction(async (tx) => {
        const updated = await transitionBookingStatus(
          {
            bookingId: existing.id,
            toStatus: parsed.data.status,
            changedById: admin.id,
            reason: parsed.data.reason ?? null,
          },
          tx
        );

        await logAudit(
          {
            actorId: admin.id,
            action: "BOOKING_STATUS_UPDATED",
            entityType: "BOOKING",
            entityId: existing.id,
            metadata: {
              bookingCode: existing.bookingCode,
              fromStatus: existing.status,
              toStatus: parsed.data.status,
              reason: parsed.data.reason ?? null,
            },
            ipAddress,
          },
          tx
        );

        return updated;
      });

      return NextResponse.json({ data: { booking: updatedBooking } });
    } catch (err) {
      if (err instanceof InvalidBookingTransitionError) {
        return apiError("INVALID_TRANSITION", err.message, 409);
      }
      throw err;
    }
  } catch (error) {
    return handleAdminApiError(error);
  }
}
