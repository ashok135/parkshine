import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { UserRole, prisma } from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { verifyBookingToken } from "@/server/auth/booking-token";
import {
  getCustomerSessionFromRequest,
  normalizeIndianMobile10,
} from "@/server/auth/customer-otp";
import { getSessionUser } from "@/server/auth/session";

function extractBookingToken(
  request: NextRequest,
  bookingCode: string
): string | null {
  const queryToken = request.nextUrl.searchParams.get("token")?.trim();
  if (queryToken) {
    return queryToken;
  }

  const headerToken = request.headers.get("x-booking-token")?.trim();
  if (headerToken) {
    return headerToken;
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      return bearer;
    }
  }

  const cookieToken = request.cookies
    .get(`parkshine_booking_${bookingCode}`)
    ?.value?.trim();
  if (cookieToken) {
    return cookieToken;
  }

  return null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const normalizedCode = code.trim().toUpperCase();

    if (!normalizedCode) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Booking code is required.",
          },
        },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { bookingCode: normalizedCode },
      include: {
        location: {
          select: {
            id: true,
            name: true,
            slug: true,
            address: true,
            timezone: true,
          },
        },
        service: {
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            pricePaise: true,
            durationMinutes: true,
            isRecurringPlan: true,
            washesPerMonth: true,
          },
        },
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
        parkingBay: {
          select: {
            id: true,
            code: true,
            level: true,
            zone: true,
          },
        },
        assignment: {
          include: {
            staff: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          include: {
            changedBy: {
              select: {
                id: true,
                name: true,
                role: true,
              },
            },
          },
        },
        photos: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            type: true,
            caption: true,
            createdAt: true,
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            amountPaise: true,
            method: true,
            status: true,
            paidAt: true,
            createdAt: true,
          },
        },
        childBookings: {
          orderBy: { scheduledStart: "asc" },
          select: {
            id: true,
            bookingCode: true,
            scheduledStart: true,
            scheduledEnd: true,
            status: true,
          },
        },
        parentBooking: {
          select: {
            id: true,
            bookingCode: true,
          },
        },
      },
    });

    if (!booking) {
      return NextResponse.json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Booking not found.",
          },
        },
        { status: 404 }
      );
    }

    const rawToken = extractBookingToken(request, booking.bookingCode);
    const hasValidCustomerToken = rawToken
      ? verifyBookingToken(rawToken, booking.accessTokenHash)
      : false;

    let isAuthorized = hasValidCustomerToken;

    if (!isAuthorized) {
      const customerSession = await getCustomerSessionFromRequest(request);
      if (
        customerSession &&
        booking.customer.phone &&
        normalizeIndianMobile10(booking.customer.phone) ===
          customerSession.mobile10
      ) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      const sessionUser = await getSessionUser();
      if (sessionUser) {
        if (sessionUser.role === UserRole.ADMIN) {
          isAuthorized = true;
        } else if (
          sessionUser.role === UserRole.STAFF &&
          booking.assignment?.staffId === sessionUser.id
        ) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Valid booking access token or staff/admin authorization required.",
          },
        },
        { status: 401 }
      );
    }

    const queryTokenParam = request.nextUrl.searchParams.get("token")?.trim();

    return NextResponse.json({
      data: {
        booking: {
          id: booking.id,
          bookingCode: booking.bookingCode,
          status: booking.status,
          scheduledStart: booking.scheduledStart.toISOString(),
          scheduledEnd: booking.scheduledEnd.toISOString(),
          bayLabel: booking.bayLabel,
          pricePaise: booking.pricePaise,
          notes: booking.notes,
          cancellationReason: booking.cancellationReason,
          createdAt: booking.createdAt.toISOString(),
          updatedAt: booking.updatedAt.toISOString(),
          location: booking.location,
          service: booking.service,
          customer: {
            id: booking.customer.id,
            name: booking.customer.name,
            phone: booking.customer.phone,
          },
          vehicle: booking.vehicle,
          parkingBay: booking.parkingBay,
          assignedStaff: booking.assignment
            ? {
                id: booking.assignment.staff.id,
                name: booking.assignment.staff.name,
                assignedAt: booking.assignment.assignedAt.toISOString(),
              }
            : null,
          statusHistory: booking.statusHistory.map((entry) => ({
            id: entry.id,
            fromStatus: entry.fromStatus,
            toStatus: entry.toStatus,
            reason: entry.reason,
            createdAt: entry.createdAt.toISOString(),
            changedBy: entry.changedBy
              ? {
                  id: entry.changedBy.id,
                  name: entry.changedBy.name,
                  role: entry.changedBy.role,
                }
              : null,
          })),
          photos: booking.photos.map((photo) => ({
            id: photo.id,
            type: photo.type,
            caption: photo.caption,
            createdAt: photo.createdAt.toISOString(),
            url: `/api/photos/${photo.id}${
              queryTokenParam
                ? `?token=${encodeURIComponent(queryTokenParam)}`
                : ""
            }`,
          })),
          payments: booking.payments.map((payment) => ({
            id: payment.id,
            amountPaise: payment.amountPaise,
            method: payment.method,
            status: payment.status,
            paidAt: payment.paidAt?.toISOString() ?? null,
            createdAt: payment.createdAt.toISOString(),
          })),
          parentBooking: booking.parentBooking,
          childBookings: booking.childBookings.map((child) => ({
            id: child.id,
            bookingCode: child.bookingCode,
            scheduledStart: child.scheduledStart.toISOString(),
            scheduledEnd: child.scheduledEnd.toISOString(),
            status: child.status,
          })),
        },
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/bookings/[code]] Database unavailable:", error);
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

    console.error("[GET /api/bookings/[code]] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to load booking details.",
        },
      },
      { status: 500 }
    );
  }
}
