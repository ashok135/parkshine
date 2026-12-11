import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { BookingStatus, UserRole } from "../src/generated/prisma/enums";

async function readStreamToText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      html += decoder.decode(value, { stream: true });
    }
  }
  html += decoder.decode();
  return html;
}

describe("src/server/db/prisma.ts production singleton & pool config", () => {
  const globalForPrisma = globalThis as typeof globalThis & {
    __parkshinePool?: unknown;
    __parkshinePrisma?: unknown;
  };

  let origNodeEnv: string | undefined;
  let origVercel: string | undefined;
  let origDatabaseUrl: string | undefined;
  let origPoolMax: string | undefined;
  let origPool: unknown;
  let origPrisma: unknown;

  beforeEach(() => {
    origNodeEnv = process.env.NODE_ENV;
    origVercel = process.env.VERCEL;
    origDatabaseUrl = process.env.DATABASE_URL;
    origPoolMax = process.env.DB_POOL_MAX;
    origPool = globalForPrisma.__parkshinePool;
    origPrisma = globalForPrisma.__parkshinePrisma;

    delete globalForPrisma.__parkshinePool;
    delete globalForPrisma.__parkshinePrisma;
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock("pg");
    vi.doUnmock("@prisma/adapter-pg");
    vi.doUnmock("@/generated/prisma/client");
    vi.resetModules();

    if (origNodeEnv === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    }

    if (origVercel === undefined) {
      delete process.env.VERCEL;
    } else {
      process.env.VERCEL = origVercel;
    }

    if (origDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = origDatabaseUrl;
    }

    if (origPoolMax === undefined) {
      delete process.env.DB_POOL_MAX;
    } else {
      process.env.DB_POOL_MAX = origPoolMax;
    }

    if (origPool === undefined) {
      delete globalForPrisma.__parkshinePool;
    } else {
      globalForPrisma.__parkshinePool = origPool;
    }

    if (origPrisma === undefined) {
      delete globalForPrisma.__parkshinePrisma;
    } else {
      globalForPrisma.__parkshinePrisma = origPrisma;
    }
  });

  function setupPrismaMocks() {
    const poolConfigs: Array<Record<string, unknown>> = [];
    const poolOnCalls: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
    const poolInstances: unknown[] = [];
    const prismaInstances: unknown[] = [];

    class MockPool {
      on = vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        poolOnCalls.push({ event, handler });
        return this;
      });
      constructor(config: Record<string, unknown>) {
        poolConfigs.push(config);
        poolInstances.push(this);
      }
    }

    class MockPrismaPg {
      pool: unknown;
      constructor(pool: unknown) {
        this.pool = pool;
      }
    }

    class MockPrismaClient {
      booking = { findUnique: vi.fn() };
      location = { findFirst: vi.fn() };
      constructor() {
        prismaInstances.push(this);
      }
    }

    vi.doMock("pg", () => ({ Pool: MockPool }));
    vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: MockPrismaPg }));
    vi.doMock("@/generated/prisma/client", () => ({
      PrismaClient: MockPrismaClient,
    }));

    return { poolConfigs, poolOnCalls, poolInstances, prismaInstances };
  }

  it("caches Pool and PrismaClient on globalThis in production and reuses single Pool across model accesses", async () => {
    const { poolConfigs, poolOnCalls, poolInstances, prismaInstances } =
      setupPrismaMocks();

    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.VERCEL;
    delete process.env.DB_POOL_MAX;
    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/parkshine";

    const { prisma } = await import("@/server/db/prisma");

    // Access multiple models repeatedly — must NOT create a new Pool per access.
    expect(prisma.booking).toBeDefined();
    expect(prisma.location).toBeDefined();
    expect(prisma.booking).toBeDefined();

    expect(poolInstances).toHaveLength(1);
    expect(prismaInstances).toHaveLength(1);
    expect(globalForPrisma.__parkshinePool).toBe(poolInstances[0]);
    expect(globalForPrisma.__parkshinePrisma).toBe(prismaInstances[0]);

    expect(poolConfigs[0]).toMatchObject({
      connectionString: "postgres://user:pass@localhost:5432/parkshine",
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    });
    expect(Number(poolConfigs[0].max)).toBeLessThanOrEqual(2);
    expect(Number(poolConfigs[0].max)).toBeGreaterThanOrEqual(1);

    const errorRegistration = poolOnCalls.find((call) => call.event === "error");
    expect(errorRegistration).toBeDefined();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        errorRegistration!.handler(new Error("Idle client reset"))
      ).not.toThrow();
    } finally {
      errSpy.mockRestore();
    }

    // Even if the module is re-evaluated (e.g. separate serverless chunk), globalThis singleton is reused.
    vi.resetModules();
    const { prisma: prismaReloaded } = await import("@/server/db/prisma");
    expect(prismaReloaded.booking).toBeDefined();
    expect(poolInstances).toHaveLength(1);
    expect(prismaInstances).toHaveLength(1);
  });

  it("uses max <= 2 when VERCEL is set, max = 5 locally, and respects DB_POOL_MAX override", async () => {
    const { poolConfigs } = setupPrismaMocks();

    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    process.env.VERCEL = "1";
    delete process.env.DB_POOL_MAX;
    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/parkshine";

    const modVercel = await import("@/server/db/prisma");
    void modVercel.prisma.booking;
    expect(Number(poolConfigs[0].max)).toBeLessThanOrEqual(2);

    // Local non-Vercel non-production defaults to 5
    delete globalForPrisma.__parkshinePool;
    delete globalForPrisma.__parkshinePrisma;
    delete process.env.VERCEL;
    vi.resetModules();
    const { poolConfigs: localConfigs } = setupPrismaMocks();
    const modLocal = await import("@/server/db/prisma");
    void modLocal.prisma.booking;
    expect(localConfigs[0].max).toBe(5);

    // DB_POOL_MAX override
    delete globalForPrisma.__parkshinePool;
    delete globalForPrisma.__parkshinePrisma;
    process.env.VERCEL = "1";
    process.env.DB_POOL_MAX = "3";
    vi.resetModules();
    const { poolConfigs: overrideConfigs } = setupPrismaMocks();
    const modOverride = await import("@/server/db/prisma");
    void modOverride.prisma.booking;
    expect(overrideConfigs[0].max).toBe(3);
  });
});

describe("src/server/services/location.ts TTL cache & invalidation", () => {
  const mockLocationFindFirst = vi.fn();

  let origVitest: string | undefined;
  let origNodeEnv: string | undefined;

  const sampleLocationRecord = {
    id: "loc_bhive",
    organizationId: "org_1",
    name: "BHIVE Brigade",
    slug: "bhive-brigade",
    address: "Brigade Road, Bengaluru",
    timezone: "Asia/Kolkata",
    isActive: true,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    schedules: [
      {
        id: "sch_1",
        locationId: "loc_bhive",
        dayOfWeek: 1,
        isOpen: true,
        openTime: "09:30",
        closeTime: "18:30",
        slotIntervalMinutes: 30,
        bufferMinutes: 10,
        maxConcurrentBookings: 2,
      },
    ],
    organization: {
      id: "org_1",
      name: "ParkShine",
      slug: "parkshine",
      services: [
        {
          id: "svc_1",
          organizationId: "org_1",
          name: "Exterior Express",
          slug: "exterior-express",
          description: "Waterless foam wash",
          pricePaise: 49900,
          durationMinutes: 25,
          isRecurringPlan: false,
          washesPerMonth: null,
          isActive: true,
          sortOrder: 1,
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
          updatedAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ],
    },
  };

  beforeEach(() => {
    origVitest = process.env.VITEST;
    origNodeEnv = process.env.NODE_ENV;
    vi.clearAllMocks();
    vi.resetModules();

    vi.doMock("@/server/db/prisma", async () => {
      const enums = await import("../src/generated/prisma/enums");
      return {
        ...enums,
        prisma: {
          location: {
            findFirst: mockLocationFindFirst,
          },
        },
      };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("@/server/db/prisma");
    vi.resetModules();

    if (origVitest === undefined) {
      delete process.env.VITEST;
    } else {
      process.env.VITEST = origVitest;
    }

    if (origNodeEnv === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
    }
  });

  it("caches non-null results, deduplicates concurrent lookups, expires after TTL, and clears on invalidateLocationCache", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00.000Z"));

    delete process.env.VITEST;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";

    const { resolveActiveLocationBySlug, invalidateLocationCache } = await import(
      "@/server/services/location"
    );
    invalidateLocationCache();

    let resolveDeferred!: (value: typeof sampleLocationRecord) => void;
    mockLocationFindFirst.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDeferred = resolve;
        })
    );

    const p1 = resolveActiveLocationBySlug("bhive-brigade");
    const p2 = resolveActiveLocationBySlug(" BHIVE-BRIGADE ");
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(1);

    resolveDeferred(sampleLocationRecord);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1?.location.slug).toBe("bhive-brigade");
    expect(r2?.location.slug).toBe("bhive-brigade");

    // Subsequent call within 60s TTL serves from cache without hitting DB.
    const r3 = await resolveActiveLocationBySlug("bhive-brigade");
    expect(r3?.services).toHaveLength(1);
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(1);

    // Specific slug invalidation clears cache immediately.
    invalidateLocationCache("BHIVE-BRIGADE");
    mockLocationFindFirst.mockResolvedValueOnce(sampleLocationRecord);
    await resolveActiveLocationBySlug("bhive-brigade");
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(2);

    // TTL expiration (> 60s) forces fresh fetch.
    vi.advanceTimersByTime(60_001);
    mockLocationFindFirst.mockResolvedValueOnce(sampleLocationRecord);
    await resolveActiveLocationBySlug("bhive-brigade");
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(3);

    // Global invalidation clears cache.
    invalidateLocationCache();
    mockLocationFindFirst.mockResolvedValueOnce(sampleLocationRecord);
    await resolveActiveLocationBySlug("bhive-brigade");
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(4);
  });

  it("does NOT cache null or rejected DB errors", async () => {
    delete process.env.VITEST;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";

    const { resolveActiveLocationBySlug, invalidateLocationCache } = await import(
      "@/server/services/location"
    );
    invalidateLocationCache();

    // Null result must not be cached.
    mockLocationFindFirst.mockResolvedValueOnce(null);
    expect(await resolveActiveLocationBySlug("bhive-brigade")).toBeNull();

    mockLocationFindFirst.mockResolvedValueOnce(sampleLocationRecord);
    const foundAfterNull = await resolveActiveLocationBySlug("bhive-brigade");
    expect(foundAfterNull?.location.slug).toBe("bhive-brigade");
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(2);

    invalidateLocationCache();

    // Rejected error must not be cached.
    const poolErr = Object.assign(
      new Error("MaxClientsInSessionMode: max clients reached"),
      { code: "XX000" }
    );
    mockLocationFindFirst.mockRejectedValueOnce(poolErr);
    await expect(resolveActiveLocationBySlug("bhive-brigade")).rejects.toThrow(
      "MaxClientsInSessionMode"
    );

    mockLocationFindFirst.mockResolvedValueOnce(sampleLocationRecord);
    const foundAfterError = await resolveActiveLocationBySlug("bhive-brigade");
    expect(foundAfterError?.location.slug).toBe("bhive-brigade");
    expect(mockLocationFindFirst).toHaveBeenCalledTimes(4);
  });
});

describe("SSR Resilience for BookPage and BookingTrackerPage via react-dom/server", () => {
  const mockResolveActiveLocationBySlug = vi.fn();
  const mockBookingFindUnique = vi.fn();
  const mockGetSessionUser = vi.fn();
  const mockCookiesGet = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();

    vi.doMock("next/headers", () => ({
      cookies: async () => ({
        get: mockCookiesGet,
      }),
    }));

    vi.doMock("@/server/services/location", () => ({
      resolveActiveLocationBySlug: mockResolveActiveLocationBySlug,
    }));

    vi.doMock("@/server/auth/session", async () => {
      const actual = await vi.importActual<typeof import("@/server/auth/session")>(
        "@/server/auth/session"
      );
      return {
        ...actual,
        getSessionUser: mockGetSessionUser,
      };
    });

    vi.doMock("@/server/db/prisma", async () => {
      const enums = await import("../src/generated/prisma/enums");
      return {
        ...enums,
        prisma: {
          booking: {
            findUnique: mockBookingFindUnique,
          },
        },
      };
    });
  });

  afterEach(() => {
    vi.doUnmock("next/headers");
    vi.doUnmock("@/server/services/location");
    vi.doUnmock("@/server/auth/session");
    vi.doUnmock("@/server/db/prisma");
    vi.resetModules();
  });

  it("BookPage renders recoverable fallback UI without calling onError when Supabase XX000 / MaxClientsInSessionMode occurs", async () => {
    const poolerError = Object.assign(
      new Error(
        "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size"
      ),
      {
        name: "PrismaClientKnownRequestError",
        code: "XX000",
        meta: {
          driverAdapterError: {
            kind: "postgres",
            originalCode: "XX000",
            originalMessage:
              "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size",
          },
        },
      }
    );
    mockResolveActiveLocationBySlug.mockRejectedValueOnce(poolerError);

    const { default: BookPage } = await import("@/app/book/page");
    const onError = vi.fn();

    const stream = await renderToReadableStream(
      createElement(BookPage, {
        searchParams: Promise.resolve({ location: "bhive-brigade" }),
      }),
      { onError }
    );
    await stream.allReady;
    const html = await readStreamToText(stream);

    expect(onError).not.toHaveBeenCalled();
    expect(html).toContain("Booking Service Temporarily Unavailable");
    expect(html).toContain("Retry Connection");
    expect(html).toContain("Return Home");
    expect(html).not.toContain("ParkShine Recovery");
  });

  it("BookPage renders graceful fallback UI without calling onError on unexpected transient DB/driver errors", async () => {
    mockResolveActiveLocationBySlug.mockRejectedValueOnce(
      new Error("Unexpected driver socket reset")
    );

    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const { default: BookPage } = await import("@/app/book/page");
      const onError = vi.fn();

      const stream = await renderToReadableStream(
        createElement(BookPage, {
          searchParams: Promise.resolve({ location: "bhive-brigade" }),
        }),
        { onError }
      );
      await stream.allReady;
      const html = await readStreamToText(stream);

      expect(onError).not.toHaveBeenCalled();
      expect(html).toContain("Unable to Load Booking Page");
      expect(html).toContain("Retry Connection");
      expect(html).toContain("Return Home");
      expect(html).not.toContain("ParkShine Recovery");
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("BookPage rethrows Next.js NEXT_REDIRECT and HANGING_PROMISE_REJECTION control-flow errors via unstable_rethrow", async () => {
    const { default: BookPage } = await import("@/app/book/page");

    mockResolveActiveLocationBySlug.mockImplementationOnce(() => {
      redirect("/login");
    });
    const redirectOnError = vi.fn();
    const redirectStream = await renderToReadableStream(
      createElement(BookPage, {
        searchParams: Promise.resolve({ location: "bhive-brigade" }),
      }),
      { onError: redirectOnError }
    );
    await redirectStream.allReady;
    const redirectHtml = await readStreamToText(redirectStream);

    expect(redirectOnError).toHaveBeenCalledTimes(1);
    expect(redirectOnError.mock.calls[0]?.[0]).toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(redirectHtml).not.toContain("Booking Service Temporarily Unavailable");
    expect(redirectHtml).not.toContain("Unable to Load Booking Page");

    const hangingErr = Object.assign(
      new Error("During prerendering, `searchParams` rejects when complete."),
      { digest: "HANGING_PROMISE_REJECTION" }
    );
    mockResolveActiveLocationBySlug.mockRejectedValueOnce(hangingErr);
    const hangingOnError = vi.fn();
    const hangingStream = await renderToReadableStream(
      createElement(BookPage, {
        searchParams: Promise.resolve({ location: "bhive-brigade" }),
      }),
      { onError: hangingOnError }
    );
    await hangingStream.allReady;
    const hangingHtml = await readStreamToText(hangingStream);

    expect(hangingOnError).toHaveBeenCalledTimes(1);
    expect(hangingOnError.mock.calls[0]?.[0]).toMatchObject({
      digest: "HANGING_PROMISE_REJECTION",
    });
    expect(hangingHtml).not.toContain("Booking Service Temporarily Unavailable");
  });

  it("BookingTrackerPage renders recoverable fallback UI without calling onError on XX000 pooler error and unexpected DB error", async () => {
    const { default: BookingTrackerPage } = await import(
      "@/app/booking/[code]/page"
    );

    const poolerError = Object.assign(
      new Error(
        "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size"
      ),
      {
        name: "DriverAdapterError",
        kind: "TooManyConnections",
        originalCode: "XX000",
      }
    );
    mockBookingFindUnique.mockRejectedValueOnce(poolerError);

    const poolerOnError = vi.fn();
    const poolerStream = await renderToReadableStream(
      createElement(BookingTrackerPage, {
        params: Promise.resolve({ code: "PS-BHV-4K9M" }),
        searchParams: Promise.resolve({}),
      }),
      { onError: poolerOnError }
    );
    await poolerStream.allReady;
    const poolerHtml = await readStreamToText(poolerStream);

    expect(poolerOnError).not.toHaveBeenCalled();
    expect(poolerHtml).toContain("Live Tracking Temporarily Unavailable");
    expect(poolerHtml).toContain("PS-BHV-4K9M");
    expect(poolerHtml).toContain("Retry Tracking");
    expect(poolerHtml).toContain("Return Home");
    expect(poolerHtml).not.toContain("ParkShine Recovery");

    mockBookingFindUnique.mockRejectedValueOnce(
      new Error("Unexpected transient driver error")
    );
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const unexpectedOnError = vi.fn();
      const unexpectedStream = await renderToReadableStream(
        createElement(BookingTrackerPage, {
          params: Promise.resolve({ code: "PS-BHV-4K9M" }),
          searchParams: Promise.resolve({}),
        }),
        { onError: unexpectedOnError }
      );
      await unexpectedStream.allReady;
      const unexpectedHtml = await readStreamToText(unexpectedStream);

      expect(unexpectedOnError).not.toHaveBeenCalled();
      expect(unexpectedHtml).toContain("Live Tracking Temporarily Unavailable");
      expect(unexpectedHtml).toContain("Retry Tracking");
      expect(unexpectedHtml).toContain("Return Home");
      expect(unexpectedHtml).not.toContain("ParkShine Recovery");
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("BookingTrackerPage propagates NEXT_REDIRECT and HANGING_PROMISE_REJECTION from both DB query and session verification", async () => {
    const { default: BookingTrackerPage } = await import(
      "@/app/booking/[code]/page"
    );

    mockBookingFindUnique.mockImplementationOnce(() => {
      redirect("/login");
    });
    const redirectOnError = vi.fn();
    const redirectStream = await renderToReadableStream(
      createElement(BookingTrackerPage, {
        params: Promise.resolve({ code: "PS-BHV-4K9M" }),
        searchParams: Promise.resolve({}),
      }),
      { onError: redirectOnError }
    );
    await redirectStream.allReady;
    const redirectHtml = await readStreamToText(redirectStream);
    expect(redirectOnError).toHaveBeenCalledTimes(1);
    expect(redirectOnError.mock.calls[0]?.[0]).toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(redirectHtml).not.toContain("Live Tracking Temporarily Unavailable");

    const hangingErr = Object.assign(
      new Error("During prerendering, `cookies()` rejects when complete."),
      { digest: "HANGING_PROMISE_REJECTION" }
    );
    mockBookingFindUnique.mockResolvedValueOnce({
      id: "bkg_1",
      bookingCode: "PS-BHV-4K9M",
      status: BookingStatus.CONFIRMED,
      accessTokenHash: "hash_123",
      scheduledStart: new Date("2026-12-14T04:00:00.000Z"),
      scheduledEnd: new Date("2026-12-14T04:25:00.000Z"),
      bayLabel: "B1-14",
      pricePaise: 49900,
      notes: null,
      location: { name: "BHIVE Brigade", slug: "bhive-brigade", address: "Brigade Rd" },
      service: {
        name: "Exterior Express",
        description: null,
        pricePaise: 49900,
        durationMinutes: 25,
        isRecurringPlan: false,
        washesPerMonth: null,
      },
      customer: { name: "Aarav", phone: "9876543210" },
      vehicle: {
        registrationNumber: "KA01AB1234",
        make: "Hyundai",
        model: "i20",
        color: "White",
        vehicleType: "HATCHBACK",
      },
      assignment: null,
      statusHistory: [],
      photos: [],
      payments: [],
      childBookings: [],
    });
    mockCookiesGet.mockReturnValue(undefined);
    mockGetSessionUser.mockRejectedValueOnce(hangingErr);

    const sessionHangingOnError = vi.fn();
    const sessionHangingStream = await renderToReadableStream(
      createElement(BookingTrackerPage, {
        params: Promise.resolve({ code: "PS-BHV-4K9M" }),
        searchParams: Promise.resolve({}),
      }),
      { onError: sessionHangingOnError }
    );
    await sessionHangingStream.allReady;
    const sessionHangingHtml = await readStreamToText(sessionHangingStream);
    expect(sessionHangingOnError).toHaveBeenCalledTimes(1);
    expect(sessionHangingOnError.mock.calls[0]?.[0]).toMatchObject({
      digest: "HANGING_PROMISE_REJECTION",
    });
    expect(sessionHangingHtml).not.toContain("Tracking Access Required");

    // Also verify non-Next session errors render the Access Required gate cleanly instead of crashing.
    mockBookingFindUnique.mockResolvedValueOnce({
      id: "bkg_1",
      bookingCode: "PS-BHV-4K9M",
      status: BookingStatus.CONFIRMED,
      accessTokenHash: "hash_123",
      scheduledStart: new Date("2026-12-14T04:00:00.000Z"),
      scheduledEnd: new Date("2026-12-14T04:25:00.000Z"),
      bayLabel: "B1-14",
      pricePaise: 49900,
      notes: null,
      location: { name: "BHIVE Brigade", slug: "bhive-brigade", address: "Brigade Rd" },
      service: {
        name: "Exterior Express",
        description: null,
        pricePaise: 49900,
        durationMinutes: 25,
        isRecurringPlan: false,
        washesPerMonth: null,
      },
      customer: { name: "Aarav", phone: "9876543210" },
      vehicle: {
        registrationNumber: "KA01AB1234",
        make: "Hyundai",
        model: "i20",
        color: "White",
        vehicleType: "HATCHBACK",
      },
      assignment: null,
      statusHistory: [],
      photos: [],
      payments: [],
      childBookings: [],
    });
    mockGetSessionUser.mockRejectedValueOnce(new Error("Malformed JWT"));
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const gateOnError = vi.fn();
      const gateStream = await renderToReadableStream(
        createElement(BookingTrackerPage, {
          params: Promise.resolve({ code: "PS-BHV-4K9M" }),
          searchParams: Promise.resolve({}),
        }),
        { onError: gateOnError }
      );
      await gateStream.allReady;
      const gateHtml = await readStreamToText(gateStream);

      expect(gateOnError).not.toHaveBeenCalled();
      expect(gateHtml).toContain("Tracking Access Required");
      expect(gateHtml).not.toContain("ParkShine Recovery");
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});

describe("POST /api/bookings notification optimization", () => {
  const mockCreateBooking = vi.fn();
  const mockSendNotification = vi.fn();
  const mockLocationFindUnique = vi.fn();
  const mockServiceFindUnique = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();

    mockSendNotification.mockResolvedValue(undefined);

    vi.doMock("@/server/services/booking", async () => {
      const actual = await vi.importActual<typeof import("@/server/services/booking")>(
        "@/server/services/booking"
      );
      return {
        ...actual,
        createBooking: mockCreateBooking,
      };
    });

    vi.doMock("@/server/notifications", () => ({
      sendNotification: mockSendNotification,
    }));

    vi.doMock("@/server/db/prisma", async () => {
      const enums = await import("../src/generated/prisma/enums");
      return {
        ...enums,
        UserRole: UserRole,
        prisma: {
          location: { findUnique: mockLocationFindUnique },
          service: { findUnique: mockServiceFindUnique },
        },
      };
    });
  });

  afterEach(() => {
    vi.doUnmock("@/server/services/booking");
    vi.doUnmock("@/server/notifications");
    vi.doUnmock("@/server/db/prisma");
    vi.resetModules();
  });

  it("uses result.locationName and result.serviceName for notification without redundant DB lookups", async () => {
    const start = new Date("2026-12-20T04:00:00.000Z");
    const end = new Date("2026-12-20T04:25:00.000Z");

    mockCreateBooking.mockResolvedValueOnce({
      booking: {
        id: "bkg_1",
        bookingCode: "PS-BHV-4K9M",
        status: BookingStatus.CONFIRMED,
        scheduledStart: start,
        scheduledEnd: end,
        bayLabel: "B1 - A-14",
        pricePaise: 49900,
        locationId: "loc_1",
        serviceId: "svc_1",
      },
      childBookings: [],
      accessToken: "raw-token-abc",
      deduplicated: false,
      locationName: "BHIVE Brigade",
      serviceName: "Exterior Express",
    });

    const { POST: bookingsPost } = await import("@/app/api/bookings/route");
    const res = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.88",
        },
        body: JSON.stringify({
          fullName: "Aarav Sharma",
          mobile: "9876543210",
          consent: true,
          vehicleRegistration: "KA01AB1234",
          vehicleType: "HATCHBACK",
          floor: "B1",
          bayNumber: "A-14",
          serviceId: "svc_1",
          locationSlug: "bhive-brigade",
          slotStartIso: start.toISOString(),
          idempotencyKey: "idem-notify-test-001",
        }),
      })
    );

    expect(res.status).toBe(201);
    expect(mockLocationFindUnique).not.toHaveBeenCalled();
    expect(mockServiceFindUnique).not.toHaveBeenCalled();
    expect(mockSendNotification).toHaveBeenCalledTimes(1);
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "BOOKING_CONFIRMED",
        bookingCode: "PS-BHV-4K9M",
        locationName: "BHIVE Brigade",
        serviceName: "Exterior Express",
      })
    );

    // Deduplicated response skips both notification and redundant lookups.
    mockCreateBooking.mockResolvedValueOnce({
      booking: {
        id: "bkg_1",
        bookingCode: "PS-BHV-4K9M",
        status: BookingStatus.CONFIRMED,
        scheduledStart: start,
        scheduledEnd: end,
        bayLabel: "B1 - A-14",
        pricePaise: 49900,
        locationId: "loc_1",
        serviceId: "svc_1",
      },
      childBookings: [],
      accessToken: null,
      deduplicated: true,
    });

    const dupRes = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.89",
        },
        body: JSON.stringify({
          fullName: "Aarav Sharma",
          mobile: "9876543210",
          consent: true,
          vehicleRegistration: "KA01AB1234",
          vehicleType: "HATCHBACK",
          floor: "B1",
          bayNumber: "A-14",
          serviceId: "svc_1",
          locationSlug: "bhive-brigade",
          slotStartIso: start.toISOString(),
          idempotencyKey: "idem-notify-test-001",
        }),
      })
    );

    expect(dupRes.status).toBe(200);
    expect(mockLocationFindUnique).not.toHaveBeenCalled();
    expect(mockServiceFindUnique).not.toHaveBeenCalled();
    expect(mockSendNotification).toHaveBeenCalledTimes(1);
  });
});
