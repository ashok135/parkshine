import { describe, expect, it, vi, beforeEach } from "vitest";
import { BookingStatus } from "../src/generated/prisma/enums";

const { mockBookingFindUnique, mockBookingUpdate, mockHistoryCreate } =
  vi.hoisted(() => ({
    mockBookingFindUnique: vi.fn(),
    mockBookingUpdate: vi.fn(),
    mockHistoryCreate: vi.fn(),
  }));

vi.mock("@/server/db/prisma", async () => {
  const enums = await import("../src/generated/prisma/enums");
  const mockTx = {
    booking: {
      findUnique: mockBookingFindUnique,
      update: mockBookingUpdate,
    },
    bookingStatusHistory: {
      create: mockHistoryCreate,
    },
  };
  return {
    ...enums,
    prisma: {
      ...mockTx,
      $transaction: vi.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) =>
        fn(mockTx)
      ),
    },
  };
});

import {
  canTransitionBookingStatus,
  InvalidBookingTransitionError,
  transitionBookingStatus,
  VALID_BOOKING_TRANSITIONS,
} from "@/server/services/booking-state";

describe("booking status state machine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows valid transitions across all 8 statuses", () => {
    expect(
      canTransitionBookingStatus(BookingStatus.PENDING, BookingStatus.CONFIRMED)
    ).toBe(true);
    expect(
      canTransitionBookingStatus(BookingStatus.CONFIRMED, BookingStatus.ASSIGNED)
    ).toBe(true);
    expect(
      canTransitionBookingStatus(
        BookingStatus.ASSIGNED,
        BookingStatus.IN_PROGRESS
      )
    ).toBe(true);
    expect(
      canTransitionBookingStatus(
        BookingStatus.IN_PROGRESS,
        BookingStatus.AWAITING_PAYMENT
      )
    ).toBe(true);
    expect(
      canTransitionBookingStatus(
        BookingStatus.IN_PROGRESS,
        BookingStatus.COMPLETED
      )
    ).toBe(true);
    expect(
      canTransitionBookingStatus(
        BookingStatus.AWAITING_PAYMENT,
        BookingStatus.COMPLETED
      )
    ).toBe(true);
  });

  it("blocks invalid and terminal transitions", () => {
    expect(
      canTransitionBookingStatus(BookingStatus.PENDING, BookingStatus.COMPLETED)
    ).toBe(false);
    expect(
      canTransitionBookingStatus(
        BookingStatus.CONFIRMED,
        BookingStatus.IN_PROGRESS
      )
    ).toBe(false);

    for (const terminal of [
      BookingStatus.COMPLETED,
      BookingStatus.CANCELLED,
      BookingStatus.REJECTED,
    ]) {
      expect(VALID_BOOKING_TRANSITIONS[terminal]).toEqual([]);
      for (const target of Object.values(BookingStatus)) {
        expect(canTransitionBookingStatus(terminal, target)).toBe(false);
      }
    }
  });

  it("transitionBookingStatus updates booking and writes BookingStatusHistory", async () => {
    mockBookingFindUnique.mockResolvedValue({
      id: "bkg_1",
      status: BookingStatus.CONFIRMED,
    });
    mockBookingUpdate.mockResolvedValue({
      id: "bkg_1",
      status: BookingStatus.ASSIGNED,
    });
    mockHistoryCreate.mockResolvedValue({ id: "hist_1" });

    const updated = await transitionBookingStatus({
      bookingId: "bkg_1",
      toStatus: BookingStatus.ASSIGNED,
      changedById: "admin_1",
      reason: "Assigned to Ramesh",
    });

    expect(updated.status).toBe(BookingStatus.ASSIGNED);
    expect(mockHistoryCreate).toHaveBeenCalledWith({
      data: {
        bookingId: "bkg_1",
        fromStatus: BookingStatus.CONFIRMED,
        toStatus: BookingStatus.ASSIGNED,
        changedById: "admin_1",
        reason: "Assigned to Ramesh",
      },
    });
  });

  it("transitionBookingStatus throws InvalidBookingTransitionError on invalid move", async () => {
    mockBookingFindUnique.mockResolvedValue({
      id: "bkg_2",
      status: BookingStatus.COMPLETED,
    });

    await expect(
      transitionBookingStatus({
        bookingId: "bkg_2",
        toStatus: BookingStatus.CANCELLED,
      })
    ).rejects.toBeInstanceOf(InvalidBookingTransitionError);
    expect(mockBookingUpdate).not.toHaveBeenCalled();
  });
});
