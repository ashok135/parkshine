import { NextRequest, NextResponse } from "next/server";
import { Prisma, UserRole, prisma } from "@/server/db/prisma";
import {
  handleAdminApiError,
  requireAdminSession,
} from "@/app/api/admin/_lib";

export async function GET(request: NextRequest) {
  try {
    await requireAdminSession();

    const search = request.nextUrl.searchParams.get("search")?.trim();

    const where: Prisma.UserWhereInput = {
      role: UserRole.CUSTOMER,
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        {
          vehicles: {
            some: {
              registrationNumber: { contains: search, mode: "insensitive" },
            },
          },
        },
      ];
    }

    const customers = await prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 150,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        createdAt: true,
        vehicles: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            registrationNumber: true,
            make: true,
            model: true,
            color: true,
            vehicleType: true,
          },
        },
        _count: {
          select: { bookings: true },
        },
        bookings: {
          take: 1,
          orderBy: { scheduledStart: "desc" },
          select: {
            id: true,
            bookingCode: true,
            status: true,
            scheduledStart: true,
          },
        },
      },
    });

    const formatted = customers.map((customer) => ({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      isActive: customer.isActive,
      createdAt: customer.createdAt,
      vehicles: customer.vehicles,
      bookingCount: customer._count.bookings,
      latestBooking: customer.bookings[0] ?? null,
    }));

    return NextResponse.json({ data: { customers: formatted } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
