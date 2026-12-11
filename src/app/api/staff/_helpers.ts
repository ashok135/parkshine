import { NextResponse } from "next/server";
import { BookingStatus, PaymentStatus, PhotoType, prisma } from "@/server/db/prisma";
import {
  formatInrFromPaise,
  formatIstDateTime,
  formatIstTime,
} from "@/server/utils/format";

export const ACTIVE_STAFF_STATUSES: readonly BookingStatus[] = [
  BookingStatus.ASSIGNED,
  BookingStatus.IN_PROGRESS,
];

export const HISTORY_STAFF_STATUSES: readonly BookingStatus[] = [
  BookingStatus.AWAITING_PAYMENT,
  BookingStatus.COMPLETED,
];

export function jsonError(
  status: number,
  code: string,
  message: string
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
      },
    },
    { status }
  );
}

export const staffJobInclude = {
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
    },
  },
  vehicle: {
    select: {
      id: true,
      registrationNumber: true,
      make: true,
      model: true,
      color: true,
      vehicleType: true,
    },
  },
  location: {
    select: {
      id: true,
      name: true,
      address: true,
    },
  },
  parkingBay: {
    select: {
      id: true,
      code: true,
      level: true,
      zone: true,
    },
  },
  service: {
    select: {
      id: true,
      name: true,
      durationMinutes: true,
    },
  },
  assignment: {
    select: {
      id: true,
      staffId: true,
      assignedAt: true,
      notes: true,
    },
  },
  photos: {
    select: {
      id: true,
      type: true,
      caption: true,
      createdAt: true,
    },
    orderBy: {
      createdAt: "asc" as const,
    },
  },
  payments: {
    select: {
      id: true,
      status: true,
      method: true,
      amountPaise: true,
      paidAt: true,
    },
  },
};

export async function findStaffAssignedBooking(
  bookingId: string,
  staffId: string
) {
  const assignment = await prisma.staffAssignment.findFirst({
    where: {
      bookingId,
      staffId,
    },
    include: {
      booking: {
        include: staffJobInclude,
      },
    },
  });

  if (!assignment) {
    return null;
  }

  return assignment.booking;
}

export type StaffBookingWithRelations = NonNullable<
  Awaited<ReturnType<typeof findStaffAssignedBooking>>
>;

export function serializeStaffJobSummary(booking: StaffBookingWithRelations) {
  const beforeCount = booking.photos.filter(
    (p) => p.type === PhotoType.BEFORE
  ).length;
  const afterCount = booking.photos.filter(
    (p) => p.type === PhotoType.AFTER
  ).length;

  return {
    id: booking.id,
    bookingCode: booking.bookingCode,
    status: booking.status,
    scheduledStart: booking.scheduledStart.toISOString(),
    scheduledEnd: booking.scheduledEnd.toISOString(),
    scheduledAtIst: formatIstDateTime(booking.scheduledStart),
    scheduledTimeIst: formatIstTime(booking.scheduledStart),
    pricePaise: booking.pricePaise,
    priceFormatted: formatInrFromPaise(booking.pricePaise),
    bayLabel: booking.bayLabel,
    notes: booking.notes,
    assignedAt: booking.assignment?.assignedAt.toISOString() ?? null,
    customer: {
      name: booking.customer.name,
      mobile: booking.customer.phone,
    },
    vehicle: {
      registrationNumber: booking.vehicle.registrationNumber,
      make: booking.vehicle.make,
      model: booking.vehicle.model,
      color: booking.vehicle.color,
      vehicleType: booking.vehicle.vehicleType,
    },
    location: booking.location,
    parkingBay: booking.parkingBay,
    service: booking.service,
    photoCounts: {
      before: beforeCount,
      after: afterCount,
    },
  };
}

export function serializeStaffJobDetail(booking: StaffBookingWithRelations) {
  const hasPaidPayment = booking.payments.some(
    (p) => p.status === PaymentStatus.PAID
  );

  return {
    ...serializeStaffJobSummary(booking),
    assignmentNotes: booking.assignment?.notes ?? null,
    hasPaidPayment,
    photos: booking.photos.map((photo) => ({
      id: photo.id,
      type: photo.type,
      url: `/api/photos/${photo.id}`,
      caption: photo.caption,
      createdAt: photo.createdAt.toISOString(),
    })),
  };
}
