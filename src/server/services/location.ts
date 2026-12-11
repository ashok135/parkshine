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

const LOCATION_CACHE_TTL_MS = 60_000;

interface CacheEntry {
  value: ActiveLocationWithDetails;
  expiresAt: number;
}

const locationCache = new Map<string, CacheEntry>();
const inFlightLookups = new Map<
  string,
  Promise<ActiveLocationWithDetails | null>
>();
let cacheEpoch = 0;

function isTestCacheBypassEnabled(): boolean {
  return process.env.VITEST === "true" || process.env.NODE_ENV === "test";
}

/**
 * Clears cached location entries (either a specific normalized slug or all
 * cached locations) so admin updates to services or schedules take effect
 * immediately.
 */
export function invalidateLocationCache(slug?: string): void {
  cacheEpoch += 1;

  if (typeof slug === "string") {
    const normalizedSlug = slug.trim().toLowerCase();
    if (normalizedSlug) {
      locationCache.delete(normalizedSlug);
      inFlightLookups.delete(normalizedSlug);
    }
    return;
  }

  locationCache.clear();
  inFlightLookups.clear();
}

async function fetchActiveLocationBySlug(
  normalizedSlug: string
): Promise<ActiveLocationWithDetails | null> {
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

  if (isTestCacheBypassEnabled()) {
    return fetchActiveLocationBySlug(normalizedSlug);
  }

  const now = performance.now();
  const cached = locationCache.get(normalizedSlug);
  if (cached) {
    if (cached.expiresAt > now) {
      return cached.value;
    }
    locationCache.delete(normalizedSlug);
  }

  const existingInFlight = inFlightLookups.get(normalizedSlug);
  if (existingInFlight) {
    return existingInFlight;
  }

  const lookupEpoch = cacheEpoch;
  const lookupPromise = fetchActiveLocationBySlug(normalizedSlug)
    .then((result) => {
      if (result !== null && lookupEpoch === cacheEpoch) {
        locationCache.set(normalizedSlug, {
          value: result,
          expiresAt: performance.now() + LOCATION_CACHE_TTL_MS,
        });
      }
      return result;
    })
    .finally(() => {
      if (inFlightLookups.get(normalizedSlug) === lookupPromise) {
        inFlightLookups.delete(normalizedSlug);
      }
    });

  inFlightLookups.set(normalizedSlug, lookupPromise);
  return lookupPromise;
}
