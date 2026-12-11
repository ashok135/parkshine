import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { UserRole } from "../src/generated/prisma/enums";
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

  it.each(["P1001", "P1002", "P1003", "P1008", "P1017"])(
    "detects Prisma connection error code %s",
    (code) => {
      const err = makeCodedError(
        `Prisma error ${code}`,
        code,
        "PrismaClientKnownRequestError"
      );
      expect(isDatabaseUnavailableError(err)).toBe(true);
    }
  );

  it.each(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "econnrefused"])(
    "detects Node network error code %s",
    (code) => {
      const err = makeCodedError(`Network failure (${code})`, code);
      expect(isDatabaseUnavailableError(err)).toBe(true);
    }
  );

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
  ])("detects pg.Pool / connection failure message: %s", (message) => {
    expect(isDatabaseUnavailableError(new Error(message))).toBe(true);
  });

  it("returns false for non-connection errors and primitives", () => {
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
