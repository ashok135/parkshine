import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { UserRole } from "../src/generated/prisma/enums";
import { hashBookingToken } from "@/server/auth/booking-token";

const {
  mockGetSessionUser,
  mockBookingFindUnique,
  mockPhotoFindUnique,
  mockStaffAssignmentFindMany,
  mockBookingCount,
  mockBookingGroupBy,
  mockBookingFindMany,
  mockPaymentAggregate,
  mockServiceFindMany,
  mockReadPrivatePhoto,
} = vi.hoisted(() => ({
  mockGetSessionUser: vi.fn(),
  mockBookingFindUnique: vi.fn(),
  mockPhotoFindUnique: vi.fn(),
  mockStaffAssignmentFindMany: vi.fn(),
  mockBookingCount: vi.fn(),
  mockBookingGroupBy: vi.fn(),
  mockBookingFindMany: vi.fn(),
  mockPaymentAggregate: vi.fn(),
  mockServiceFindMany: vi.fn(),
  mockReadPrivatePhoto: vi.fn(),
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
      booking: {
        findUnique: mockBookingFindUnique,
        count: mockBookingCount,
        groupBy: mockBookingGroupBy,
        findMany: mockBookingFindMany,
      },
      bookingPhoto: {
        findUnique: mockPhotoFindUnique,
      },
      staffAssignment: {
        findMany: mockStaffAssignmentFindMany,
      },
      payment: {
        aggregate: mockPaymentAggregate,
      },
      service: {
        findMany: mockServiceFindMany,
      },
    },
  };
});

vi.mock("@/server/storage", async () => {
  const actual = await vi.importActual<typeof import("@/server/storage")>(
    "@/server/storage"
  );
  return {
    ...actual,
    readPrivatePhoto: mockReadPrivatePhoto,
  };
});

import { GET as adminOverviewGet } from "@/app/api/admin/overview/route";
import { GET as staffJobsGet } from "@/app/api/staff/jobs/route";
import { GET as bookingByCodeGet } from "@/app/api/bookings/[code]/route";
import { GET as photoByIdGet } from "@/app/api/photos/[photoId]/route";

describe("API RBAC & IDOR boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated and non-ADMIN users from /api/admin/overview", async () => {
    mockGetSessionUser.mockResolvedValue(null);
    const unauthRes = await adminOverviewGet(
      new NextRequest("http://localhost/api/admin/overview")
    );
    expect(unauthRes.status).toBe(401);

    mockGetSessionUser.mockResolvedValue({
      id: "staff_1",
      email: "staff1@parkshine.in",
      name: "Ramesh",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });
    const staffRes = await adminOverviewGet(
      new NextRequest("http://localhost/api/admin/overview")
    );
    expect(staffRes.status).toBe(403);
  });

  it("blocks unauthenticated and ADMIN users from /api/staff/jobs", async () => {
    mockGetSessionUser.mockResolvedValue(null);
    const unauthRes = await staffJobsGet();
    expect(unauthRes.status).toBe(401);

    mockGetSessionUser.mockResolvedValue({
      id: "admin_1",
      email: "admin@parkshine.in",
      name: "Admin",
      role: UserRole.ADMIN,
      locationId: "loc_1",
    });
    const adminRes = await staffJobsGet();
    expect(adminRes.status).toBe(403);
  });

  it("enforces token/role authorization on /api/bookings/[code]", async () => {
    const validToken = "secret-booking-token-123";
    mockBookingFindUnique.mockResolvedValue({
      id: "bkg_1",
      bookingCode: "PS-BHV-1001",
      accessTokenHash: hashBookingToken(validToken),
      status: "CONFIRMED",
      scheduledStart: new Date("2026-12-14T04:00:00Z"),
      scheduledEnd: new Date("2026-12-14T04:25:00Z"),
      pricePaise: 29900,
      bayLabel: "B1-12",
      notes: null,
      cancellationReason: null,
      createdAt: new Date("2026-12-14T03:00:00Z"),
      updatedAt: new Date("2026-12-14T03:00:00Z"),
      location: {
        id: "loc_1",
        name: "BHIVE Brigade",
        slug: "bhive-brigade",
        address: "Brigade Road",
        timezone: "Asia/Kolkata",
      },
      service: {
        id: "svc_1",
        name: "Exterior Waterless",
        slug: "exterior-waterless",
        description: null,
        pricePaise: 29900,
        durationMinutes: 25,
        isRecurringPlan: false,
        washesPerMonth: null,
      },
      customer: { id: "cust_1", name: "Aarav", phone: "9876543210" },
      vehicle: {
        id: "veh_1",
        registrationNumber: "KA01AB1234",
        make: "Hyundai",
        model: "i20",
        color: "White",
        vehicleType: "HATCHBACK",
      },
      parkingBay: { id: "bay_1", code: "B1-12", level: "B1", zone: null },
      assignment: {
        staffId: "staff_assigned",
        assignedAt: new Date("2026-12-14T03:10:00Z"),
        staff: { id: "staff_assigned", name: "Ramesh", phone: null },
      },
      photos: [],
      payments: [],
      statusHistory: [],
      childBookings: [],
    });

    // Unauthenticated + no token -> 401
    mockGetSessionUser.mockResolvedValue(null);
    const noTokenRes = await bookingByCodeGet(
      new NextRequest("http://localhost/api/bookings/PS-BHV-1001"),
      { params: Promise.resolve({ code: "PS-BHV-1001" }) }
    );
    expect(noTokenRes.status).toBe(401);

    // Wrong token -> 401
    const badTokenRes = await bookingByCodeGet(
      new NextRequest(
        "http://localhost/api/bookings/PS-BHV-1001?token=wrong-token"
      ),
      { params: Promise.resolve({ code: "PS-BHV-1001" }) }
    );
    expect(badTokenRes.status).toBe(401);

    // Unassigned staff -> 401 (not authorized for this booking)
    mockGetSessionUser.mockResolvedValue({
      id: "staff_other",
      email: "staff2@parkshine.in",
      name: "Suresh",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });
    const otherStaffRes = await bookingByCodeGet(
      new NextRequest("http://localhost/api/bookings/PS-BHV-1001"),
      { params: Promise.resolve({ code: "PS-BHV-1001" }) }
    );
    expect(otherStaffRes.status).toBe(401);

    // Valid customer token -> 200
    mockGetSessionUser.mockResolvedValue(null);
    const validRes = await bookingByCodeGet(
      new NextRequest(
        `http://localhost/api/bookings/PS-BHV-1001?token=${validToken}`
      ),
      { params: Promise.resolve({ code: "PS-BHV-1001" }) }
    );
    expect(validRes.status).toBe(200);
  });

  it("enforces authorization on private photo proxy /api/photos/[photoId]", async () => {
    const validToken = "photo-token-xyz";
    mockPhotoFindUnique.mockResolvedValue({
      id: "photo_1",
      url: "bookings/bkg_1/before/sample.png",
      booking: {
        id: "bkg_1",
        accessTokenHash: hashBookingToken(validToken),
        assignment: { staffId: "staff_assigned" },
      },
    });
    mockReadPrivatePhoto.mockResolvedValue({
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      mimeType: "image/png",
      sizeBytes: 4,
    });

    // Unauthenticated without token -> 401
    mockGetSessionUser.mockResolvedValue(null);
    const unauthRes = await photoByIdGet(
      new NextRequest("http://localhost/api/photos/photo_1"),
      { params: Promise.resolve({ photoId: "photo_1" }) }
    );
    expect(unauthRes.status).toBe(401);

    // Unassigned staff -> 403
    mockGetSessionUser.mockResolvedValue({
      id: "staff_other",
      email: "staff2@parkshine.in",
      name: "Suresh",
      role: UserRole.STAFF,
      locationId: "loc_1",
    });
    const otherStaffRes = await photoByIdGet(
      new NextRequest("http://localhost/api/photos/photo_1"),
      { params: Promise.resolve({ photoId: "photo_1" }) }
    );
    expect(otherStaffRes.status).toBe(403);

    // Valid customer token -> 200 with Cache-Control: private, no-store
    mockGetSessionUser.mockResolvedValue(null);
    const okRes = await photoByIdGet(
      new NextRequest(
        `http://localhost/api/photos/photo_1?token=${validToken}`
      ),
      { params: Promise.resolve({ photoId: "photo_1" }) }
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("private, no-store");
  });
});
