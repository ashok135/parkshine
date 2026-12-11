import React from "react";

const BOOKING_STATUS_STYLES: Record<
  string,
  { label: string; className: string; dotClassName: string }
> = {
  PENDING: {
    label: "Pending",
    className: "bg-warning-soft text-warning border-warning/25",
    dotClassName: "bg-warning",
  },
  CONFIRMED: {
    label: "Confirmed",
    className: "bg-brand-soft text-brand border-brand/25",
    dotClassName: "bg-brand",
  },
  ASSIGNED: {
    label: "Assigned",
    className: "bg-accent-soft text-accent border-accent/25",
    dotClassName: "bg-accent",
  },
  IN_PROGRESS: {
    label: "In Progress",
    className: "bg-amber-100 text-amber-800 border-amber-300",
    dotClassName: "bg-amber-700",
  },
  AWAITING_PAYMENT: {
    label: "Awaiting Payment",
    className: "bg-orange-100 text-orange-800 border-orange-300",
    dotClassName: "bg-orange-700",
  },
  COMPLETED: {
    label: "Completed",
    className: "bg-success-soft text-success border-success/25",
    dotClassName: "bg-success",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "bg-danger-soft text-danger border-danger/25",
    dotClassName: "bg-danger",
  },
  REJECTED: {
    label: "Rejected",
    className: "bg-danger-soft text-danger border-danger/25",
    dotClassName: "bg-danger",
  },
};

const PAYMENT_STATUS_STYLES: Record<
  string,
  { label: string; className: string; dotClassName: string }
> = {
  PENDING: {
    label: "Pending",
    className: "bg-warning-soft text-warning border-warning/25",
    dotClassName: "bg-warning",
  },
  PAID: {
    label: "Paid",
    className: "bg-success-soft text-success border-success/25",
    dotClassName: "bg-success",
  },
  FAILED: {
    label: "Failed",
    className: "bg-danger-soft text-danger border-danger/25",
    dotClassName: "bg-danger",
  },
  REFUNDED: {
    label: "Refunded",
    className: "bg-surface-muted text-muted border-border-strong",
    dotClassName: "bg-muted",
  },
};

export function BookingStatusBadge({ status }: { status: string }) {
  const style = BOOKING_STATUS_STYLES[status] ?? {
    label: status.replace(/_/g, " "),
    className: "bg-surface-muted text-muted border-border-strong",
    dotClassName: "bg-muted",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${style.className}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${style.dotClassName}`}
      />
      {style.label}
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: string }) {
  const style = PAYMENT_STATUS_STYLES[status] ?? {
    label: status,
    className: "bg-surface-muted text-muted border-border-strong",
    dotClassName: "bg-muted",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${style.className}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${style.dotClassName}`}
      />
      {style.label}
    </span>
  );
}
