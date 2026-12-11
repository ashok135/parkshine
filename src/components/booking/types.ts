export interface BookingLocation {
  id: string;
  name: string;
  slug: string;
  address: string;
  timezone: string;
}

export interface BookingService {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  pricePaise: number;
  durationMinutes: number;
  isRecurringPlan: boolean;
  washesPerMonth: number | null;
}

export interface BookingSchedule {
  dayOfWeek: number;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
  slotIntervalMinutes: number;
}

export interface AvailabilitySlot {
  startTime: string;
  endTime: string;
  label: string;
  scheduledStart: string;
  scheduledEnd: string;
  bookedCount: number;
  remainingCapacity: number;
  available: boolean;
}

export interface BookingFormData {
  serviceId: string;
  fullName: string;
  mobile: string;
  consent: boolean;
  vehicleRegistration: string;
  vehicleType: "HATCHBACK" | "SEDAN" | "SUV" | "MUV" | "LUXURY";
  vehicleMake: string;
  vehicleModel: string;
  vehicleColour: string;
  floor: string;
  bayNumber: string;
  landmark: string;
  dateStr: string;
  slotStartIso: string;
  slotLabel: string;
}

export interface BookingConfirmationData {
  bookingCode: string;
  accessToken: string | null;
  deduplicated: boolean;
  booking: {
    id: string;
    bookingCode: string;
    status: string;
    scheduledStart: string;
    scheduledEnd: string;
    bayLabel: string | null;
    pricePaise: number;
  };
  childBookings: Array<{
    id: string;
    bookingCode: string;
    status: string;
    scheduledStart: string;
    scheduledEnd: string;
  }>;
}

export interface SavedVehicleOption {
  id: string;
  registrationNumber: string;
  vehicleType: string;
  make: string;
  model: string;
  colour: string;
}

export interface WashHistoryItem {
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
}

export interface VerifiedCustomerProfile {
  mobile: string;
  customer: {
    id: string;
    fullName: string;
    mobile: string;
  } | null;
  vehicles: SavedVehicleOption[];
  lastParkingBay: {
    floor: string;
    bayNumber: string;
    landmark: string | null;
  } | null;
  washHistory: WashHistoryItem[];
}

export const BOOKING_STEPS = [
  { id: 1, key: "phone", label: "Phone & History" },
  { id: 2, key: "details", label: "Vehicle, Bay & Wash" },
  { id: 3, key: "slot", label: "Slot & Confirm" },
] as const;

export function formatInrClient(paise: number): string {
  const rupees = Math.round(paise) / 100;
  const hasDecimals = paise % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(rupees);
}

/**
 * Strips redundant country code (+91 / 91) or leading 0 from Indian mobile
 * numbers on typing/paste while preserving valid 10-digit input.
 */
export function normalizeIndianMobileInput(raw: string): string {
  const trimmed = raw.trim();
  const hadPlus91 = /^\+91[\s-]*/.test(trimmed);
  let digits = trimmed.replace(/\D/g, "");

  if (hadPlus91 && digits.startsWith("91")) {
    digits = digits.slice(2);
  }

  while (digits.startsWith("0") && digits.length > 1) {
    digits = digits.slice(1);
  }

  if (!hadPlus91 && digits.length >= 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
    while (digits.startsWith("0") && digits.length > 1) {
      digits = digits.slice(1);
    }
  }

  return digits.slice(0, 10);
}
