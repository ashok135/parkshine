import {
  Booking,
  BookingStatus,
  Payment,
  PaymentMethod,
  PaymentStatus,
  prisma,
} from "@/server/db/prisma";
import { logAudit } from "@/server/services/audit";
import { transitionBookingStatus } from "@/server/services/booking-state";

export interface RecordPaymentInput {
  bookingId: string;
  amountPaise: number;
  method: PaymentMethod;
  status?: PaymentStatus;
  providerRef?: string | null;
  recordedById?: string | null;
  notes?: string | null;
  paidAt?: Date | null;
  ipAddress?: string | null;
}

export interface RecordPaymentResult {
  payment: Payment;
  booking: Booking;
  bookingCompleted: boolean;
}

/**
 * Razorpay-ready payment gateway interface for future online checkout
 * integration.
 */
export interface PaymentGatewayAdapter {
  createOrder(params: {
    bookingId: string;
    bookingCode: string;
    amountPaise: number;
    currency: "INR";
  }): Promise<{ providerRef: string; checkoutPayload: Record<string, unknown> }>;
  verifySignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean;
}

export class PaymentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentValidationError";
  }
}

/**
 * Records a payment in the `payments` table. When `status` is `PAID` and the
 * booking is in `AWAITING_PAYMENT`, atomically transitions the booking to
 * `COMPLETED`, appends `BookingStatusHistory`, and writes an `AuditLog`.
 */
export async function recordPayment(
  input: RecordPaymentInput
): Promise<RecordPaymentResult> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new PaymentValidationError(
      "amountPaise must be a positive integer."
    );
  }

  const paymentStatus = input.status ?? PaymentStatus.PAID;

  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
    });

    if (!booking) {
      throw new PaymentValidationError(
        `Booking not found: ${input.bookingId}`
      );
    }

    if (
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.REJECTED
    ) {
      throw new PaymentValidationError(
        `Cannot record payment for a ${booking.status} booking.`
      );
    }

    const paidAt =
      paymentStatus === PaymentStatus.PAID
        ? (input.paidAt ?? new Date())
        : (input.paidAt ?? null);

    const payment = await tx.payment.create({
      data: {
        bookingId: booking.id,
        amountPaise: input.amountPaise,
        method: input.method,
        status: paymentStatus,
        providerRef: input.providerRef ?? null,
        paidAt,
        recordedById: input.recordedById ?? null,
        notes: input.notes ?? null,
      },
    });

    let updatedBooking = booking;
    let bookingCompleted = false;

    if (
      paymentStatus === PaymentStatus.PAID &&
      booking.status === BookingStatus.AWAITING_PAYMENT
    ) {
      updatedBooking = await transitionBookingStatus(
        {
          bookingId: booking.id,
          toStatus: BookingStatus.COMPLETED,
          changedById: input.recordedById ?? null,
          reason: `Payment confirmed (${input.method})`,
        },
        tx
      );
      bookingCompleted = true;
    }

    await logAudit(
      {
        actorId: input.recordedById ?? null,
        action: "PAYMENT_RECORDED",
        entityType: "PAYMENT",
        entityId: payment.id,
        metadata: {
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          amountPaise: payment.amountPaise,
          method: payment.method,
          status: payment.status,
          providerRef: payment.providerRef,
          bookingCompleted,
        },
        ipAddress: input.ipAddress ?? null,
      },
      tx
    );

    return {
      payment,
      booking: updatedBooking,
      bookingCompleted,
    };
  });
}
