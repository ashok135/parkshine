import { prisma } from "@/server/db/prisma";
import { getMobileLookupVariants } from "@/server/auth/customer-otp";

export interface CustomerProfilePayload {
  mobile: string;
  customer: {
    id: string;
    fullName: string;
    mobile: string;
  } | null;
  vehicles: Array<{
    id: string;
    registrationNumber: string;
    vehicleType: string;
    make: string;
    model: string;
    colour: string;
  }>;
  lastParkingBay: {
    floor: string;
    bayNumber: string;
    landmark: string | null;
  } | null;
  washHistory: Array<{
    id: string;
    bookingCode: string;
    status: string;
    scheduledStart: string;
    scheduledEnd: string;
    pricePaise: number;
    serviceName: string;
    serviceSlug: string;
    locationName: string;
    vehicleRegistration: string;
    vehicleLabel: string;
    bayLabel: string;
    photoCount: number;
  }>;
}

export async function getVerifiedCustomerProfile(
  mobile10: string
): Promise<CustomerProfilePayload> {
  const variants = getMobileLookupVariants(mobile10);

  const user = await prisma.user.findFirst({
    where: {
      phone: { in: variants },
    },
    select: {
      id: true,
      name: true,
      phone: true,
      vehicles: {
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: {
          id: true,
          registrationNumber: true,
          vehicleType: true,
          make: true,
          model: true,
          color: true,
        },
      },
      bookings: {
        orderBy: { scheduledStart: "desc" },
        take: 15,
        select: {
          id: true,
          bookingCode: true,
          status: true,
          scheduledStart: true,
          scheduledEnd: true,
          pricePaise: true,
          bayLabel: true,
          service: {
            select: {
              name: true,
              slug: true,
            },
          },
          location: {
            select: {
              name: true,
            },
          },
          vehicle: {
            select: {
              registrationNumber: true,
              make: true,
              model: true,
            },
          },
          parkingBay: {
            select: {
              code: true,
              level: true,
              zone: true,
            },
          },
          _count: {
            select: {
              photos: true,
            },
          },
        },
      },
    },
  });

  if (!user) {
    return {
      mobile: mobile10,
      customer: null,
      vehicles: [],
      lastParkingBay: null,
      washHistory: [],
    };
  }

  const latestBooking = user.bookings[0];
  const latestBay = latestBooking?.parkingBay ?? null;
  const bayParts = latestBay?.code ? latestBay.code.split("-") : [];
  const derivedFloor = latestBay?.level ?? bayParts[0] ?? "";
  const derivedBayNumber =
    bayParts.length > 1 ? bayParts.slice(1).join("-") : (latestBay?.code ?? "");

  return {
    mobile: mobile10,
    customer: {
      id: user.id,
      fullName: user.name,
      mobile: user.phone ?? mobile10,
    },
    vehicles: user.vehicles.map((v) => ({
      id: v.id,
      registrationNumber: v.registrationNumber,
      vehicleType: v.vehicleType,
      make: v.make ?? "",
      model: v.model ?? "",
      colour: v.color ?? "",
    })),
    lastParkingBay: latestBay
      ? {
          floor: derivedFloor,
          bayNumber: derivedBayNumber,
          landmark: latestBay.zone,
        }
      : null,
    washHistory: user.bookings.map((b) => ({
      id: b.id,
      bookingCode: b.bookingCode,
      status: b.status,
      scheduledStart: b.scheduledStart.toISOString(),
      scheduledEnd: b.scheduledEnd.toISOString(),
      pricePaise: b.pricePaise,
      serviceName: b.service.name,
      serviceSlug: b.service.slug,
      locationName: b.location.name,
      vehicleRegistration: b.vehicle.registrationNumber,
      vehicleLabel:
        [b.vehicle.make, b.vehicle.model].filter(Boolean).join(" ") ||
        b.vehicle.registrationNumber,
      bayLabel: b.bayLabel ?? b.parkingBay?.code ?? "Parking Bay",
      photoCount: b._count.photos,
    })),
  };
}
