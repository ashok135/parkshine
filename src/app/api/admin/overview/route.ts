import { NextRequest, NextResponse } from "next/server";
import { BookingStatus, PaymentStatus, prisma } from "@/server/db/prisma";
import {
  getIstDayBounds,
  handleAdminApiError,
  requireAdminSession,
} from "@/app/api/admin/_lib";

export async function GET(request: NextRequest) {
  try {
    await requireAdminSession();

    const locationId = request.nextUrl.searchParams.get("locationId")?.trim() || undefined;
    const { dateKey: todayIst, start: todayStart, end: todayEnd } = getIstDayBounds();

    const bookingLocationFilter = locationId ? { locationId } : {};

    const [
      todayCount,
      upcomingCount,
      statusGroups,
      paidRevenueAgg,
      todayRevenueAgg,
      serviceGroups,
      services,
      recentBookings,
    ] = await Promise.all([
      prisma.booking.count({
        where: {
          ...bookingLocationFilter,
          scheduledStart: { gte: todayStart, lte: todayEnd },
          status: { notIn: [BookingStatus.CANCELLED, BookingStatus.REJECTED] },
        },
      }),
      prisma.booking.count({
        where: {
          ...bookingLocationFilter,
          scheduledStart: { gte: todayStart },
          status: {
            in: [
              BookingStatus.PENDING,
              BookingStatus.CONFIRMED,
              BookingStatus.ASSIGNED,
            ],
          },
        },
      }),
      prisma.booking.groupBy({
        by: ["status"],
        where: bookingLocationFilter,
        _count: { _all: true },
      }),
      prisma.payment.aggregate({
        where: {
          status: PaymentStatus.PAID,
          ...(locationId ? { booking: { locationId } } : {}),
        },
        _sum: { amountPaise: true },
      }),
      prisma.payment.aggregate({
        where: {
          status: PaymentStatus.PAID,
          paidAt: { gte: todayStart, lte: todayEnd },
          ...(locationId ? { booking: { locationId } } : {}),
        },
        _sum: { amountPaise: true },
      }),
      prisma.booking.groupBy({
        by: ["serviceId"],
        where: {
          ...bookingLocationFilter,
          status: { notIn: [BookingStatus.CANCELLED, BookingStatus.REJECTED] },
        },
        _count: { _all: true },
        _sum: { pricePaise: true },
      }),
      prisma.service.findMany({
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true, pricePaise: true, isActive: true },
      }),
      prisma.booking.findMany({
        where: bookingLocationFilter,
        take: 6,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          bookingCode: true,
          status: true,
          scheduledStart: true,
          pricePaise: true,
          bayLabel: true,
          customer: { select: { id: true, name: true, phone: true } },
          service: { select: { id: true, name: true } },
          vehicle: { select: { registrationNumber: true } },
          assignment: {
            select: {
              staff: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    const statusCountMap = new Map<BookingStatus, number>();
    for (const group of statusGroups) {
      statusCountMap.set(group.status, group._count._all);
    }

    const completedCount = statusCountMap.get(BookingStatus.COMPLETED) ?? 0;
    const cancelledCount =
      (statusCountMap.get(BookingStatus.CANCELLED) ?? 0) +
      (statusCountMap.get(BookingStatus.REJECTED) ?? 0);
    const awaitingPaymentCount =
      statusCountMap.get(BookingStatus.AWAITING_PAYMENT) ?? 0;

    const serviceMap = new Map(services.map((s) => [s.id, s]));
    const serviceDistribution = serviceGroups
      .map((group) => {
        const svc = serviceMap.get(group.serviceId);
        return {
          serviceId: group.serviceId,
          serviceName: svc?.name ?? "Unknown Service",
          count: group._count._all,
          bookedValuePaise: group._sum.pricePaise ?? 0,
        };
      })
      .sort((a, b) => b.count - a.count);

    return NextResponse.json({
      data: {
        todayIst,
        todayCount,
        upcomingCount,
        completedCount,
        cancelledCount,
        awaitingPaymentCount,
        totalRevenuePaise: paidRevenueAgg._sum.amountPaise ?? 0,
        todayRevenuePaise: todayRevenueAgg._sum.amountPaise ?? 0,
        serviceDistribution,
        recentBookings,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
