import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BookingStatus, UserRole, prisma } from "@/server/db/prisma";
import { transitionBookingStatus } from "@/server/services/booking-state";
import { logAudit } from "@/server/services/audit";
import { sendNotification } from "@/server/notifications";
import { formatIstDateTime } from "@/server/utils/format";
import {
  apiError,
  getClientIp,
  handleAdminApiError,
  parseJsonBody,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const assignSchema = z.object({
  staffId: z.string().trim().min(1, "staffId is required"),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function POST(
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

    const parsed = assignSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid assignment payload",
        400
      );
    }

    const [booking, staff] = await Promise.all([
      prisma.booking.findUnique({
        where: { id },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          location: { select: { id: true, name: true } },
          service: { select: { id: true, name: true } },
          assignment: { select: { id: true, staffId: true } },
        },
      }),
      prisma.user.findUnique({
        where: { id: parsed.data.staffId },
        select: { id: true, name: true, role: true, isActive: true },
      }),
    ]);

    if (!booking) {
      return apiError("NOT_FOUND", "Booking not found", 404);
    }

    if (
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.REJECTED ||
      booking.status === BookingStatus.COMPLETED
    ) {
      return apiError(
        "INVALID_BOOKING_STATE",
        `Cannot assign staff to a ${booking.status} booking`,
        409
      );
    }

    if (!staff || staff.role !== UserRole.STAFF || !staff.isActive) {
      return apiError(
        "INVALID_STAFF",
        "Selected user must be an active STAFF member",
        400
      );
    }

    const ipAddress = getClientIp(request);
    const previousStaffId = booking.assignment?.staffId ?? null;

    const result = await prisma.$transaction(async (tx) => {
      // StaffAssignment has @unique on bookingId; remove any prior assignment before creating/upserting
      const assignment = await tx.staffAssignment.upsert({
        where: { bookingId: booking.id },
        create: {
          bookingId: booking.id,
          staffId: staff.id,
          assignedById: admin.id,
          assignedAt: new Date(),
          notes: parsed.data.notes ?? null,
        },
        update: {
          staffId: staff.id,
          assignedById: admin.id,
          assignedAt: new Date(),
          notes: parsed.data.notes ?? null,
        },
        include: {
          staff: {
            select: { id: true, name: true, phone: true, email: true },
          },
        },
      });

      let updatedBookingStatus = booking.status;
      if (booking.status === BookingStatus.CONFIRMED) {
        const transitioned = await transitionBookingStatus(
          {
            bookingId: booking.id,
            toStatus: BookingStatus.ASSIGNED,
            changedById: admin.id,
            reason: `Assigned to ${staff.name}`,
          },
          tx
        );
        updatedBookingStatus = transitioned.status;
      }

      await logAudit(
        {
          actorId: admin.id,
          action: "BOOKING_STAFF_ASSIGNED",
          entityType: "BOOKING",
          entityId: booking.id,
          metadata: {
            bookingCode: booking.bookingCode,
            staffId: staff.id,
            staffName: staff.name,
            previousStaffId,
            notes: parsed.data.notes ?? null,
          },
          ipAddress,
        },
        tx
      );

      return { assignment, status: updatedBookingStatus };
    });

    if (booking.customer.phone) {
      sendNotification({
        event: "BOOKING_ASSIGNED",
        recipientPhone: booking.customer.phone,
        customerName: booking.customer.name,
        bookingCode: booking.bookingCode,
        locationName: booking.location.name,
        serviceName: booking.service.name,
        scheduledAtIst: formatIstDateTime(booking.scheduledStart),
        staffName: staff.name,
      }).catch((err) => {
        console.error("[ParkShine:Notify] BOOKING_ASSIGNED failed:", err);
      });
    }

    return NextResponse.json({
      data: {
        assignment: result.assignment,
        bookingStatus: result.status,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
