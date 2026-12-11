import {
  BookingStatus,
  Prisma,
  UserRole,
  prisma,
} from "@/server/db/prisma";
import { formatIstTime, IST_TIMEZONE } from "@/server/utils/format";

export interface TimeSlot {
  startTime: string; // "HH:mm" in Asia/Kolkata
  endTime: string; // "HH:mm" in Asia/Kolkata
  label: string; // e.g. "09:30 AM"
  scheduledStart: Date;
  scheduledEnd: Date;
  bufferEnd: Date;
  bookedCount: number;
  remainingCapacity: number;
  available: boolean;
}

export interface AvailabilityResult {
  date: string;
  timezone: string;
  isOpen: boolean;
  effectiveCapacity: number;
  activeStaffCount: number;
  bufferMinutes: number;
  slots: TimeSlot[];
  reason?: string;
}

const DATE_STR_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_REGEX = /^(\d{2}):(\d{2})$/;

export function parseIstDateTime(dateStr: string, timeHHmm: string): Date {
  if (!DATE_STR_REGEX.test(dateStr)) {
    throw new Error(`Invalid date string "${dateStr}". Expected YYYY-MM-DD.`);
  }
  if (!TIME_HHMM_REGEX.test(timeHHmm)) {
    throw new Error(`Invalid time string "${timeHHmm}". Expected HH:mm.`);
  }
  const parsed = new Date(`${dateStr}T${timeHHmm}:00+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid IST date/time: ${dateStr} ${timeHHmm}`);
  }
  return parsed;
}

export function getIstDayOfWeek(dateStr: string): number {
  const midday = parseIstDateTime(dateStr, "12:00");
  // At 12:00 IST (+05:30), UTC time is 06:30 on the exact same calendar date.
  return midday.getUTCDay();
}

export function addDaysToIstDateStr(dateStr: string, days: number): string {
  const midday = parseIstDateTime(dateStr, "12:00");
  midday.setUTCDate(midday.getUTCDate() + days);
  const year = midday.getUTCFullYear();
  const month = String(midday.getUTCMonth() + 1).padStart(2, "0");
  const day = String(midday.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseMinutesSinceMidnight(timeHHmm: string): number {
  const match = TIME_HHMM_REGEX.exec(timeHHmm);
  if (!match) {
    throw new Error(`Invalid HH:mm time: ${timeHHmm}`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatMinutesAsHHmm(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Checks how many non-cancelled/non-rejected bookings overlap with
 * [scheduledStart, scheduledStart + durationMinutes + bufferMinutes) at a location.
 */
export async function countOverlappingBookings(
  params: {
    locationId: string;
    scheduledStart: Date;
    bufferEnd: Date;
    bufferMinutes: number;
  },
  tx?: DbClient
): Promise<number> {
  const client = tx ?? prisma;
  const { locationId, scheduledStart, bufferEnd, bufferMinutes } = params;

  // Widen the DB query window by bufferMinutes before scheduledStart so we catch
  // any earlier booking whose [b.scheduledStart, b.scheduledEnd + bufferMinutes)
  // extends past scheduledStart.
  const searchWindowStart = new Date(
    scheduledStart.getTime() - bufferMinutes * 60_000
  );

  const candidates = await client.booking.findMany({
    where: {
      locationId,
      status: {
        notIn: [BookingStatus.CANCELLED, BookingStatus.REJECTED],
      },
      scheduledStart: { lt: bufferEnd },
      scheduledEnd: { gt: searchWindowStart },
    },
    select: {
      id: true,
      scheduledStart: true,
      scheduledEnd: true,
    },
  });

  const bufferMs = bufferMinutes * 60_000;
  let overlapCount = 0;
  for (const booking of candidates) {
    const existingBufferEnd = new Date(booking.scheduledEnd.getTime() + bufferMs);
    if (booking.scheduledStart < bufferEnd && existingBufferEnd > scheduledStart) {
      overlapCount += 1;
    }
  }

  return overlapCount;
}

/**
 * Computes available booking slots for a given location slug, service ID, and
 * YYYY-MM-DD date in Asia/Kolkata timezone.
 */
export async function getAvailableSlots(
  locationSlug: string,
  serviceId: string,
  dateStr: string,
  options?: { now?: Date }
): Promise<AvailabilityResult> {
  if (!DATE_STR_REGEX.test(dateStr)) {
    throw new Error(`Invalid dateStr "${dateStr}". Expected YYYY-MM-DD.`);
  }

  const location = await prisma.location.findFirst({
    where: {
      slug: locationSlug.trim().toLowerCase(),
      isActive: true,
    },
    include: {
      schedules: true,
    },
  });

  if (!location) {
    throw new Error(`Active location not found for slug "${locationSlug}"`);
  }

  const dayOfWeek = getIstDayOfWeek(dateStr);
  const schedule = location.schedules.find((s) => s.dayOfWeek === dayOfWeek);

  if (!schedule || !schedule.isOpen) {
    return {
      date: dateStr,
      timezone: location.timezone || IST_TIMEZONE,
      isOpen: false,
      effectiveCapacity: 0,
      activeStaffCount: 0,
      bufferMinutes: schedule?.bufferMinutes ?? 0,
      slots: [],
      reason: "Location is closed on this day",
    };
  }

  const openMinutes = parseMinutesSinceMidnight(schedule.openTime);
  const closeMinutes = parseMinutesSinceMidnight(schedule.closeTime);
  const dayStart = parseIstDateTime(dateStr, schedule.openTime);
  const dayEnd = parseIstDateTime(dateStr, schedule.closeTime);
  const bufferMs = schedule.bufferMinutes * 60_000;

  const [service, activeStaffCount, existingBookings] = await Promise.all([
    prisma.service.findFirst({
      where: {
        id: serviceId,
        organizationId: location.organizationId,
        isActive: true,
      },
    }),
    prisma.user.count({
      where: {
        locationId: location.id,
        role: UserRole.STAFF,
        isActive: true,
      },
    }),
    prisma.booking.findMany({
      where: {
        locationId: location.id,
        status: {
          notIn: [BookingStatus.CANCELLED, BookingStatus.REJECTED],
        },
        scheduledStart: { lt: dayEnd },
        scheduledEnd: { gt: new Date(dayStart.getTime() - bufferMs) },
      },
      select: {
        scheduledStart: true,
        scheduledEnd: true,
      },
    }),
  ]);

  if (!service) {
    throw new Error(`Active service "${serviceId}" not found for location`);
  }

  const effectiveCapacity = Math.min(
    schedule.maxConcurrentBookings,
    activeStaffCount
  );

  const now = options?.now ?? new Date();
  const slots: TimeSlot[] = [];

  for (
    let startMin = openMinutes;
    startMin + service.durationMinutes <= closeMinutes;
    startMin += schedule.slotIntervalMinutes
  ) {
    const endMin = startMin + service.durationMinutes;
    const startTime = formatMinutesAsHHmm(startMin);
    const endTime = formatMinutesAsHHmm(endMin);

    const scheduledStart = parseIstDateTime(dateStr, startTime);
    const scheduledEnd = new Date(
      scheduledStart.getTime() + service.durationMinutes * 60_000
    );
    const bufferEnd = new Date(scheduledEnd.getTime() + bufferMs);

    let bookedCount = 0;
    for (const booking of existingBookings) {
      const existingBufferEnd = new Date(
        booking.scheduledEnd.getTime() + bufferMs
      );
      if (
        booking.scheduledStart < bufferEnd &&
        existingBufferEnd > scheduledStart
      ) {
        bookedCount += 1;
      }
    }

    const remainingCapacity = Math.max(0, effectiveCapacity - bookedCount);
    const isFuture = scheduledStart.getTime() > now.getTime();
    const available = isFuture && remainingCapacity > 0;

    slots.push({
      startTime,
      endTime,
      label: formatIstTime(scheduledStart),
      scheduledStart,
      scheduledEnd,
      bufferEnd,
      bookedCount,
      remainingCapacity,
      available,
    });
  }

  return {
    date: dateStr,
    timezone: location.timezone || IST_TIMEZONE,
    isOpen: true,
    effectiveCapacity,
    activeStaffCount,
    bufferMinutes: schedule.bufferMinutes,
    slots,
  };
}
