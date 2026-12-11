import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import {
  BookingStatus,
  PhotoType,
  UserRole,
} from "../src/generated/prisma/enums";
import { DATABASE_UNAVAILABLE_CODE } from "@/server/db/errors";
import { BookingCapacityError, BookingValidationError } from "@/server/services/booking";

const {
  mockGetSessionUser,
  mockCreateBooking,
  mockGetAvailableSlots,
  mockBookingFindUnique,
  mockBookingFindFirst,
  mockStaffAssignmentFindFirst,
  mockStaffAssignmentFindMany,
} = vi.hoisted(() => ({
  mockGetSessionUser: vi.fn(),
  mockCreateBooking: vi.fn(),
  mockGetAvailableSlots: vi.fn(),
  mockBookingFindUnique: vi.fn(),
  mockBookingFindFirst: vi.fn(),
  mockStaffAssignmentFindFirst: vi.fn(),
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

vi.mock("@/server/services/booking", async () => {
  const actual = await vi.importActual<typeof import("@/server/services/booking")>(
    "@/server/services/booking"
  );
  return {
    ...actual,
    createBooking: mockCreateBooking,
  };
});

vi.mock("@/server/services/availability", async () => {
  const actual = await vi.importActual<typeof import("@/server/services/availability")>(
    "@/server/services/availability"
  );
  return {
    ...actual,
    getAvailableSlots: mockGetAvailableSlots,
  };
});

vi.mock("@/server/db/prisma", async () => {
  const enums = await import("../src/generated/prisma/enums");
  return {
    ...enums,
    prisma: {
      booking: {
        findUnique: mockBookingFindUnique,
        findFirst: mockBookingFindFirst,
      },
      location: {
        findUnique: vi.fn(),
      },
      service: {
        findUnique: vi.fn(),
      },
      staffAssignment: {
        findFirst: mockStaffAssignmentFindFirst,
        findMany: mockStaffAssignmentFindMany,
      },
    },
  };
});

import { POST as bookingsPost } from "@/app/api/bookings/route";
import { GET as availabilityGet } from "@/app/api/availability/route";
import { GET as bookingByCodeGet } from "@/app/api/bookings/[code]/route";
import { GET as adminBookingByIdGet } from "@/app/api/admin/bookings/[id]/route";
import { POST as staffTransitionPost } from "@/app/api/staff/jobs/[id]/transition/route";

function makeCodedError(message: string, code: string, name = "Error") {
  return Object.assign(new Error(message), { code, name });
}

describe("API Route Handler edge-case probes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST /api/bookings maps invalid JSON (400), validation (400), capacity (409), DB unavailable (503), P2002 (500), and rethrows Next errors", async () => {
    const badJson = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.51" },
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);

    const badSchema = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.52",
        },
        body: JSON.stringify({ fullName: "A" }),
      })
    );
    expect(badSchema.status).toBe(400);

    const validPayload = {
      fullName: "Aarav Sharma",
      mobile: "9876543210",
      consent: true,
      vehicleRegistration: "KA01AB1234",
      vehicleType: "HATCHBACK",
      floor: "B1",
      bayNumber: "A-14",
      serviceId: "svc_1",
      locationSlug: "bhive-brigade",
      slotStartIso: "2026-12-20T04:00:00.000Z",
      idempotencyKey: "idem-key-12345678",
    };

    mockCreateBooking.mockRejectedValueOnce(
      new BookingValidationError("Invalid vehicle registration")
    );
    const valRes = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.53",
        },
        body: JSON.stringify(validPayload),
      })
    );
    expect(valRes.status).toBe(400);

    mockCreateBooking.mockRejectedValueOnce(
      new BookingCapacityError("Slot is full")
    );
    const capRes = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.54",
        },
        body: JSON.stringify(validPayload),
      })
    );
    expect(capRes.status).toBe(409);

    mockCreateBooking.mockRejectedValueOnce(
      makeCodedError("connect ECONNREFUSED 127.0.0.1:5432", "ECONNREFUSED")
    );
    const dbDownRes = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.55",
        },
        body: JSON.stringify(validPayload),
      })
    );
    expect(dbDownRes.status).toBe(503);
    expect((await dbDownRes.json()).error.code).toBe(DATABASE_UNAVAILABLE_CODE);

    mockCreateBooking.mockRejectedValueOnce(
      makeCodedError("Unique constraint", "P2002", "PrismaClientKnownRequestError")
    );
    const p2002Res = await bookingsPost(
      new NextRequest("http://localhost/api/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.56",
        },
        body: JSON.stringify(validPayload),
      })
    );
    expect(p2002Res.status).toBe(500);

    mockCreateBooking.mockImplementationOnce(() => {
      redirect("/login");
    });
    await expect(
      bookingsPost(
        new NextRequest("http://localhost/api/bookings", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.57",
          },
          body: JSON.stringify(validPayload),
        })
      )
    ).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
  });

  it("GET /api/availability maps invalid query (400), missing location (404), P2002 (500), and rethrows HANGING_PROMISE_REJECTION", async () => {
    const badQuery = await availabilityGet(
      new NextRequest("http://localhost/api/availability?locationSlug=bhive-brigade")
    );
    expect(badQuery.status).toBe(400);

    mockGetAvailableSlots.mockRejectedValueOnce(
      new Error('Active location not found for slug "missing"')
    );
    const notFound = await availabilityGet(
      new NextRequest(
        "http://localhost/api/availability?locationSlug=missing&serviceId=svc_1&date=2026-12-20"
      )
    );
    expect(notFound.status).toBe(404);

    mockGetAvailableSlots.mockRejectedValueOnce(
      makeCodedError("Unique constraint", "P2002", "PrismaClientKnownRequestError")
    );
    const p2002 = await availabilityGet(
      new NextRequest(
        "http://localhost/api/availability?locationSlug=bhive-brigade&serviceId=svc_1&date=2026-12-20"
      )
    );
    expect(p2002.status).toBe(500);

    mockGetAvailableSlots.mockRejectedValueOnce(
      Object.assign(new Error("prerender"), { digest: "HANGING_PROMISE_REJECTION" })
    );
    await expect(
      availabilityGet(
        new NextRequest(
          "http://localhost/api/availability?locationSlug=bhive-brigade&serviceId=svc_1&date=2026-12-20"
        )
      )
    ).rejects.toMatchObject({ digest: "HANGING_PROMISE_REJECTION" });
  });

  it("GET /api/bookings/[code] normalizes code, maps DB down to 503, and rethrows NEXT_REDIRECT", async () => {
    mockBookingFindUnique.mockResolvedValueOnce(null);
    const notFound = await bookingByCodeGet(
      new NextRequest("http://localhost/api/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ code: "ps-bhv-1001" }) }
    );
    expect(notFound.status).toBe(404);
    expect(mockBookingFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bookingCode: "PS-BHV-1001" },
      })
    );

    mockBookingFindUnique.mockRejectedValueOnce(
      makeCodedError("Can't reach database", "P1001", "PrismaClientKnownRequestError")
    );
    const dbDown = await bookingByCodeGet(
      new NextRequest("http://localhost/api/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ code: "ps-bhv-1001" }) }
    );
    expect(dbDown.status).toBe(503);

    mockBookingFindUnique.mockImplementationOnce(() => {
      redirect("/login");
    });
    await expect(
      bookingByCodeGet(
        new NextRequest("http://localhost/api/bookings/ps-bhv-1001"),
        { params: Promise.resolve({ code: "ps-bhv-1001" }) }
      )
    ).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
  });

  it("GET /api/admin/bookings/[id] enforces RBAC (401/403), 404, and does not treat P2002 as 503", async () => {
    mockGetSessionUser.mockResolvedValueOnce(null);
    const unauth = await adminBookingByIdGet(
      new NextRequest("http://localhost/api/admin/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ id: "ps-bhv-1001" }) }
    );
    expect(unauth.status).toBe(401);

    mockGetSessionUser.mockResolvedValueOnce({
      id: "staff_1",
      email: "staff@parkshine.in",
      name: "Staff",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });
    const forbidden = await adminBookingByIdGet(
      new NextRequest("http://localhost/api/admin/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ id: "ps-bhv-1001" }) }
    );
    expect(forbidden.status).toBe(403);

    mockGetSessionUser.mockResolvedValueOnce({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });
    mockBookingFindFirst.mockResolvedValueOnce(null);
    const notFound = await adminBookingByIdGet(
      new NextRequest("http://localhost/api/admin/bookings/ps-bhv-missing"),
      { params: Promise.resolve({ id: "ps-bhv-missing" }) }
    );
    expect(notFound.status).toBe(404);

    mockGetSessionUser.mockResolvedValueOnce({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });
    mockBookingFindFirst.mockRejectedValueOnce(
      makeCodedError("Unique constraint", "P2002", "PrismaClientKnownRequestError")
    );
    const p2002 = await adminBookingByIdGet(
      new NextRequest("http://localhost/api/admin/bookings/ps-bhv-1001"),
      { params: Promise.resolve({ id: "ps-bhv-1001" }) }
    );
    expect(p2002.status).toBe(500);
  });

  it("POST /api/staff/jobs/[id]/transition enforces BEFORE/AFTER photo gates and DB 503", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: "staff_1",
      email: "staff@parkshine.in",
      name: "Ramesh",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });

    mockStaffAssignmentFindFirst.mockResolvedValueOnce({
      booking: {
        id: "bkg_1",
        bookingCode: "PS-BHV-1001",
        status: BookingStatus.ASSIGNED,
        photos: [],
        payments: [],
        customer: { id: "c1", name: "Aarav", phone: "9876543210" },
        location: { id: "loc_1", name: "BHIVE", address: "Brigade" },
        service: { id: "svc_1", name: "Exterior", durationMinutes: 25 },
        vehicle: { registrationNumber: "KA01AB1234", make: null, model: null, color: null, vehicleType: "HATCHBACK" },
        parkingBay: null,
        assignment: { id: "a1", staffId: "staff_1", assignedAt: new Date(), notes: null },
      },
    });
    const missingBefore = await staffTransitionPost(
      new NextRequest("http://localhost/api/staff/jobs/bkg_1/transition", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "START_WASH" }),
      }),
      { params: Promise.resolve({ id: "bkg_1" }) }
    );
    expect(missingBefore.status).toBe(400);
    expect((await missingBefore.json()).error.code).toBe("BEFORE_PHOTO_REQUIRED");

    mockStaffAssignmentFindFirst.mockResolvedValueOnce({
      booking: {
        id: "bkg_1",
        bookingCode: "PS-BHV-1001",
        status: BookingStatus.IN_PROGRESS,
        photos: [{ id: "p1", type: PhotoType.BEFORE, caption: null, createdAt: new Date() }],
        payments: [],
        customer: { id: "c1", name: "Aarav", phone: "9876543210" },
        location: { id: "loc_1", name: "BHIVE", address: "Brigade" },
        service: { id: "svc_1", name: "Exterior", durationMinutes: 25 },
        vehicle: { registrationNumber: "KA01AB1234", make: null, model: null, color: null, vehicleType: "HATCHBACK" },
        parkingBay: null,
        assignment: { id: "a1", staffId: "staff_1", assignedAt: new Date(), notes: null },
      },
    });
    const missingAfter = await staffTransitionPost(
      new NextRequest("http://localhost/api/staff/jobs/bkg_1/transition", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "COMPLETE_WASH" }),
      }),
      { params: Promise.resolve({ id: "bkg_1" }) }
    );
    expect(missingAfter.status).toBe(400);
    expect((await missingAfter.json()).error.code).toBe("AFTER_PHOTO_REQUIRED");

    mockStaffAssignmentFindFirst.mockRejectedValueOnce(
      makeCodedError("connect ECONNREFUSED", "ECONNREFUSED")
    );
    const dbDown = await staffTransitionPost(
      new NextRequest("http://localhost/api/staff/jobs/bkg_1/transition", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "START_WASH" }),
      }),
      { params: Promise.resolve({ id: "bkg_1" }) }
    );
    expect(dbDown.status).toBe(503);
  });
});
