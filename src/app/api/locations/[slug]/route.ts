import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { resolveActiveLocationBySlug } from "@/server/services/location";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const result = await resolveActiveLocationBySlug(slug);

    if (!result) {
      return NextResponse.json(
        {
          error: {
            code: "LOCATION_NOT_FOUND",
            message: "Location not found or currently inactive.",
          },
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      data: {
        location: {
          id: result.location.id,
          name: result.location.name,
          slug: result.location.slug,
          address: result.location.address,
          timezone: result.location.timezone,
        },
        services: result.services.map((service) => ({
          id: service.id,
          name: service.name,
          slug: service.slug,
          description: service.description,
          pricePaise: service.pricePaise,
          durationMinutes: service.durationMinutes,
          isRecurringPlan: service.isRecurringPlan,
          washesPerMonth: service.washesPerMonth,
          sortOrder: service.sortOrder,
        })),
        schedules: result.schedules.map((schedule) => ({
          dayOfWeek: schedule.dayOfWeek,
          isOpen: schedule.isOpen,
          openTime: schedule.openTime,
          closeTime: schedule.closeTime,
          slotIntervalMinutes: schedule.slotIntervalMinutes,
          bufferMinutes: schedule.bufferMinutes,
        })),
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    if (isDatabaseUnavailableError(error)) {
      console.error("[GET /api/locations/[slug]] Database unavailable:", error);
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

    console.error("[GET /api/locations/[slug]] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to load location details.",
        },
      },
      { status: 500 }
    );
  }
}
