import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { UserRole, prisma } from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { getSessionUser } from "@/server/auth/session";
import { verifyBookingToken } from "@/server/auth/booking-token";
import {
  getCustomerSessionFromRequest,
  normalizeIndianMobile10,
} from "@/server/auth/customer-otp";
import {
  StorageNotFoundError,
  StorageValidationError,
  readPrivatePhoto,
} from "@/server/storage";

function extractCustomerToken(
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

  const cookieToken =
    request.cookies.get(`parkshine_booking_${bookingCode}`)?.value?.trim() ||
    request.cookies.get("parkshine_booking_token")?.value?.trim() ||
    request.cookies.get("booking_token")?.value?.trim();
  if (cookieToken) {
    return cookieToken;
  }

  return null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ photoId: string }> }
) {
  try {
    const { photoId } = await context.params;

    const photo = await prisma.bookingPhoto.findUnique({
      where: { id: photoId },
      select: {
        id: true,
        url: true,
        booking: {
          select: {
            id: true,
            bookingCode: true,
            accessTokenHash: true,
            customer: {
              select: {
                phone: true,
              },
            },
            assignment: {
              select: {
                staffId: true,
              },
            },
          },
        },
      },
    });

    if (!photo) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Photo not found." } },
        { status: 404 }
      );
    }

    const sessionUser = await getSessionUser();
    let authorized = false;

    if (sessionUser?.role === UserRole.ADMIN) {
      authorized = true;
    } else if (
      sessionUser?.role === UserRole.STAFF &&
      photo.booking.assignment?.staffId === sessionUser.id
    ) {
      authorized = true;
    }

    if (!authorized) {
      const token = extractCustomerToken(request, photo.booking.bookingCode);
      if (token && verifyBookingToken(token, photo.booking.accessTokenHash)) {
        authorized = true;
      }
    }

    if (!authorized) {
      const customerSession = await getCustomerSessionFromRequest(request);
      if (
        customerSession &&
        photo.booking.customer?.phone &&
        normalizeIndianMobile10(photo.booking.customer.phone) ===
          customerSession.mobile10
      ) {
        authorized = true;
      }
    }

    if (!authorized) {
      return NextResponse.json(
        {
          error: {
            code: sessionUser ? "FORBIDDEN" : "UNAUTHORIZED",
            message: sessionUser
              ? "You do not have permission to view this photo."
              : "Authentication or valid booking token required.",
          },
        },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const file = await readPrivatePhoto(photo.url);

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(file.sizeBytes),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof StorageNotFoundError) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Photo file not found." } },
        { status: 404 }
      );
    }
    if (error instanceof StorageValidationError) {
      return NextResponse.json(
        { error: { code: "INVALID_PHOTO", message: error.message } },
        { status: 400 }
      );
    }
    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/photos/[photoId]] Database unavailable:", error);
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
    console.error("[GET /api/photos/[photoId]] Unexpected error:", error);
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to read photo." } },
      { status: 500 }
    );
  }
}
