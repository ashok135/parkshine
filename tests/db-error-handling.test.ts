import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { BookingStatus, UserRole } from "../src/generated/prisma/enums";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";

const {
  mockGetSessionUser,
  mockUserFindUnique,
  mockLocationFindFirst,
  mockServiceFindFirst,
  mockBookingCount,
  mockBookingGroupBy,
  mockBookingFindMany,
  mockBookingFindFirst,
  mockBookingFindUnique,
  mockPaymentAggregate,
  mockServiceFindMany,
  mockStaffAssignmentFindMany,
} = vi.hoisted(() => ({
  mockGetSessionUser: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockLocationFindFirst: vi.fn(),
  mockServiceFindFirst: vi.fn(),
  mockBookingCount: vi.fn(),
  mockBookingGroupBy: vi.fn(),
  mockBookingFindMany: vi.fn(),
  mockBookingFindFirst: vi.fn(),
  mockBookingFindUnique: vi.fn(),
  mockPaymentAggregate: vi.fn(),
  mockServiceFindMany: vi.fn(),
  mockStaffAssignmentFindMany: vi.fn(),
}));

vi.mock("@/server/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/server/auth/session")>(
    "@/server/auth/session"
  );
  return {
    ...actual,
    getSessionUser: mockGetSessionUser,
    requireAuth: async () => {
      const user = await mockGetSessionUser();
      if (!user) throw new actual.AuthError(401, "Authentication required");
      return user;
    },
    requireRole: async (roles: UserRole[]) => {
      const user = await mockGetSessionUser();
      if (!user) throw new actual.AuthError(401, "Authentication required");
      if (!roles.includes(user.role)) {
        throw new actual.AuthError(403, "Insufficient permissions");
      }
      return user;
    },
  };
});

vi.mock("@/server/db/prisma", async () => {
  const enums = await import("../src/generated/prisma/enums");
  return {
    ...enums,
    prisma: {
      user: {
        findUnique: mockUserFindUnique,
      },
      location: {
        findFirst: mockLocationFindFirst,
      },
      service: {
        findFirst: mockServiceFindFirst,
        findMany: mockServiceFindMany,
      },
      booking: {
        count: mockBookingCount,
        groupBy: mockBookingGroupBy,
        findMany: mockBookingFindMany,
        findFirst: mockBookingFindFirst,
        findUnique: mockBookingFindUnique,
      },
      payment: {
        aggregate: mockPaymentAggregate,
      },
      staffAssignment: {
        findMany: mockStaffAssignmentFindMany,
      },
    },
  };
});

import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as authMeGet } from "@/app/api/auth/me/route";
import { GET as locationBySlugGet } from "@/app/api/locations/[slug]/route";
import { GET as availabilityGet } from "@/app/api/availability/route";
import { GET as bookingByCodeGet } from "@/app/api/bookings/[code]/route";
import { GET as adminOverviewGet } from "@/app/api/admin/overview/route";
import { GET as adminBookingByIdGet } from "@/app/api/admin/bookings/[id]/route";
import { GET as staffJobsGet } from "@/app/api/staff/jobs/route";

function makeCodedError(
  message: string,
  code: string,
  name = "Error"
): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.name = name;
  err.code = code;
  return err;
}

describe("isDatabaseUnavailableError", () => {
  it("detects PrismaClientInitializationError", () => {
    const err = new Error("Can't reach database server at localhost:5432");
    err.name = "PrismaClientInitializationError";
    expect(isDatabaseUnavailableError(err)).toBe(true);

    const nameOnly = new Error("Something went wrong during client init");
    nameOnly.name = "PrismaClientInitializationError";
    expect(isDatabaseUnavailableError(nameOnly)).toBe(true);
  });

  it.each([
    "P1001",
    "P1002",
    "P1003",
    "P1008",
    "P1011",
    "P1017",
    "P2024",
    "P2037",
    "XX000",
    "53300",
    "53400",
    "08000",
    "08003",
    "08007",
    "08P01",
  ])(
    "detects Prisma / PostgreSQL pooler connection error code %s",
    (code) => {
      const err = makeCodedError(
        `Database error ${code}`,
        code,
        "PrismaClientKnownRequestError"
      );
      expect(isDatabaseUnavailableError(err)).toBe(true);
    }
  );

  it.each([
    "ECONNREFUSED",
    "ECONNABORTED",
    "ENOTFOUND",
    "ETIMEDOUT",
    "ECONNRESET",
    "econnrefused",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    "CERT_HAS_EXPIRED",
  ])("detects Node network / TLS error code %s", (code) => {
    const err = makeCodedError(`Network or TLS failure (${code})`, code);
    expect(isDatabaseUnavailableError(err)).toBe(true);
  });

  it("detects nested cause chains and AggregateError entries", () => {
    const rootCause = makeCodedError("connect failed", "ECONNREFUSED");
    const wrapped = new Error("Prisma query failed", { cause: rootCause });
    const doubleWrapped = new Error("Handler failed", { cause: wrapped });
    expect(isDatabaseUnavailableError(doubleWrapped)).toBe(true);

    const agg = new AggregateError(
      [
        makeCodedError("IPv6 failed", "ECONNREFUSED"),
        makeCodedError("IPv4 failed", "ECONNREFUSED"),
      ],
      "Aggregate connection failure"
    );
    expect(isDatabaseUnavailableError(agg)).toBe(true);

    const wrappedAgg = new Error("Pool connect error", { cause: agg });
    expect(isDatabaseUnavailableError(wrappedAgg)).toBe(true);
  });

  it("handles circular cause references safely without infinite recursion", () => {
    const a: { message: string; cause?: unknown } = { message: "outer" };
    const b: { message: string; cause?: unknown } = { message: "inner", cause: a };
    a.cause = b;
    expect(isDatabaseUnavailableError(a)).toBe(false);
  });

  it.each([
    "Connection terminated unexpectedly",
    "timeout exceeded when trying to connect",
    "connect ECONNREFUSED 127.0.0.1:5432",
    "Can't reach database server at `localhost`:`5432`",
    "DATABASE_URL environment variable is not set",
    "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size",
    "FATAL: sorry, too many clients already",
    "too many connections for role",
    "remaining connection slots are reserved for non-replication superuser connections",
    "Connection ended unexpectedly",
    "Client has encountered a connection error and is not queryable",
    "Query read timeout",
    "Connection timeout",
    "Timed out fetching a new connection from the connection pool",
    "There was an error establishing an SSL connection",
    "The server does not support SSL connections",
    "TLS connection failed",
    "self-signed certificate in certificate chain",
    "unable to verify the first certificate",
  ])("detects pg.Pool / pooler / TLS failure message: %s", (message) => {
    expect(isDatabaseUnavailableError(new Error(message))).toBe(true);
  });

  it("detects Prisma 7 DriverAdapterError shapes across kind, originalCode, originalMessage, reason, detail, and meta", () => {
    expect(
      isDatabaseUnavailableError(
        Object.assign(new Error("Driver adapter failure"), {
          name: "DriverAdapterError",
          kind: "TooManyConnections",
        })
      )
    ).toBe(true);

    expect(
      isDatabaseUnavailableError(
        Object.assign(new Error("TLS error"), {
          name: "DriverAdapterError",
          kind: "TlsConnectionError",
        })
      )
    ).toBe(true);

    expect(
      isDatabaseUnavailableError(
        Object.assign(new Error("Unreachable"), {
          name: "DriverAdapterError",
          kind: "DatabaseNotReachable",
        })
      )
    ).toBe(true);

    expect(
      isDatabaseUnavailableError(
        Object.assign(new Error("Wrapped driver error"), {
          name: "PrismaClientKnownRequestError",
          code: "P2010",
          meta: {
            driverAdapterError: {
              kind: "postgres",
              originalCode: "XX000",
              originalMessage:
                "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size",
            },
          },
        })
      )
    ).toBe(true);

    expect(
      isDatabaseUnavailableError({
        name: "DriverAdapterError",
        driverAdapterError: {
          reason: "Connection timeout while opening socket",
        },
      })
    ).toBe(true);

    expect(
      isDatabaseUnavailableError({
        name: "DriverAdapterError",
        detail: "remaining connection slots are reserved",
      })
    ).toBe(true);
  });

  it("returns false for non-connection errors, non-connection DriverAdapterError, and primitives", () => {
    expect(
      isDatabaseUnavailableError({
        name: "DriverAdapterError",
        kind: "UniqueConstraintViolation",
        originalCode: "23505",
        originalMessage: "duplicate key value violates unique constraint",
      })
    ).toBe(false);
    expect(
      isDatabaseUnavailableError(
        makeCodedError(
          "Unique constraint failed",
          "P2002",
          "PrismaClientKnownRequestError"
        )
      )
    ).toBe(false);
    expect(
      isDatabaseUnavailableError(
        makeCodedError(
          "Record to update not found",
          "P2025",
          "PrismaClientKnownRequestError"
        )
      )
    ).toBe(false);

    const validationErr = new Error("Invalid vehicle registration format");
    validationErr.name = "ValidationError";
    expect(isDatabaseUnavailableError(validationErr)).toBe(false);

    expect(isDatabaseUnavailableError(new Error("Unexpected bug"))).toBe(false);
    expect(isDatabaseUnavailableError(null)).toBe(false);
    expect(isDatabaseUnavailableError(undefined)).toBe(false);
    expect(isDatabaseUnavailableError(500)).toBe(false);
    expect(isDatabaseUnavailableError(true)).toBe(false);
    expect(isDatabaseUnavailableError({})).toBe(false);
  });
});

describe("API 503 DATABASE_UNAVAILABLE responses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on POST /api/auth/login when DB is unreachable", async () => {
    const initErr = new Error("Can't reach database server at localhost:5432");
    initErr.name = "PrismaClientInitializationError";
    mockUserFindUnique.mockRejectedValue(initErr);

    const res = await loginPost(
      new NextRequest("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.10",
        },
        body: JSON.stringify({
          email: "admin@parkshine.in",
          password: "password123",
        }),
      })
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/auth/me when DB is unreachable", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });
    mockUserFindUnique.mockRejectedValue(
      makeCodedError("Can't reach database server", "P1001", "PrismaClientKnownRequestError")
    );

    const res = await authMeGet();

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/locations/[slug] when DB is unreachable", async () => {
    mockLocationFindFirst.mockRejectedValue(
      new AggregateError(
        [makeCodedError("connect ECONNREFUSED 127.0.0.1:5432", "ECONNREFUSED")],
        "Connection failed"
      )
    );

    const res = await locationBySlugGet(
      new NextRequest("http://localhost/api/locations/bhive-brigade"),
      { params: Promise.resolve({ slug: "bhive-brigade" }) }
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/availability when DB times out", async () => {
    mockLocationFindFirst.mockRejectedValue(
      new Error("timeout exceeded when trying to connect")
    );

    const res = await availabilityGet(
      new NextRequest(
        "http://localhost/api/availability?locationSlug=bhive-brigade&serviceId=svc_1&date=2026-12-14"
      )
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/admin/overview when DB is unreachable", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });
    const cause = makeCodedError("connect ECONNREFUSED", "ECONNREFUSED");
    mockBookingCount.mockRejectedValue(
      new Error("Query timeout", { cause })
    );

    const res = await adminOverviewGet(
      new NextRequest("http://localhost/api/admin/overview")
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/bookings/[code] when DB hits XX000 / DriverAdapterError", async () => {
    const supabasePoolerErr = Object.assign(
      new Error("MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size"),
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
    mockBookingFindUnique.mockRejectedValueOnce(supabasePoolerErr);

    const res = await bookingByCodeGet(
      new NextRequest("http://localhost/api/bookings/PS-BHV-4K9M"),
      { params: Promise.resolve({ code: "PS-BHV-4K9M" }) }
    );

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/locations/[slug] and /api/availability on XX000 / DriverAdapterError", async () => {
    const driverAdapterErr = Object.assign(new Error("Pooler saturated"), {
      name: "DriverAdapterError",
      kind: "TooManyConnections",
      originalCode: "XX000",
      originalMessage:
        "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size",
    });

    mockLocationFindFirst.mockRejectedValueOnce(driverAdapterErr);
    const locRes = await locationBySlugGet(
      new NextRequest("http://localhost/api/locations/bhive-brigade"),
      { params: Promise.resolve({ slug: "bhive-brigade" }) }
    );
    expect(locRes.status).toBe(503);
    expect(await locRes.json()).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });

    mockLocationFindFirst.mockRejectedValueOnce(driverAdapterErr);
    const availRes = await availabilityGet(
      new NextRequest(
        "http://localhost/api/availability?locationSlug=bhive-brigade&serviceId=svc_1&date=2026-12-14"
      )
    );
    expect(availRes.status).toBe(503);
    expect(await availRes.json()).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });

  it("returns 503 DATABASE_UNAVAILABLE JSON on GET /api/staff/jobs when DB is unreachable", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "staff_1",
      email: "staff@parkshine.in",
      name: "Ramesh",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });
    mockStaffAssignmentFindMany.mockRejectedValue(
      makeCodedError("Server has closed the connection", "P1017", "PrismaClientKnownRequestError")
    );

    const res = await staffJobsGet();

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: DATABASE_UNAVAILABLE_CODE,
        message: DATABASE_UNAVAILABLE_MESSAGE,
      },
    });
  });
});

describe("unstable_rethrow propagation for Next.js prerender & redirect errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rethrows Next.js HANGING_PROMISE_REJECTION prerender errors instead of returning 500/503", async () => {
    const prerenderErr = Object.assign(
      new Error("During prerendering, `cookies()` rejects when the prerender is complete."),
      { digest: "HANGING_PROMISE_REJECTION" }
    );
    mockGetSessionUser.mockRejectedValue(prerenderErr);

    await expect(staffJobsGet()).rejects.toThrow("During prerendering");
    await expect(
      adminOverviewGet(new NextRequest("http://localhost/api/admin/overview"))
    ).rejects.toThrow("During prerendering");
    await expect(authMeGet()).rejects.toThrow("During prerendering");
  });

  it("rethrows Next.js NEXT_REDIRECT errors instead of converting them to 500/503", async () => {
    mockGetSessionUser.mockImplementation(() => {
      redirect("/login");
    });

    await expect(staffJobsGet()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    await expect(
      adminOverviewGet(new NextRequest("http://localhost/api/admin/overview"))
    ).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
  });
});

describe("Admin booking lookup regression (/api/admin/bookings/[id])", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes lowercase booking codes and maps DB unavailability to 503", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });
    mockBookingFindFirst.mockResolvedValue({ id: "bkg_1", bookingCode: "PS-BHV-1001" });

    const okRes = await adminBookingByIdGet(
      new NextRequest("http://localhost/api/admin/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ id: "ps-bhv-1001" }) }
    );

    expect(okRes.status).toBe(200);
    expect(mockBookingFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ id: "ps-bhv-1001" }, { bookingCode: "PS-BHV-1001" }],
        },
      })
    );

    mockBookingFindFirst.mockRejectedValue(
      makeCodedError("connect failed", "ECONNREFUSED")
    );
    const errRes = await adminBookingByIdGet(
      new NextRequest("http://localhost/api/admin/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ id: "ps-bhv-1001" }) }
    );
    expect(errRes.status).toBe(503);
  });
});

describe("Backend query optimization regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/staff/jobs splits active (uncapped, scheduledStart asc) and history (take: 50, updatedAt desc) queries", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "staff_1",
      email: "staff@parkshine.in",
      name: "Ramesh",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });

    const now = new Date("2026-12-14T04:00:00.000Z");
    const makeAssignment = (id: string, status: BookingStatus) => ({
      booking: {
        id,
        bookingCode: `PS-BHV-${id}`,
        status,
        scheduledStart: now,
        scheduledEnd: new Date(now.getTime() + 25 * 60_000),
        pricePaise: 49900,
        bayLabel: "B1-14",
        notes: null,
        assignment: { assignedAt: now },
        customer: { name: "Aarav", phone: "9876543210" },
        vehicle: {
          registrationNumber: "KA01AB1234",
          make: "Hyundai",
          model: "i20",
          color: "White",
          vehicleType: "HATCHBACK",
        },
        location: { id: "loc_1", name: "BHIVE Brigade", address: "Brigade Rd" },
        parkingBay: null,
        service: { id: "svc_1", name: "Exterior Express", durationMinutes: 25 },
        photos: [],
        payments: [],
      },
    });

    mockStaffAssignmentFindMany
      .mockResolvedValueOnce([makeAssignment("ACT1", BookingStatus.ASSIGNED)])
      .mockResolvedValueOnce([makeAssignment("HIS1", BookingStatus.COMPLETED)]);

    const res = await staffJobsGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.active).toHaveLength(1);
    expect(body.data.active[0].id).toBe("ACT1");
    expect(body.data.history).toHaveLength(1);
    expect(body.data.history[0].id).toBe("HIS1");

    expect(mockStaffAssignmentFindMany).toHaveBeenCalledTimes(2);
    const [activeCall, historyCall] = mockStaffAssignmentFindMany.mock.calls;
    expect(activeCall[0]).toMatchObject({
      where: {
        staffId: "staff_1",
        booking: {
          status: { in: [BookingStatus.ASSIGNED, BookingStatus.IN_PROGRESS] },
        },
      },
      orderBy: { booking: { scheduledStart: "asc" } },
    });
    expect(activeCall[0]).not.toHaveProperty("take");

    expect(historyCall[0]).toMatchObject({
      where: {
        staffId: "staff_1",
        booking: {
          status: {
            in: [BookingStatus.AWAITING_PAYMENT, BookingStatus.COMPLETED],
          },
        },
      },
      orderBy: { booking: { updatedAt: "desc" } },
      take: 50,
    });
  });

  it("GET /api/admin/overview uses groupBy by status and sums CANCELLED + REJECTED into cancelledCount", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });

    mockBookingCount.mockResolvedValueOnce(4).mockResolvedValueOnce(7);
    mockBookingGroupBy
      .mockResolvedValueOnce([
        { status: BookingStatus.COMPLETED, _count: { _all: 12 } },
        { status: BookingStatus.CANCELLED, _count: { _all: 3 } },
        { status: BookingStatus.REJECTED, _count: { _all: 2 } },
        { status: BookingStatus.AWAITING_PAYMENT, _count: { _all: 5 } },
      ])
      .mockResolvedValueOnce([
        { serviceId: "svc_1", _count: { _all: 9 }, _sum: { pricePaise: 449100 } },
      ]);
    mockPaymentAggregate
      .mockResolvedValueOnce({ _sum: { amountPaise: 598800 } })
      .mockResolvedValueOnce({ _sum: { amountPaise: 149700 } });
    mockServiceFindMany.mockResolvedValueOnce([
      { id: "svc_1", name: "Exterior Express", pricePaise: 49900, isActive: true },
    ]);
    mockBookingFindMany.mockResolvedValueOnce([]);

    const res = await adminOverviewGet(
      new NextRequest("http://localhost/api/admin/overview?locationId=loc_1")
    );
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data.completedCount).toBe(12);
    expect(body.data.cancelledCount).toBe(5);
    expect(body.data.awaitingPaymentCount).toBe(5);
    expect(body.data.todayCount).toBe(4);
    expect(body.data.upcomingCount).toBe(7);
    expect(body.data.totalRevenuePaise).toBe(598800);
    expect(body.data.todayRevenuePaise).toBe(149700);
    expect(mockBookingGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ["status"],
        where: { locationId: "loc_1" },
        _count: { _all: true },
      })
    );
  });
});
