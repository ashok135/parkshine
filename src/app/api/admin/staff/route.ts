import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BookingStatus, UserRole, prisma } from "@/server/db/prisma";
import { hashPassword } from "@/server/auth/password";
import { logAudit } from "@/server/services/audit";
import {
  apiError,
  getClientIp,
  handleAdminApiError,
  parseJsonBody,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const createStaffSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  phone: z.string().trim().min(8, "Valid phone number is required").max(20).optional().nullable(),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
  locationId: z.string().trim().min(1).optional().nullable(),
  isActive: z.boolean().optional(),
});

const updateStaffSchema = z.object({
  id: z.string().trim().min(1, "Staff user id is required"),
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().min(8).max(20).optional().nullable(),
  locationId: z.string().trim().min(1).optional().nullable(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(100).optional(),
});

export async function GET() {
  try {
    await requireAdminSession();

    const [staffUsers, locations, activeAssignments] = await Promise.all([
      prisma.user.findMany({
        where: { role: UserRole.STAFF },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          locationId: true,
          isActive: true,
          createdAt: true,
          location: {
            select: { id: true, name: true, slug: true },
          },
          _count: {
            select: { staffAssignments: true },
          },
        },
      }),
      prisma.location.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, slug: true },
      }),
      prisma.staffAssignment.groupBy({
        by: ["staffId"],
        where: {
          booking: {
            status: {
              in: [BookingStatus.ASSIGNED, BookingStatus.IN_PROGRESS],
            },
          },
        },
        _count: { _all: true },
      }),
    ]);

    const activeCountMap = new Map(
      activeAssignments.map((item) => [item.staffId, item._count._all])
    );

    const staff = staffUsers.map((user) => ({
      ...user,
      activeJobsCount: activeCountMap.get(user.id) ?? 0,
      totalAssignmentsCount: user._count.staffAssignments,
    }));

    return NextResponse.json({ data: { staff, locations } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminSession();
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = createStaffSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid staff payload",
        400
      );
    }

    const input = parsed.data;
    const normalizedPhone = input.phone?.trim() || null;

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { email: input.email },
          ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
        ],
      },
      select: { id: true, email: true, phone: true },
    });

    if (existingUser) {
      if (existingUser.email === input.email) {
        return apiError("CONFLICT", "A user with this email already exists", 409);
      }
      return apiError("CONFLICT", "A user with this phone already exists", 409);
    }

    if (input.locationId) {
      const location = await prisma.location.findUnique({
        where: { id: input.locationId },
        select: { id: true },
      });
      if (!location) {
        return apiError("NOT_FOUND", "Selected location not found", 404);
      }
    }

    const passwordHash = await hashPassword(input.password);
    const ipAddress = getClientIp(request);

    const createdStaff = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          phone: normalizedPhone,
          passwordHash,
          role: UserRole.STAFF,
          locationId: input.locationId ?? null,
          isActive: input.isActive ?? true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          locationId: true,
          isActive: true,
          createdAt: true,
          location: { select: { id: true, name: true, slug: true } },
        },
      });

      await logAudit(
        {
          actorId: admin.id,
          action: "STAFF_CREATED",
          entityType: "USER",
          entityId: user.id,
          metadata: {
            name: user.name,
            email: user.email,
            locationId: user.locationId,
            isActive: user.isActive,
          },
          ipAddress,
        },
        tx
      );

      return user;
    });

    return NextResponse.json({ data: { staff: createdStaff } }, { status: 201 });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireAdminSession();
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = updateStaffSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid staff update payload",
        400
      );
    }

    const input = parsed.data;
    const existing = await prisma.user.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        locationId: true,
        isActive: true,
      },
    });

    if (!existing || existing.role !== UserRole.STAFF) {
      return apiError("NOT_FOUND", "Staff member not found", 404);
    }

    const normalizedPhone =
      input.phone !== undefined ? input.phone?.trim() || null : undefined;

    if (normalizedPhone && normalizedPhone !== existing.phone) {
      const phoneConflict = await prisma.user.findUnique({
        where: { phone: normalizedPhone },
        select: { id: true },
      });
      if (phoneConflict && phoneConflict.id !== existing.id) {
        return apiError("CONFLICT", "Phone number already in use", 409);
      }
    }

    const passwordHash = input.password
      ? await hashPassword(input.password)
      : undefined;
    const ipAddress = getClientIp(request);

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
          ...(input.locationId !== undefined
            ? { locationId: input.locationId }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(passwordHash !== undefined ? { passwordHash } : {}),
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          locationId: true,
          isActive: true,
          createdAt: true,
          location: { select: { id: true, name: true, slug: true } },
        },
      });

      await logAudit(
        {
          actorId: admin.id,
          action: "STAFF_UPDATED",
          entityType: "USER",
          entityId: user.id,
          metadata: {
            isActiveBefore: existing.isActive,
            isActiveAfter: user.isActive,
            passwordReset: Boolean(input.password),
            locationId: user.locationId,
          },
          ipAddress,
        },
        tx
      );

      return user;
    });

    return NextResponse.json({ data: { staff: updated } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
