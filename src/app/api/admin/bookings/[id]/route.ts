import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db/prisma";
import {
  apiError,
  handleAdminApiError,
  requireAdminSession,
} from "@/app/api/admin/_lib";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminSession();
    const { id } = await context.params;

    const normalizedCode = id.trim().toUpperCase();

    const booking = await prisma.booking.findFirst({
      where: {
        OR: [{ id }, { bookingCode: normalizedCode }],
      },
      include: {
        location: {
          select: { id: true, name: true, slug: true, address: true },
        },
        service: {
          select: {
            id: true,
            name: true,
            description: true,
            durationMinutes: true,
            pricePaise: true,
            isRecurringPlan: true,
          },
        },
        customer: {
          select: { id: true, name: true, email: true, phone: true },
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
          include: {
            staff: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                isActive: true,
              },
            },
            assignedBy: {
              select: { id: true, name: true },
            },
          },
        },
        photos: {
          orderBy: { createdAt: "asc" },
          include: {
            uploadedBy: {
              select: { id: true, name: true, role: true },
            },
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
        },
        statusHistory: {
          orderBy: { createdAt: "desc" },
          include: {
            changedBy: {
              select: { id: true, name: true, role: true },
            },
          },
        },
      },
    });

    if (!booking) {
      return apiError("NOT_FOUND", "Booking not found", 404);
    }

    return NextResponse.json({ data: { booking } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
