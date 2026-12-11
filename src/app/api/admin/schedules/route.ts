import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { logAudit } from "@/server/services/audit";
import { invalidateLocationCache } from "@/server/services/location";
import {
  apiError,
  getClientIp,
  handleAdminApiError,
  parseJsonBody,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const hhmmRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const scheduleItemSchema = z.object({
  id: z.string().trim().min(1).optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  isOpen: z.boolean(),
  openTime: z.string().regex(hhmmRegex, "openTime must be HH:mm (24h)"),
  closeTime: z.string().regex(hhmmRegex, "closeTime must be HH:mm (24h)"),
  slotIntervalMinutes: z.number().int().min(10).max(120).optional(),
  bufferMinutes: z.number().int().min(0).max(120),
  maxConcurrentBookings: z.number().int().min(1).max(50),
});

const patchSchedulesSchema = z.union([
  z.object({
    locationId: z.string().trim().min(1),
    autoAssignStaff: z.boolean(),
  }),
  z.object({
    locationId: z.string().trim().min(1),
    schedules: z.array(scheduleItemSchema.extend({ dayOfWeek: z.number().int().min(0).max(6) })).min(1),
  }),
  scheduleItemSchema.extend({
    id: z.string().trim().min(1),
  }),
]);

export async function GET() {
  try {
    await requireAdminSession();

    const locations = await prisma.location.findMany({
      orderBy: { name: "asc" },
      include: {
        schedules: {
          orderBy: { dayOfWeek: "asc" },
        },
        parkingBays: {
          orderBy: { code: "asc" },
        },
      },
    });

    return NextResponse.json({ data: { locations } });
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

    const parsed = patchSchedulesSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid schedule payload",
        400
      );
    }

    const ipAddress = getClientIp(request);

    if ("autoAssignStaff" in parsed.data) {
      const { locationId, autoAssignStaff } = parsed.data;
      const updatedLocation = await prisma.location.update({
        where: { id: locationId },
        data: { autoAssignStaff },
        select: { id: true, name: true, autoAssignStaff: true },
      });

      await logAudit({
        actorId: admin.id,
        action: "LOCATION_AUTO_ASSIGN_UPDATED",
        entityType: "LOCATION",
        entityId: updatedLocation.id,
        metadata: { autoAssignStaff: updatedLocation.autoAssignStaff },
        ipAddress,
      });

      invalidateLocationCache();
      return NextResponse.json({ data: { location: updatedLocation } });
    }

    if ("schedules" in parsed.data) {
      const { locationId, schedules } = parsed.data;
      const location = await prisma.location.findUnique({
        where: { id: locationId },
        select: { id: true, name: true },
      });
      if (!location) {
        return apiError("NOT_FOUND", "Location not found", 404);
      }

      for (const item of schedules) {
        if (item.isOpen && item.openTime >= item.closeTime) {
          return apiError(
            "VALIDATION_ERROR",
            `Day ${item.dayOfWeek}: openTime must be earlier than closeTime`,
            400
          );
        }
      }

      const updatedSchedules = await prisma.$transaction(async (tx) => {
        const results = [];
        for (const item of schedules) {
          const upserted = await tx.locationSchedule.upsert({
            where: {
              locationId_dayOfWeek: {
                locationId,
                dayOfWeek: item.dayOfWeek,
              },
            },
            create: {
              locationId,
              dayOfWeek: item.dayOfWeek,
              isOpen: item.isOpen,
              openTime: item.openTime,
              closeTime: item.closeTime,
              slotIntervalMinutes: item.slotIntervalMinutes ?? 30,
              bufferMinutes: item.bufferMinutes,
              maxConcurrentBookings: item.maxConcurrentBookings,
            },
            update: {
              isOpen: item.isOpen,
              openTime: item.openTime,
              closeTime: item.closeTime,
              ...(item.slotIntervalMinutes !== undefined
                ? { slotIntervalMinutes: item.slotIntervalMinutes }
                : {}),
              bufferMinutes: item.bufferMinutes,
              maxConcurrentBookings: item.maxConcurrentBookings,
            },
          });
          results.push(upserted);
        }

        await logAudit(
          {
            actorId: admin.id,
            action: "LOCATION_SCHEDULES_UPDATED",
            entityType: "LOCATION",
            entityId: locationId,
            metadata: {
              locationName: location.name,
              daysUpdated: schedules.map((s) => s.dayOfWeek),
            },
            ipAddress,
          },
          tx
        );

        return results;
      });

      invalidateLocationCache();

      return NextResponse.json({ data: { schedules: updatedSchedules } });
    }

    const single = parsed.data;
    if (single.isOpen && single.openTime >= single.closeTime) {
      return apiError(
        "VALIDATION_ERROR",
        "openTime must be earlier than closeTime",
        400
      );
    }

    const existing = await prisma.locationSchedule.findUnique({
      where: { id: single.id },
    });
    if (!existing) {
      return apiError("NOT_FOUND", "Schedule not found", 404);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const schedule = await tx.locationSchedule.update({
        where: { id: existing.id },
        data: {
          isOpen: single.isOpen,
          openTime: single.openTime,
          closeTime: single.closeTime,
          ...(single.slotIntervalMinutes !== undefined
            ? { slotIntervalMinutes: single.slotIntervalMinutes }
            : {}),
          bufferMinutes: single.bufferMinutes,
          maxConcurrentBookings: single.maxConcurrentBookings,
        },
      });

      await logAudit(
        {
          actorId: admin.id,
          action: "LOCATION_SCHEDULE_UPDATED",
          entityType: "LOCATION_SCHEDULE",
          entityId: schedule.id,
          metadata: {
            locationId: schedule.locationId,
            dayOfWeek: schedule.dayOfWeek,
            isOpen: schedule.isOpen,
            openTime: schedule.openTime,
            closeTime: schedule.closeTime,
            bufferMinutes: schedule.bufferMinutes,
            maxConcurrentBookings: schedule.maxConcurrentBookings,
          },
          ipAddress,
        },
        tx
      );

      return schedule;
    });

    invalidateLocationCache();

    return NextResponse.json({ data: { schedule: updated } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
