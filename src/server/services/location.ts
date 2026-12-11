import {
  Location,
  LocationSchedule,
  Service,
  prisma,
} from "@/server/db/prisma";

export interface ActiveLocationWithDetails {
  location: Location;
  services: Service[];
  schedules: LocationSchedule[];
}

/**
 * Resolves an active location by its unique slug along with its ordered
 * schedules and its organization's active services. Returns null if not found
 * or inactive.
 */
export async function resolveActiveLocationBySlug(
  slug: string
): Promise<ActiveLocationWithDetails | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!normalizedSlug) {
    return null;
  }

  const locationRecord = await prisma.location.findFirst({
    where: {
      slug: normalizedSlug,
      isActive: true,
    },
    include: {
      schedules: {
        orderBy: { dayOfWeek: "asc" },
      },
      organization: {
        include: {
          services: {
            where: { isActive: true },
            orderBy: { sortOrder: "asc" },
          },
        },
      },
    },
  });

  if (!locationRecord) {
    return null;
  }

  const { schedules, organization, ...location } = locationRecord;

  return {
    location,
    services: organization.services,
    schedules,
  };
}
