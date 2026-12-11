import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";

const {
  mockLocationFindFirst,
  mockServiceFindFirst,
  mockUserCount,
  mockBookingFindMany,
} = vi.hoisted(() => ({
  mockLocationFindFirst: vi.fn(),
  mockServiceFindFirst: vi.fn(),
  mockUserCount: vi.fn(),
  mockBookingFindMany: vi.fn(),
}));

vi.mock("@/server/db/prisma", async () => {
  const enums = await import("../src/generated/prisma/enums");
  return {
    ...enums,
    prisma: {
      location: { findFirst: mockLocationFindFirst },
      service: { findFirst: mockServiceFindFirst },
      user: { count: mockUserCount },
      booking: { findMany: mockBookingFindMany },
    },
  };
});

import {
  getAvailableSlots,
  parseIstDateTime,
} from "@/server/services/availability";
import {
  MAX_PHOTO_SIZE_BYTES,
  readPrivatePhoto,
  StorageValidationError,
  uploadPrivatePhoto,
} from "@/server/storage";

const BHIVE_SCHEDULES = [
  {
    dayOfWeek: 0,
    isOpen: false,
    openTime: "09:30",
    closeTime: "18:30",
    slotIntervalMinutes: 30,
    bufferMinutes: 10,
    maxConcurrentBookings: 2,
  },
  ...[1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    isOpen: true,
    openTime: "09:30",
    closeTime: "18:30",
    slotIntervalMinutes: 30,
    bufferMinutes: 10,
    maxConcurrentBookings: 2,
  })),
];

describe("availability slot generation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocationFindFirst.mockResolvedValue({
      id: "loc_bhive",
      organizationId: "org_1",
      slug: "bhive-brigade",
      timezone: "Asia/Kolkata",
      isActive: true,
      schedules: BHIVE_SCHEDULES,
    });
    mockServiceFindFirst.mockResolvedValue({
      id: "svc_ext",
      durationMinutes: 25,
      isActive: true,
    });
    mockUserCount.mockResolvedValue(2);
    mockBookingFindMany.mockResolvedValue([]);
  });

  it("returns closed on Sunday (2026-12-13)", async () => {
    const res = await getAvailableSlots("bhive-brigade", "svc_ext", "2026-12-13");
    expect(res.isOpen).toBe(false);
    expect(res.slots).toEqual([]);
  });

  it("generates Mon-Sat 09:30-18:30 slots and respects buffer + capacity overlap", async () => {
    // 2026-12-14 is Monday. Mock 'now' before 09:30 IST.
    const now = parseIstDateTime("2026-12-14", "08:00");

    // Two concurrent bookings at 09:30 (25m duration -> ends 09:55, buffer ends 10:05)
    mockBookingFindMany.mockResolvedValue([
      {
        scheduledStart: parseIstDateTime("2026-12-14", "09:30"),
        scheduledEnd: parseIstDateTime("2026-12-14", "09:55"),
      },
      {
        scheduledStart: parseIstDateTime("2026-12-14", "09:30"),
        scheduledEnd: parseIstDateTime("2026-12-14", "09:55"),
      },
    ]);

    const res = await getAvailableSlots("bhive-brigade", "svc_ext", "2026-12-14", {
      now,
    });

    expect(res.isOpen).toBe(true);
    expect(res.effectiveCapacity).toBe(2);
    expect(res.slots.length).toBeGreaterThan(0);
    expect(res.slots[0].startTime).toBe("09:30");
    expect(res.slots[0].available).toBe(false);
    expect(res.slots[0].remainingCapacity).toBe(0);

    // 10:00 overlaps with 09:30..09:55 + 10m buffer (10:05) -> also full
    const slot1000 = res.slots.find((s) => s.startTime === "10:00");
    expect(slot1000?.available).toBe(false);

    // 10:30 does not overlap -> available with capacity 2
    const slot1030 = res.slots.find((s) => s.startTime === "10:30");
    expect(slot1030?.available).toBe(true);
    expect(slot1030?.remainingCapacity).toBe(2);

    // Last slot for 25m duration before 18:30 is 18:00
    expect(res.slots[res.slots.length - 1].startTime).toBe("18:00");
  });

  it("dispatches service, active staff count, and booking overlap queries in parallel after resolving location", async () => {
    const callOrder: string[] = [];

    let resolveService!: (value: {
      id: string;
      durationMinutes: number;
      isActive: boolean;
    } | null) => void;
    let resolveUserCount!: (value: number) => void;
    let resolveBookings!: (
      value: Array<{ scheduledStart: Date; scheduledEnd: Date }>
    ) => void;

    mockServiceFindFirst.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          callOrder.push("service.findFirst:start");
          resolveService = resolve;
        })
    );
    mockUserCount.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          callOrder.push("user.count:start");
          resolveUserCount = resolve;
        })
    );
    mockBookingFindMany.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          callOrder.push("booking.findMany:start");
          resolveBookings = resolve;
        })
    );

    const pending = getAvailableSlots("bhive-brigade", "svc_ext", "2026-12-14", {
      now: parseIstDateTime("2026-12-14", "08:00"),
    });

    // Wait a microtask so location.findFirst resolves and Promise.all starts all 3 queries.
    await vi.waitFor(() => {
      expect(callOrder).toEqual([
        "service.findFirst:start",
        "user.count:start",
        "booking.findMany:start",
      ]);
    });

    resolveService({ id: "svc_ext", durationMinutes: 25, isActive: true });
    resolveUserCount(2);
    resolveBookings([]);

    const res = await pending;
    expect(res.isOpen).toBe(true);
    expect(res.effectiveCapacity).toBe(2);
    expect(res.slots.length).toBeGreaterThan(0);

    // Also preserves missing-service error after parallel fetch.
    mockServiceFindFirst.mockResolvedValueOnce(null);
    await expect(
      getAvailableSlots("bhive-brigade", "missing_svc", "2026-12-14")
    ).rejects.toThrow('Active service "missing_svc" not found for location');
  });
});

describe("private photo storage validation", () => {
  it("rejects unsupported MIME types, empty buffers, >5MB files, and path traversal", async () => {
    await expect(
      uploadPrivatePhoto({
        buffer: Buffer.from("hello"),
        mimeType: "application/pdf",
        bookingId: "bkg_1",
        photoType: "BEFORE",
      })
    ).rejects.toBeInstanceOf(StorageValidationError);

    await expect(
      uploadPrivatePhoto({
        buffer: Buffer.alloc(0),
        mimeType: "image/jpeg",
        bookingId: "bkg_1",
        photoType: "BEFORE",
      })
    ).rejects.toBeInstanceOf(StorageValidationError);

    await expect(
      uploadPrivatePhoto({
        buffer: Buffer.alloc(MAX_PHOTO_SIZE_BYTES + 1),
        mimeType: "image/png",
        bookingId: "bkg_1",
        photoType: "AFTER",
      })
    ).rejects.toBeInstanceOf(StorageValidationError);

    await expect(readPrivatePhoto("../etc/passwd")).rejects.toBeInstanceOf(
      StorageValidationError
    );
  });

  it("writes and reads a valid photo in local .uploads fallback", async () => {
    const sampleBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    const uploaded = await uploadPrivatePhoto({
      buffer: sampleBytes,
      mimeType: "image/png",
      bookingId: "test_bkg_storage",
      photoType: "BEFORE",
    });

    expect(uploaded.provider).toBe("local");
    expect(uploaded.key).toMatch(
      /^bookings\/test_bkg_storage\/before-.*\.png$/
    );

    const readBack = await readPrivatePhoto(uploaded.key);
    expect(readBack.mimeType).toBe("image/png");
    expect(readBack.buffer.equals(sampleBytes)).toBe(true);

    // Clean up test upload directory
    await fs.rm(
      path.resolve(process.cwd(), ".uploads", "bookings", "test_bkg_storage"),
      { recursive: true, force: true }
    );
  });
});
