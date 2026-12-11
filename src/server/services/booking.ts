import crypto from "node:crypto";
import {
  Booking,
  BookingStatus,
  Prisma,
  UserRole,
  prisma,
} from "@/server/db/prisma";
import { logAudit } from "@/server/services/audit";
import {
  addDaysToIstDateStr,
  countOverlappingBookings,
  getIstDayOfWeek,
  parseIstDateTime,
} from "@/server/services/availability";

export class BookingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingValidationError";
  }
}

export class BookingCapacityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingCapacityError";
  }
}

export interface CreateBookingInput {
  locationSlug: string;
  serviceId: string;
  dateStr: string; // YYYY-MM-DD in Asia/Kolkata
  slotTime: string; // HH:mm in Asia/Kolkata
  customerName: string;
  customerMobile: string;
  customerEmail?: string | null;
  vehicleRegistration: string;
  vehicleMake?: string | null;
  vehicleModel?: string | null;
  vehicleColor?: string | null;
  vehicleType?: string | null;
  floor?: string | null;
  bayNumber: string;
  notes?: string | null;
  idempotencyKey?: string | null;
  ipAddress?: string | null;
}

export interface CreateBookingResult {
  booking: Booking;
  childBookings: Booking[];
  accessToken: string | null;
  deduplicated: boolean;
  locationName?: string;
  serviceName?: string;
  assignedStaff?: {
    id: string;
    name: string;
    phone: string | null;
  } | null;
}

const BOOKING_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const MAX_SERIALIZATION_RETRIES = 4;

function normalizeMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, "");
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+${digits}`;
  }
  if (digits.length >= 10) {
    return `+${digits}`;
  }
  throw new BookingValidationError("Invalid customer mobile number.");
}

function normalizeRegistration(reg: string): string {
  const normalized = reg.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized.length < 4) {
    throw new BookingValidationError("Invalid vehicle registration number.");
  }
  return normalized;
}

function generateRawToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

function hashAccessToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

async function generateUniqueBookingCode(
  tx: Prisma.TransactionClient
): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    let suffix = "";
    for (let i = 0; i < 4; i++) {
      suffix +=
        BOOKING_CODE_ALPHABET[
          crypto.randomInt(0, BOOKING_CODE_ALPHABET.length)
        ];
    }
    const candidate = `PS-BHV-${suffix}`;
    const existing = await tx.booking.findUnique({
      where: { bookingCode: candidate },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
  }
  throw new Error("Failed to generate a unique booking code.");
}

function isSerializationConflict(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  ) {
    return true;
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("could not serialize access") ||
      msg.includes("deadlock detected") ||
      msg.includes("40001")
    );
  }
  return false;
}

function parseHHmmToMinutes(timeHHmm: string): number {
  const [h, m] = timeHHmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Creates a booking (or 4 weekly occurrences for a recurring Monthly Plan)
 * inside a Serializable transaction with automatic retry on serialization
 * conflicts, idempotency deduplication, capacity verification, and audit logging.
 */
export async function createBooking(
  input: CreateBookingInput
): Promise<CreateBookingResult> {
  const normalizedMobile = normalizeMobile(input.customerMobile);
  const normalizedReg = normalizeRegistration(input.vehicleRegistration);
  const normalizedCustomerName = input.customerName.trim();
  if (!normalizedCustomerName) {
    throw new BookingValidationError("Customer name is required.");
  }

  const normalizedBayNumber = input.bayNumber.trim().toUpperCase();
  if (!normalizedBayNumber) {
    throw new BookingValidationError("Parking bay number is required.");
  }
  const normalizedFloor = input.floor?.trim().toUpperCase() || null;
  const bayCode = normalizedFloor
    ? `${normalizedFloor}-${normalizedBayNumber}`
    : normalizedBayNumber;
  const bayLabel = normalizedFloor
    ? `${normalizedFloor} / ${normalizedBayNumber}`
    : normalizedBayNumber;

  const idempotencyKey = input.idempotencyKey?.trim() || null;

  for (let attempt = 0; attempt <= MAX_SERIALIZATION_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          if (idempotencyKey) {
            const existing = await tx.booking.findUnique({
              where: { idempotencyKey },
              include: {
                childBookings: {
                  orderBy: { scheduledStart: "asc" },
                },
              },
            });
            if (existing) {
              const { childBookings, ...booking } = existing;
              return {
                booking,
                childBookings,
                accessToken: null,
                deduplicated: true,
              };
            }
          }

          const location = await tx.location.findFirst({
            where: {
              slug: input.locationSlug.trim().toLowerCase(),
              isActive: true,
            },
            include: {
              schedules: true,
            },
          });

          if (!location) {
            throw new BookingValidationError(
              `Active location not found: ${input.locationSlug}`
            );
          }

          const service = await tx.service.findFirst({
            where: {
              id: input.serviceId,
              organizationId: location.organizationId,
              isActive: true,
            },
          });

          if (!service) {
            throw new BookingValidationError(
              `Active service not found: ${input.serviceId}`
            );
          }

          const activeStaffCount = await tx.user.count({
            where: {
              locationId: location.id,
              role: UserRole.STAFF,
              isActive: true,
            },
          });

          const occurrenceCount = service.isRecurringPlan
            ? (service.washesPerMonth ?? 4)
            : 1;

          const now = new Date();
          const occurrenceSlots: Array<{
            dateStr: string;
            scheduledStart: Date;
            scheduledEnd: Date;
          }> = [];

          for (let i = 0; i < occurrenceCount; i++) {
            const occDateStr = addDaysToIstDateStr(input.dateStr, i * 7);
            const dayOfWeek = getIstDayOfWeek(occDateStr);
            const schedule = location.schedules.find(
              (s) => s.dayOfWeek === dayOfWeek
            );

            if (!schedule || !schedule.isOpen) {
              throw new BookingCapacityError(
                `Location is closed on ${occDateStr}.`
              );
            }

            const slotStartMin = parseHHmmToMinutes(input.slotTime);
            const openMin = parseHHmmToMinutes(schedule.openTime);
            const closeMin = parseHHmmToMinutes(schedule.closeTime);
            if (
              slotStartMin < openMin ||
              slotStartMin + service.durationMinutes > closeMin
            ) {
              throw new BookingValidationError(
                `Slot ${input.slotTime} is outside operating hours (${schedule.openTime}-${schedule.closeTime}).`
              );
            }

            const scheduledStart = parseIstDateTime(occDateStr, input.slotTime);
            if (scheduledStart.getTime() <= now.getTime()) {
              throw new BookingValidationError(
                `Selected slot (${occDateStr} ${input.slotTime}) is in the past.`
              );
            }

            const scheduledEnd = new Date(
              scheduledStart.getTime() + service.durationMinutes * 60_000
            );
            const bufferEnd = new Date(
              scheduledEnd.getTime() + schedule.bufferMinutes * 60_000
            );

            const effectiveCapacity = Math.min(
              schedule.maxConcurrentBookings,
              activeStaffCount
            );
            if (effectiveCapacity <= 0) {
              throw new BookingCapacityError(
                "No staff capacity is currently available at this location."
              );
            }

            const overlapping = await countOverlappingBookings(
              {
                locationId: location.id,
                scheduledStart,
                bufferEnd,
                bufferMinutes: schedule.bufferMinutes,
              },
              tx
            );

            if (overlapping >= effectiveCapacity) {
              throw new BookingCapacityError(
                `Slot ${input.slotTime} on ${occDateStr} is fully booked.`
              );
            }

            occurrenceSlots.push({
              dateStr: occDateStr,
              scheduledStart,
              scheduledEnd,
            });
          }

          // Upsert Customer by mobile
          let customer = await tx.user.findUnique({
            where: { phone: normalizedMobile },
          });

          if (!customer) {
            const digitsOnly = normalizedMobile.replace(/\D/g, "");
            const candidateEmail = input.customerEmail?.trim().toLowerCase();
            const syntheticEmail = `customer-${digitsOnly}@customer.parkshine.local`;

            let emailToUse = syntheticEmail;
            if (candidateEmail) {
              const emailOwner = await tx.user.findUnique({
                where: { email: candidateEmail },
                select: { id: true },
              });
              if (!emailOwner) {
                emailToUse = candidateEmail;
              }
            }

            customer = await tx.user.create({
              data: {
                phone: normalizedMobile,
                email: emailToUse,
                name: normalizedCustomerName,
                passwordHash: `!${crypto.randomBytes(16).toString("hex")}`,
                role: UserRole.CUSTOMER,
                isActive: true,
              },
            });
          } else if (customer.name !== normalizedCustomerName) {
            customer = await tx.user.update({
              where: { id: customer.id },
              data: { name: normalizedCustomerName },
            });
          }

          // Upsert Vehicle by userId + registrationNumber
          const vehicle = await tx.vehicle.upsert({
            where: {
              userId_registrationNumber: {
                userId: customer.id,
                registrationNumber: normalizedReg,
              },
            },
            update: {
              ...(input.vehicleMake !== undefined
                ? { make: input.vehicleMake?.trim() || null }
                : {}),
              ...(input.vehicleModel !== undefined
                ? { model: input.vehicleModel?.trim() || null }
                : {}),
              ...(input.vehicleColor !== undefined
                ? { color: input.vehicleColor?.trim() || null }
                : {}),
              ...(input.vehicleType
                ? { vehicleType: input.vehicleType.trim().toUpperCase() }
                : {}),
            },
            create: {
              userId: customer.id,
              registrationNumber: normalizedReg,
              make: input.vehicleMake?.trim() || null,
              model: input.vehicleModel?.trim() || null,
              color: input.vehicleColor?.trim() || null,
              vehicleType:
                input.vehicleType?.trim().toUpperCase() || "HATCHBACK",
            },
          });

          // Upsert ParkingBay by locationId + code (derived from floor + bayNumber)
          const parkingBay = await tx.parkingBay.upsert({
            where: {
              locationId_code: {
                locationId: location.id,
                code: bayCode,
              },
            },
            update: {
              level: normalizedFloor,
              isActive: true,
            },
            create: {
              locationId: location.id,
              code: bayCode,
              level: normalizedFloor,
              isActive: true,
            },
          });

          const rawAccessToken = generateRawToken();
          const accessTokenHash = hashAccessToken(rawAccessToken);

          const primarySlot = occurrenceSlots[0];
          const primaryCode = await generateUniqueBookingCode(tx);

          // Auto-assign a free staff member if enabled on the location
          let autoAssignedStaff: {
            id: string;
            name: string;
            phone: string | null;
          } | null = null;

          if (location.autoAssignStaff) {
            const primarySchedule = location.schedules.find(
              (s) => s.dayOfWeek === getIstDayOfWeek(primarySlot.dateStr)
            );
            const bufferMs = (primarySchedule?.bufferMinutes ?? 10) * 60_000;
            const slotBufferEnd = new Date(
              primarySlot.scheduledEnd.getTime() + bufferMs
            );
            const windowStartCheck = new Date(
              primarySlot.scheduledStart.getTime() - bufferMs
            );

            const activeStaff = await tx.user.findMany({
              where: {
                locationId: location.id,
                role: UserRole.STAFF,
                isActive: true,
              },
              select: {
                id: true,
                name: true,
                phone: true,
                staffAssignments: {
                  where: {
                    booking: {
                      status: {
                        notIn: [BookingStatus.CANCELLED, BookingStatus.REJECTED],
                      },
                      scheduledStart: { lt: slotBufferEnd },
                      scheduledEnd: { gt: windowStartCheck },
                    },
                  },
                  select: {
                    id: true,
                  },
                },
              },
              orderBy: { createdAt: "asc" },
            });

            const freeStaff = activeStaff.find(
              (s) => s.staffAssignments.length === 0
            );
            if (freeStaff) {
              autoAssignedStaff = {
                id: freeStaff.id,
                name: freeStaff.name,
                phone: freeStaff.phone,
              };
            }
          }

          const initialStatus = autoAssignedStaff
            ? BookingStatus.ASSIGNED
            : BookingStatus.CONFIRMED;

          const primaryBooking = await tx.booking.create({
            data: {
              bookingCode: primaryCode,
              idempotencyKey,
              accessTokenHash,
              parentBookingId: null,
              customerId: customer.id,
              locationId: location.id,
              serviceId: service.id,
              vehicleId: vehicle.id,
              parkingBayId: parkingBay.id,
              bayLabel,
              scheduledStart: primarySlot.scheduledStart,
              scheduledEnd: primarySlot.scheduledEnd,
              status: initialStatus,
              pricePaise: service.pricePaise,
              notes: input.notes?.trim() || null,
            },
          });

          if (autoAssignedStaff) {
            await tx.staffAssignment.create({
              data: {
                bookingId: primaryBooking.id,
                staffId: autoAssignedStaff.id,
                assignedById: autoAssignedStaff.id,
              },
            });
          }

          await tx.bookingStatusHistory.create({
            data: {
              bookingId: primaryBooking.id,
              fromStatus: null,
              toStatus: initialStatus,
              changedById: customer.id,
              reason: autoAssignedStaff
                ? `Booking confirmed & auto-assigned to ${autoAssignedStaff.name}`
                : service.isRecurringPlan
                  ? "Monthly plan booking confirmed (occurrence 1 of 4)"
                  : "Booking confirmed",
            },
          });

          const childBookings: Booking[] = [];
          for (let i = 1; i < occurrenceSlots.length; i++) {
            const slot = occurrenceSlots[i];
            const childCode = await generateUniqueBookingCode(tx);

            const child = await tx.booking.create({
              data: {
                bookingCode: childCode,
                idempotencyKey: null,
                accessTokenHash,
                parentBookingId: primaryBooking.id,
                customerId: customer.id,
                locationId: location.id,
                serviceId: service.id,
                vehicleId: vehicle.id,
                parkingBayId: parkingBay.id,
                bayLabel,
                scheduledStart: slot.scheduledStart,
                scheduledEnd: slot.scheduledEnd,
                status: BookingStatus.CONFIRMED,
                pricePaise: 0,
                notes: input.notes?.trim() || null,
              },
            });

            await tx.bookingStatusHistory.create({
              data: {
                bookingId: child.id,
                fromStatus: null,
                toStatus: BookingStatus.CONFIRMED,
                changedById: customer.id,
                reason: `Monthly plan booking confirmed (occurrence ${i + 1} of ${occurrenceSlots.length})`,
              },
            });

            childBookings.push(child);
          }

          await logAudit(
            {
              actorId: customer.id,
              action: "BOOKING_CREATED",
              entityType: "BOOKING",
              entityId: primaryBooking.id,
              metadata: {
                bookingCode: primaryBooking.bookingCode,
                locationSlug: location.slug,
                serviceId: service.id,
                isRecurringPlan: service.isRecurringPlan,
                occurrenceCount: occurrenceSlots.length,
                childBookingIds: childBookings.map((b) => b.id),
                idempotencyKey,
              },
              ipAddress: input.ipAddress ?? null,
            },
            tx
          );

          return {
            booking: primaryBooking,
            childBookings,
            accessToken: rawAccessToken,
            deduplicated: false,
            locationName: location.name,
            serviceName: service.name,
            assignedStaff: autoAssignedStaff,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 10_000,
        }
      );
    } catch (error) {
      if (
        isSerializationConflict(error) &&
        attempt < MAX_SERIALIZATION_RETRIES
      ) {
        const delayMs = 40 * (attempt + 1) + crypto.randomInt(0, 40);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw error;
    }
  }

  throw new Error("Exceeded maximum serialization retries for createBooking.");
}
