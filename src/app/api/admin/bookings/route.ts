import { NextRequest, NextResponse } from "next/server";
import { BookingStatus, Prisma, prisma } from "@/server/db/prisma";
import {
  apiError,
  getIstDayBounds,
  handleAdminApiError,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const VALID_STATUSES = new Set<string>(Object.values(BookingStatus));

export async function GET(request: NextRequest) {
  try {
    await requireAdminSession();

    const params = request.nextUrl.searchParams;
    const dateParam = params.get("date")?.trim();
    const statusParam = params.get("status")?.trim();
    const serviceIdParam = params.get("serviceId")?.trim();
    const staffIdParam = params.get("staffId")?.trim();
    const searchParam = params.get("search")?.trim();
    const locationIdParam = params.get("locationId")?.trim();

    const where: Prisma.BookingWhereInput = {};

    if (dateParam) {
      try {
        const { start, end } = getIstDayBounds(dateParam);
        where.scheduledStart = { gte: start, lte: end };
      } catch {
        return apiError(
          "INVALID_DATE",
          "date query parameter must be in YYYY-MM-DD format",
          400
        );
      }
    }

    if (statusParam && statusParam !== "ALL") {
      if (!VALID_STATUSES.has(statusParam)) {
        return apiError("INVALID_STATUS", "Invalid booking status filter", 400);
      }
      where.status = statusParam as BookingStatus;
    }

    if (serviceIdParam && serviceIdParam !== "ALL") {
      where.serviceId = serviceIdParam;
    }

    if (locationIdParam && locationIdParam !== "ALL") {
      where.locationId = locationIdParam;
    }

    if (staffIdParam && staffIdParam !== "ALL") {
      if (staffIdParam === "UNASSIGNED") {
        where.assignment = { is: null };
      } else {
        where.assignment = { is: { staffId: staffIdParam } };
      }
    }

    if (searchParam) {
      where.OR = [
        { bookingCode: { contains: searchParam, mode: "insensitive" } },
        { bayLabel: { contains: searchParam, mode: "insensitive" } },
        { customer: { name: { contains: searchParam, mode: "insensitive" } } },
        { customer: { phone: { contains: searchParam, mode: "insensitive" } } },
        {
          vehicle: {
            registrationNumber: { contains: searchParam, mode: "insensitive" },
          },
        },
      ];
    }

    const bookings = await prisma.booking.findMany({
      where,
      orderBy: [{ scheduledStart: "desc" }, { createdAt: "desc" }],
      take: 150,
      select: {
        id: true,
        bookingCode: true,
        status: true,
        scheduledStart: true,
        scheduledEnd: true,
        pricePaise: true,
        bayLabel: true,
        notes: true,
        createdAt: true,
        location: {
          select: { id: true, name: true, slug: true },
        },
        service: {
          select: { id: true, name: true, durationMinutes: true, pricePaise: true },
        },
        customer: {
          select: { id: true, name: true, phone: true, email: true },
        },
        vehicle: {
          select: {
            id: true,
            registrationNumber: true,
            make: true,
            model: true,
            color: true,
            vehicleType: true,
          },
        },
        parkingBay: {
          select: { id: true, code: true, level: true, zone: true },
        },
        assignment: {
          select: {
            id: true,
            assignedAt: true,
            staff: {
              select: { id: true, name: true, phone: true, isActive: true },
            },
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            amountPaise: true,
            method: true,
            status: true,
            paidAt: true,
          },
        },
        _count: {
          select: { photos: true },
        },
      },
    });

    return NextResponse.json({ data: { bookings } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
