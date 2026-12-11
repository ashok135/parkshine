import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import {
  BookingStatus,
  PaymentStatus,
  PhotoType,
  UserRole,
  prisma,
} from "@/server/db/prisma";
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
  InvalidBookingTransitionError,
  transitionBookingStatus,
} from "@/server/services/booking-state";
import { logAudit } from "@/server/services/audit";
import { sendNotification } from "@/server/notifications";
import { formatInrFromPaise, formatIstDateTime } from "@/server/utils/format";
import {
  findStaffAssignedBooking,
  jsonError,
  serializeStaffJobDetail,
} from "../../../_helpers";

const transitionSchema = z
  .object({
    action: z.enum(["START_WASH", "COMPLETE_WASH"]).optional(),
    toStatus: z
      .enum([
        BookingStatus.IN_PROGRESS,
        BookingStatus.AWAITING_PAYMENT,
        BookingStatus.COMPLETED,
      ])
      .optional(),
  })
  .refine((val) => Boolean(val.action || val.toStatus), {
    message: "Either action or toStatus must be provided.",
  });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole([UserRole.STAFF]);
    const { id } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
    }

    const parsed = transitionSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid transition request."
      );
    }

    const existingBooking = await findStaffAssignedBooking(id, user.id);
    if (!existingBooking) {
      return jsonError(404, "NOT_FOUND", "Assigned job not found.");
    }

    const requestedStart =
      parsed.data.action === "START_WASH" ||
      parsed.data.toStatus === BookingStatus.IN_PROGRESS;

    const requestedComplete =
      parsed.data.action === "COMPLETE_WASH" ||
      parsed.data.toStatus === BookingStatus.AWAITING_PAYMENT ||
      parsed.data.toStatus === BookingStatus.COMPLETED;

    let targetStatus: BookingStatus;
    let notificationEvent: "WASH_STARTED" | "WASH_COMPLETED";

    if (requestedStart) {
      if (existingBooking.status !== BookingStatus.ASSIGNED) {
        return jsonError(
          409,
          "INVALID_TRANSITION",
          `Cannot start wash from status ${existingBooking.status}.`
        );
      }
      const beforeCount = existingBooking.photos.filter(
        (p) => p.type === PhotoType.BEFORE
      ).length;
      if (beforeCount < 1) {
        return jsonError(
          400,
          "BEFORE_PHOTO_REQUIRED",
          "Please upload at least 1 BEFORE photo before starting the wash."
        );
      }
      targetStatus = BookingStatus.IN_PROGRESS;
      notificationEvent = "WASH_STARTED";
    } else if (requestedComplete) {
      if (existingBooking.status !== BookingStatus.IN_PROGRESS) {
        return jsonError(
          409,
          "INVALID_TRANSITION",
          `Cannot complete wash from status ${existingBooking.status}.`
        );
      }
      const afterCount = existingBooking.photos.filter(
        (p) => p.type === PhotoType.AFTER
      ).length;
      if (afterCount < 1) {
        return jsonError(
          400,
          "AFTER_PHOTO_REQUIRED",
          "Please upload at least 1 AFTER photo before submitting completion."
        );
      }

      const hasPaidPayment = existingBooking.payments.some(
        (p) => p.status === PaymentStatus.PAID
      );
      targetStatus = hasPaidPayment
        ? BookingStatus.COMPLETED
        : BookingStatus.AWAITING_PAYMENT;
      notificationEvent = "WASH_COMPLETED";
    } else {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        "Unsupported staff status transition."
      );
    }

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

    await prisma.$transaction(async (tx) => {
      await transitionBookingStatus(
        {
          bookingId: existingBooking.id,
          toStatus: targetStatus,
          changedById: user.id,
          reason:
            targetStatus === BookingStatus.IN_PROGRESS
              ? "Staff started wash"
              : targetStatus === BookingStatus.COMPLETED
                ? "Staff completed wash (already paid)"
                : "Staff completed wash (awaiting payment)",
        },
        tx
      );

      await logAudit(
        {
          actorId: user.id,
          action:
            notificationEvent === "WASH_STARTED"
              ? "STAFF_WASH_STARTED"
              : "STAFF_WASH_COMPLETED",
          entityType: "BOOKING",
          entityId: existingBooking.id,
          metadata: {
            bookingCode: existingBooking.bookingCode,
            fromStatus: existingBooking.status,
            toStatus: targetStatus,
          },
          ipAddress,
        },
        tx
      );
    });

    const updatedBooking = await findStaffAssignedBooking(
      existingBooking.id,
      user.id
    );

    if (existingBooking.customer.phone) {
      await sendNotification({
        event: notificationEvent,
        recipientPhone: existingBooking.customer.phone,
        customerName: existingBooking.customer.name,
        bookingCode: existingBooking.bookingCode,
        locationName: existingBooking.location.name,
        serviceName: existingBooking.service.name,
        scheduledAtIst: formatIstDateTime(existingBooking.scheduledStart),
        amountInr:
          targetStatus === BookingStatus.AWAITING_PAYMENT
            ? formatInrFromPaise(existingBooking.pricePaise)
            : undefined,
        staffName: user.name,
      }).catch((notifyErr) => {
        console.error(
          "[POST /api/staff/jobs/[id]/transition] Notification failed:",
          notifyErr
        );
      });
    }

    return NextResponse.json({
      data: {
        job: updatedBooking
          ? serializeStaffJobDetail(updatedBooking)
          : undefined,
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    if (error instanceof InvalidBookingTransitionError) {
      return jsonError(409, "INVALID_TRANSITION", error.message);
    }
    if (isDatabaseUnavailableError(error)) {
      console.error(
        "[POST /api/staff/jobs/[id]/transition] Database unavailable:",
        error
      );
      return jsonError(
        503,
        DATABASE_UNAVAILABLE_CODE,
        DATABASE_UNAVAILABLE_MESSAGE
      );
    }
    console.error(
      "[POST /api/staff/jobs/[id]/transition] Unexpected error:",
      error
    );
    return jsonError(500, "INTERNAL_ERROR", "Failed to update job status.");
  }
}
