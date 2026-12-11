import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import { logAudit } from "@/server/services/audit";
import { invalidateLocationCache } from "@/server/services/location";
import {
  apiError,
  getClientIp,
  handleAdminApiError,
  parseJsonBody,
  requireAdminSession,
} from "@/app/api/admin/_lib";

const createServiceSchema = z.object({
  organizationId: z.string().trim().min(1).optional(),
  name: z.string().trim().min(2, "Service name must be at least 2 characters").max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens")
    .optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  pricePaise: z.number().int().positive("Price must be positive (in paise)"),
  durationMinutes: z.number().int().min(5, "Duration must be at least 5 minutes").max(480),
  isRecurringPlan: z.boolean().optional(),
  washesPerMonth: z.number().int().positive().max(31).optional().nullable(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const updateServiceSchema = z.object({
  id: z.string().trim().min(1, "Service id is required"),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  pricePaise: z.number().int().positive("Price must be positive (in paise)").optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  isRecurringPlan: z.boolean().optional(),
  washesPerMonth: z.number().int().positive().max(31).optional().nullable(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

function slugifyServiceName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function GET() {
  try {
    await requireAdminSession();

    const [services, organizations] = await Promise.all([
      prisma.service.findMany({
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          _count: { select: { bookings: true } },
        },
      }),
      prisma.organization.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, slug: true },
      }),
    ]);

    return NextResponse.json({ data: { services, organizations } });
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

    const parsed = createServiceSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid service payload",
        400
      );
    }

    const input = parsed.data;
    let organizationId = input.organizationId;
    if (!organizationId) {
      const defaultOrg = await prisma.organization.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (!defaultOrg) {
        return apiError("NOT_FOUND", "No organization found", 404);
      }
      organizationId = defaultOrg.id;
    }

    const baseSlug = input.slug || slugifyServiceName(input.name);
    if (!baseSlug) {
      return apiError("VALIDATION_ERROR", "Unable to generate valid slug", 400);
    }

    const existingSlug = await prisma.service.findUnique({
      where: { slug: baseSlug },
      select: { id: true },
    });
    if (existingSlug) {
      return apiError("CONFLICT", `Service slug "${baseSlug}" already exists`, 409);
    }

    const ipAddress = getClientIp(request);

    const service = await prisma.$transaction(async (tx) => {
      const created = await tx.service.create({
        data: {
          organizationId,
          name: input.name,
          slug: baseSlug,
          description: input.description ?? null,
          pricePaise: input.pricePaise,
          durationMinutes: input.durationMinutes,
          isRecurringPlan: input.isRecurringPlan ?? false,
          washesPerMonth:
            input.isRecurringPlan ? (input.washesPerMonth ?? 4) : null,
          isActive: input.isActive ?? true,
          sortOrder: input.sortOrder ?? 0,
        },
      });

      await logAudit(
        {
          actorId: admin.id,
          action: "SERVICE_CREATED",
          entityType: "SERVICE",
          entityId: created.id,
          metadata: {
            name: created.name,
            slug: created.slug,
            pricePaise: created.pricePaise,
            durationMinutes: created.durationMinutes,
            isActive: created.isActive,
          },
          ipAddress,
        },
        tx
      );

      return created;
    });

    invalidateLocationCache();

    return NextResponse.json({ data: { service } }, { status: 201 });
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

    const parsed = updateServiceSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid service update payload",
        400
      );
    }

    const input = parsed.data;
    const existing = await prisma.service.findUnique({
      where: { id: input.id },
    });
    if (!existing) {
      return apiError("NOT_FOUND", "Service not found", 404);
    }

    const ipAddress = getClientIp(request);

    const updated = await prisma.$transaction(async (tx) => {
      const svc = await tx.service.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.pricePaise !== undefined
            ? { pricePaise: input.pricePaise }
            : {}),
          ...(input.durationMinutes !== undefined
            ? { durationMinutes: input.durationMinutes }
            : {}),
          ...(input.isRecurringPlan !== undefined
            ? { isRecurringPlan: input.isRecurringPlan }
            : {}),
          ...(input.washesPerMonth !== undefined
            ? { washesPerMonth: input.washesPerMonth }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
        },
      });

      await logAudit(
        {
          actorId: admin.id,
          action: "SERVICE_UPDATED",
          entityType: "SERVICE",
          entityId: svc.id,
          metadata: {
            before: {
              name: existing.name,
              pricePaise: existing.pricePaise,
              durationMinutes: existing.durationMinutes,
              isActive: existing.isActive,
            },
            after: {
              name: svc.name,
              pricePaise: svc.pricePaise,
              durationMinutes: svc.durationMinutes,
              isActive: svc.isActive,
            },
          },
          ipAddress,
        },
        tx
      );

      return svc;
    });

    invalidateLocationCache();

    return NextResponse.json({ data: { service: updated } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
