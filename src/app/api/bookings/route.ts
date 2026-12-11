import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { sendNotification } from "@/server/notifications";
import {
  BookingCapacityError,
  BookingValidationError,
  createBooking,
} from "@/server/services/booking";
import {
  formatInrFromPaise,
  formatIstDateKey,
  formatIstDateTime,
  IST_TIMEZONE,
} from "@/server/utils/format";
import { checkRateLimit } from "@/server/utils/rate-limit";

const BOOKING_RATE_LIMIT = {
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 20,
};

const BOOKING_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const createBookingSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(100),
  mobile: z
    .string()
    .trim()
    .refine(
      (val) => {
        const digits = val.replace(/\D/g, "");
        return digits.length >= 10 && digits.length <= 15;
      },
      { message: "Please enter a valid 10-digit mobile number" }
    ),
  consent: z.literal(true, {
    error: "Customer consent is required to proceed",
  }),
  vehicleRegistration: z
    .string()
    .trim()
    .min(4, "Vehicle registration number is required")
    .max(20),
  vehicleMake: z.string().trim().max(50).optional().nullable(),
  vehicleModel: z.string().trim().max(50).optional().nullable(),
  vehicleColour: z.string().trim().max(40).optional().nullable(),
  vehicleType: z
    .enum(["HATCHBACK", "SEDAN", "SUV", "MUV", "LUXURY"])
    .optional()
    .nullable(),
  floor: z.string().trim().min(1, "Parking floor is required").max(20),
  bayNumber: z.string().trim().min(1, "Parking bay number is required").max(20),
  landmark: z.string().trim().max(140).optional().nullable(),
  serviceId: z.string().trim().min(1, "Service selection is required"),
  locationSlug: z.string().trim().min(1, "Location is required"),
  slotStartIso: z
    .string()
    .trim()
    .refine((val) => !Number.isNaN(new Date(val).getTime()), {
      message: "Valid slotStartIso timestamp is required",
    }),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "idempotencyKey must be at least 8 characters")
    .max(128),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function formatIstHHmm(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

export async function POST(request: NextRequest) {
  const clientIp = getClientIp(request);
  const ipLimit = checkRateLimit(
    "bookings:create:ip",
    clientIp,
    BOOKING_RATE_LIMIT
  );

  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many booking requests. Please try again in a few minutes.",
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(ipLimit.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      { status: 400 }
    );
  }

  const parsed = createBookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid booking details.",
        },
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const slotDate = new Date(data.slotStartIso);
  const dateStr = formatIstDateKey(slotDate);
  const slotTime = formatIstHHmm(slotDate);

  try {
    const result = await createBooking({
      locationSlug: data.locationSlug,
      serviceId: data.serviceId,
      dateStr,
      slotTime,
      customerName: data.fullName,
      customerMobile: data.mobile,
      vehicleRegistration: data.vehicleRegistration,
      vehicleMake: data.vehicleMake ?? null,
      vehicleModel: data.vehicleModel ?? null,
      vehicleColor: data.vehicleColour ?? null,
      vehicleType: data.vehicleType ?? null,
      floor: data.floor,
      bayNumber: data.bayNumber,
      notes: data.landmark ? `Landmark: ${data.landmark}` : null,
      idempotencyKey: data.idempotencyKey,
      ipAddress: clientIp,
    });

    if (!result.deduplicated) {
      let locationName = result.locationName;
      let serviceName = result.serviceName;

      if (locationName == null || serviceName == null) {
        const [location, service] = await Promise.all([
          locationName == null
            ? prisma.location.findUnique({
                where: { id: result.booking.locationId },
                select: { name: true },
              })
            : Promise.resolve(null),
          serviceName == null
            ? prisma.service.findUnique({
                where: { id: result.booking.serviceId },
                select: { name: true },
              })
            : Promise.resolve(null),
        ]);
        locationName = locationName ?? location?.name;
        serviceName = serviceName ?? service?.name;
      }

      const trackingUrl = `${request.nextUrl.origin}/booking/${result.booking.bookingCode}${
        result.accessToken
          ? `?token=${encodeURIComponent(result.accessToken)}`
          : ""
      }`;

      const scheduledAtIst = formatIstDateTime(result.booking.scheduledStart);
      const amountInr = formatInrFromPaise(result.booking.pricePaise);

      void sendNotification({
        event: "BOOKING_CONFIRMED",
        recipientPhone: data.mobile,
        customerName: data.fullName,
        bookingCode: result.booking.bookingCode,
        locationName,
        serviceName,
        scheduledAtIst,
        amountInr,
        staffName: result.assignedStaff?.name,
        trackingUrl,
      }).catch((notifyError) => {
        console.error(
          "[POST /api/bookings] Customer notification failed:",
          notifyError
        );
      });

      if (result.assignedStaff?.phone) {
        void sendNotification({
          event: "STAFF_JOB_ALERT",
          recipientPhone: result.assignedStaff.phone,
          staffName: result.assignedStaff.name,
          bookingCode: result.booking.bookingCode,
          locationName,
          serviceName,
          scheduledAtIst,
          trackingUrl: `${request.nextUrl.origin}/staff/jobs/${result.booking.id}`,
        }).catch((err) => {
          console.error("[POST /api/bookings] Staff notification failed:", err);
        });
      }

      const adminPhoneEnv = process.env.ADMIN_ALERT_PHONE?.trim();
      if (adminPhoneEnv) {
        void sendNotification({
          event: "ADMIN_BOOKING_ALERT",
          recipientPhone: adminPhoneEnv,
          bookingCode: result.booking.bookingCode,
          locationName,
          serviceName,
          scheduledAtIst,
          staffName: result.assignedStaff?.name,
          trackingUrl: `${request.nextUrl.origin}/admin/bookings/${result.booking.id}`,
        }).catch((err) => {
          console.error("[POST /api/bookings] Admin notification failed:", err);
        });
      }
    }

    const response = NextResponse.json(
      {
        data: {
          bookingCode: result.booking.bookingCode,
          accessToken: result.accessToken,
          deduplicated: result.deduplicated,
          booking: {
            id: result.booking.id,
            bookingCode: result.booking.bookingCode,
            status: result.booking.status,
            scheduledStart: result.booking.scheduledStart.toISOString(),
            scheduledEnd: result.booking.scheduledEnd.toISOString(),
            bayLabel: result.booking.bayLabel,
            pricePaise: result.booking.pricePaise,
          },
          childBookings: result.childBookings.map((child) => ({
            id: child.id,
            bookingCode: child.bookingCode,
            status: child.status,
            scheduledStart: child.scheduledStart.toISOString(),
            scheduledEnd: child.scheduledEnd.toISOString(),
          })),
        },
      },
      { status: result.deduplicated ? 200 : 201 }
    );

    if (result.accessToken) {
      response.cookies.set(
        `parkshine_booking_${result.booking.bookingCode}`,
        result.accessToken,
        {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: BOOKING_COOKIE_MAX_AGE,
        }
      );
    }

    return response;
  } catch (error) {
    if (error instanceof BookingValidationError) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: error.message,
          },
        },
        { status: 400 }
      );
    }

    if (error instanceof BookingCapacityError) {
      return NextResponse.json(
        {
          error: {
            code: "SLOT_UNAVAILABLE",
            message: error.message,
          },
        },
        { status: 409 }
      );
    }

    unstable_rethrow(error);

    if (isDatabaseUnavailableError(error)) {
      console.error("[POST /api/bookings] Database unavailable:", error);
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

    console.error("[POST /api/bookings] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to create booking. Please try again.",
        },
      },
      { status: 500 }
    );
  }
}
