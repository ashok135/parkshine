import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { getAvailableSlots } from "@/server/services/availability";

const availabilityQuerySchema = z.object({
  locationSlug: z.string().trim().min(1, "locationSlug is required"),
  serviceId: z.string().trim().min(1, "serviceId is required"),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be in YYYY-MM-DD format"),
});

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const parsed = availabilityQuerySchema.safeParse({
    locationSlug: searchParams.get("locationSlug") ?? "",
    serviceId: searchParams.get("serviceId") ?? "",
    date: searchParams.get("date") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid query parameters",
        },
      },
      { status: 400 }
    );
  }

  try {
    const availability = await getAvailableSlots(
      parsed.data.locationSlug,
      parsed.data.serviceId,
      parsed.data.date
    );

    return NextResponse.json({
      data: {
        date: availability.date,
        timezone: availability.timezone,
        isOpen: availability.isOpen,
        effectiveCapacity: availability.effectiveCapacity,
        activeStaffCount: availability.activeStaffCount,
        bufferMinutes: availability.bufferMinutes,
        reason: availability.reason ?? null,
        slots: availability.slots.map((slot) => ({
          startTime: slot.startTime,
          endTime: slot.endTime,
          label: slot.label,
          scheduledStart: slot.scheduledStart.toISOString(),
          scheduledEnd: slot.scheduledEnd.toISOString(),
          bookedCount: slot.bookedCount,
          remainingCapacity: slot.remainingCapacity,
          available: slot.available,
        })),
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/availability] Database unavailable:", error);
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

    const message =
      error instanceof Error ? error.message : "Failed to fetch availability.";

    if (
      message.includes("not found") ||
      message.includes("Active location") ||
      message.includes("Active service")
    ) {
      return NextResponse.json(
        {
          error: {
            code: "NOT_FOUND",
            message,
          },
        },
        { status: 404 }
      );
    }

    if (message.includes("Invalid date")) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message,
          },
        },
        { status: 400 }
      );
    }

    console.error("[GET /api/availability] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to check slot availability.",
        },
      },
      { status: 500 }
    );
  }
}
