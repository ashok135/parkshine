export type StaffBookingStatus =
  | "PENDING"
  | "CONFIRMED"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "AWAITING_PAYMENT"
  | "COMPLETED"
  | "CANCELLED"
  | "REJECTED";

export interface StaffJobPhoto {
  id: string;
  type: "BEFORE" | "AFTER";
  url: string;
  caption: string | null;
  createdAt: string;
}

export interface StaffJobSummary {
  id: string;
  bookingCode: string;
  status: StaffBookingStatus;
  scheduledStart: string;
  scheduledEnd: string;
  scheduledAtIst: string;
  scheduledTimeIst: string;
  pricePaise: number;
  priceFormatted: string;
  bayLabel: string | null;
  notes: string | null;
  assignedAt: string | null;
  customer: {
    name: string;
    mobile: string | null;
  };
  vehicle: {
    registrationNumber: string;
    make: string | null;
    model: string | null;
    color: string | null;
    vehicleType: string;
  };
  location: {
    id: string;
    name: string;
    address: string;
  };
  parkingBay: {
    id: string;
    code: string;
    level: string | null;
    zone: string | null;
  } | null;
  service: {
    id: string;
    name: string;
    durationMinutes: number;
  };
  photoCounts: {
    before: number;
    after: number;
  };
}

export interface StaffJobDetail extends StaffJobSummary {
  assignmentNotes: string | null;
  hasPaidPayment: boolean;
  photos: StaffJobPhoto[];
}

export const STATUS_META: Record<
  StaffBookingStatus,
  { label: string; className: string }
> = {
  PENDING: {
    label: "Pending",
    className: "bg-surface-muted text-foreground border-border-strong",
  },
  CONFIRMED: {
    label: "Confirmed",
    className: "bg-brand-soft text-brand border-brand/20",
  },
  ASSIGNED: {
    label: "Assigned",
    className: "bg-brand-soft text-brand border-brand/20",
  },
  IN_PROGRESS: {
    label: "In Progress",
    className: "bg-warning-soft text-warning border-warning/25",
  },
  AWAITING_PAYMENT: {
    label: "Awaiting Payment",
    className: "bg-accent-soft text-accent border-accent/25",
  },
  COMPLETED: {
    label: "Completed",
    className: "bg-success-soft text-success border-success/25",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "bg-danger-soft text-danger border-danger/20",
  },
  REJECTED: {
    label: "Rejected",
    className: "bg-danger-soft text-danger border-danger/20",
  },
};

export function formatParkingSpot(job: StaffJobSummary): string {
  const parts: string[] = [];
  if (job.parkingBay?.level) {
    parts.push(job.parkingBay.level);
  }
  if (job.parkingBay?.zone) {
    parts.push(job.parkingBay.zone);
  }
  if (job.parkingBay?.code) {
    parts.push(`Bay ${job.parkingBay.code}`);
  } else if (job.bayLabel) {
    parts.push(job.bayLabel);
  }
  return parts.length > 0 ? parts.join(" · ") : "Bay not specified";
}
