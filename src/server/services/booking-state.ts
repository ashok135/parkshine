import {
  Booking,
  BookingStatus,
  Prisma,
  prisma,
} from "@/server/db/prisma";

export const VALID_BOOKING_TRANSITIONS: Record<
  BookingStatus,
  readonly BookingStatus[]
> = {
  [BookingStatus.PENDING]: [
    BookingStatus.CONFIRMED,
    BookingStatus.CANCELLED,
    BookingStatus.REJECTED,
  ],
  [BookingStatus.CONFIRMED]: [
    BookingStatus.ASSIGNED,
    BookingStatus.CANCELLED,
    BookingStatus.REJECTED,
  ],
  [BookingStatus.ASSIGNED]: [
    BookingStatus.IN_PROGRESS,
    BookingStatus.CANCELLED,
    BookingStatus.REJECTED,
  ],
  [BookingStatus.IN_PROGRESS]: [
    BookingStatus.AWAITING_PAYMENT,
    BookingStatus.COMPLETED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.AWAITING_PAYMENT]: [
    BookingStatus.COMPLETED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.COMPLETED]: [],
  [BookingStatus.CANCELLED]: [],
  [BookingStatus.REJECTED]: [],
};

export class InvalidBookingTransitionError extends Error {
  public readonly fromStatus: BookingStatus;
  public readonly toStatus: BookingStatus;

  constructor(fromStatus: BookingStatus, toStatus: BookingStatus) {
    super(
      `Invalid booking status transition from ${fromStatus} to ${toStatus}`
    );
    this.name = "InvalidBookingTransitionError";
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
  }
}

export function canTransitionBookingStatus(
  fromStatus: BookingStatus,
  toStatus: BookingStatus
): boolean {
  return VALID_BOOKING_TRANSITIONS[fromStatus].includes(toStatus);
}

export interface TransitionBookingStatusInput {
  bookingId: string;
  toStatus: BookingStatus;
  changedById?: string | null;
  reason?: string | null;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Atomically validates and transitions a booking's status and appends a
 * BookingStatusHistory record. Uses the provided transaction client or starts
 * a new transaction.
 */
export async function transitionBookingStatus(
  input: TransitionBookingStatusInput,
  tx?: DbClient
): Promise<Booking> {
  const execute = async (client: Prisma.TransactionClient): Promise<Booking> => {
    const booking = await client.booking.findUnique({
      where: { id: input.bookingId },
    });

    if (!booking) {
      throw new Error(`Booking not found: ${input.bookingId}`);
    }

    if (!canTransitionBookingStatus(booking.status, input.toStatus)) {
      throw new InvalidBookingTransitionError(booking.status, input.toStatus);
    }

    const isTerminalCancelOrReject =
      input.toStatus === BookingStatus.CANCELLED ||
      input.toStatus === BookingStatus.REJECTED;

    const updated = await client.booking.update({
      where: { id: booking.id },
      data: {
        status: input.toStatus,
        ...(isTerminalCancelOrReject && input.reason
          ? { cancellationReason: input.reason }
          : {}),
      },
    });

    await client.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: input.toStatus,
        changedById: input.changedById ?? null,
        reason: input.reason ?? null,
      },
    });

    return updated;
  };

  if (tx) {
    return execute(tx as Prisma.TransactionClient);
  }

  return prisma.$transaction(execute);
}
