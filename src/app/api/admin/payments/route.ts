import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  BookingStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  prisma,
} from "@/server/db/prisma";
import {
  PaymentValidationError,
  recordPayment,
} from "@/server/services/payment";
import { transitionBookingStatus } from "@/server/services/booking-state";
import { logAudit } from "@/server/services/audit";
import { sendNotification } from "@/server/notifications";
import { formatInrFromPaise, formatIstDateTime } from "@/server/utils/format";
import {
  apiError,
  getClientIp,
  getIstDayBounds,
  handleAdminApiError,
  parseJsonBody,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const createPaymentSchema = z.object({
  bookingId: z.string().trim().min(1, "bookingId is required"),
  amountPaise: z.number().int().positive("amountPaise must be a positive integer"),
  method: z.nativeEnum(PaymentMethod),
  status: z.nativeEnum(PaymentStatus).optional(),
  providerRef: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const updatePaymentSchema = z.object({
  id: z.string().trim().min(1, "Payment id is required"),
  status: z.nativeEnum(PaymentStatus).optional(),
  method: z.nativeEnum(PaymentMethod).optional(),
  providerRef: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

async function dispatchPaymentConfirmedNotification(
  bookingId: string,
  amountPaise: number
) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      bookingCode: true,
      scheduledStart: true,
      customer: { select: { name: true, phone: true } },
      location: { select: { name: true } },
      service: { select: { name: true } },
    },
  });

  if (!booking?.customer.phone) {
    return;
  }

  await sendNotification({
    event: "PAYMENT_CONFIRMED",
    recipientPhone: booking.customer.phone,
    customerName: booking.customer.name,
    bookingCode: booking.bookingCode,
    locationName: booking.location.name,
    serviceName: booking.service.name,
    scheduledAtIst: formatIstDateTime(booking.scheduledStart),
    amountInr: formatInrFromPaise(amountPaise),
  }).catch((err) => {
    console.error("[ParkShine:Notify] PAYMENT_CONFIRMED failed:", err);
  });
}

export async function GET(request: NextRequest) {
  try {
    await requireAdminSession();

    const params = request.nextUrl.searchParams;
    const statusParam = params.get("status")?.trim();
    const methodParam = params.get("method")?.trim();
    const dateParam = params.get("date")?.trim();
    const searchParam = params.get("search")?.trim();

    const where: Prisma.PaymentWhereInput = {};

    if (statusParam && statusParam !== "ALL") {
      if (!Object.values(PaymentStatus).includes(statusParam as PaymentStatus)) {
        return apiError("INVALID_STATUS", "Invalid payment status filter", 400);
      }
      where.status = statusParam as PaymentStatus;
    }

    if (methodParam && methodParam !== "ALL") {
      if (!Object.values(PaymentMethod).includes(methodParam as PaymentMethod)) {
        return apiError("INVALID_METHOD", "Invalid payment method filter", 400);
      }
      where.method = methodParam as PaymentMethod;
    }

    if (dateParam) {
      try {
        const { start, end } = getIstDayBounds(dateParam);
        where.createdAt = { gte: start, lte: end };
      } catch {
        return apiError(
          "INVALID_DATE",
          "date query parameter must be in YYYY-MM-DD format",
          400
        );
      }
    }

    if (searchParam) {
      where.OR = [
        { providerRef: { contains: searchParam, mode: "insensitive" } },
        {
          booking: {
            bookingCode: { contains: searchParam, mode: "insensitive" },
          },
        },
        {
          booking: {
            customer: { name: { contains: searchParam, mode: "insensitive" } },
          },
        },
        {
          booking: {
            customer: { phone: { contains: searchParam, mode: "insensitive" } },
          },
        },
      ];
    }

    const [payments, paidAggByMethod, pendingCount] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        take: 150,
        include: {
          booking: {
            select: {
              id: true,
              bookingCode: true,
              status: true,
              pricePaise: true,
              scheduledStart: true,
              bayLabel: true,
              customer: { select: { id: true, name: true, phone: true } },
              service: { select: { id: true, name: true } },
              vehicle: { select: { registrationNumber: true } },
            },
          },
        },
      }),
      prisma.payment.groupBy({
        by: ["method"],
        where: { status: PaymentStatus.PAID },
        _sum: { amountPaise: true },
        _count: { _all: true },
      }),
      prisma.payment.count({
        where: { status: PaymentStatus.PENDING },
      }),
    ]);

    const methodTotals: Record<string, number> = {
      UPI: 0,
      CASH: 0,
      RAZORPAY: 0,
    };
    let totalPaidPaise = 0;

    for (const row of paidAggByMethod) {
      const sum = row._sum.amountPaise ?? 0;
      methodTotals[row.method] = sum;
      totalPaidPaise += sum;
    }

    return NextResponse.json({
      data: {
        payments,
        summary: {
          totalPaidPaise,
          upiPaidPaise: methodTotals.UPI,
          cashPaidPaise: methodTotals.CASH,
          razorpayPaidPaise: methodTotals.RAZORPAY,
          pendingCount,
        },
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminSession();
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = createPaymentSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid payment payload",
        400
      );
    }

    const input = parsed.data;
    const ipAddress = getClientIp(request);

    try {
      const result = await recordPayment({
        bookingId: input.bookingId,
        amountPaise: input.amountPaise,
        method: input.method,
        status: input.status ?? PaymentStatus.PAID,
        providerRef: input.providerRef ?? null,
        recordedById: admin.id,
        notes: input.notes ?? null,
        ipAddress,
      });

      if (result.payment.status === PaymentStatus.PAID) {
        await dispatchPaymentConfirmedNotification(
          result.booking.id,
          result.payment.amountPaise
        );
      }

      return NextResponse.json({ data: result }, { status: 201 });
    } catch (err) {
      if (err instanceof PaymentValidationError) {
        return apiError("PAYMENT_VALIDATION_ERROR", err.message, 400);
      }
      throw err;
    }
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireAdminSession();
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = updatePaymentSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid payment update payload",
        400
      );
    }

    const input = parsed.data;
    const existing = await prisma.payment.findUnique({
      where: { id: input.id },
      include: { booking: true },
    });

    if (!existing) {
      return apiError("NOT_FOUND", "Payment not found", 404);
    }

    const ipAddress = getClientIp(request);
    const transitioningToPaid =
      input.status === PaymentStatus.PAID &&
      existing.status !== PaymentStatus.PAID;

    const result = await prisma.$transaction(async (tx) => {
      const updatedPayment = await tx.payment.update({
        where: { id: existing.id },
        data: {
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.method !== undefined ? { method: input.method } : {}),
          ...(input.providerRef !== undefined
            ? { providerRef: input.providerRef }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(transitioningToPaid && !existing.paidAt
            ? { paidAt: new Date() }
            : {}),
        },
      });

      let updatedBooking = existing.booking;
      let bookingCompleted = false;

      if (
        updatedPayment.status === PaymentStatus.PAID &&
        existing.booking.status === BookingStatus.AWAITING_PAYMENT
      ) {
        updatedBooking = await transitionBookingStatus(
          {
            bookingId: existing.bookingId,
            toStatus: BookingStatus.COMPLETED,
            changedById: admin.id,
            reason: `Payment confirmed (${updatedPayment.method})`,
          },
          tx
        );
        bookingCompleted = true;
      }

      await logAudit(
        {
          actorId: admin.id,
          action: "PAYMENT_UPDATED",
          entityType: "PAYMENT",
          entityId: updatedPayment.id,
          metadata: {
            bookingId: existing.bookingId,
            bookingCode: existing.booking.bookingCode,
            fromStatus: existing.status,
            toStatus: updatedPayment.status,
            method: updatedPayment.method,
            bookingCompleted,
          },
          ipAddress,
        },
        tx
      );

      return {
        payment: updatedPayment,
        booking: updatedBooking,
        bookingCompleted,
      };
    });

    if (transitioningToPaid) {
      await dispatchPaymentConfirmedNotification(
        result.booking.id,
        result.payment.amountPaise
      );
    }

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
