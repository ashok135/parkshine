"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Car,
  CheckCircle2,
  CreditCard,
  MapPin,
  Phone,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import { formatInrFromPaise, formatIstDateTime } from "@/server/utils/format";
import { BookingStatusBadge, PaymentStatusBadge } from "./status-badge";

const NEXT_STATUS_OPTIONS: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "CANCELLED", "REJECTED"],
  CONFIRMED: ["ASSIGNED", "CANCELLED", "REJECTED"],
  ASSIGNED: ["IN_PROGRESS", "CANCELLED", "REJECTED"],
  IN_PROGRESS: ["AWAITING_PAYMENT", "COMPLETED", "CANCELLED"],
  AWAITING_PAYMENT: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

interface StaffOption {
  id: string;
  name: string;
  phone: string | null;
  isActive: boolean;
}

interface BookingDetailData {
  id: string;
  bookingCode: string;
  status: string;
  scheduledStart: string;
  scheduledEnd: string;
  pricePaise: number;
  bayLabel: string | null;
  notes: string | null;
  cancellationReason: string | null;
  location: { id: string; name: string; address: string };
  service: {
    id: string;
    name: string;
    durationMinutes: number;
    pricePaise: number;
  };
  customer: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
  };
  vehicle: {
    id: string;
    registrationNumber: string;
    make: string | null;
    model: string | null;
    color: string | null;
    vehicleType: string;
  };
  parkingBay: {
    id: string;
    code: string;
    level: string | null;
    zone: string | null;
  } | null;
  assignment: {
    id: string;
    assignedAt: string;
    notes: string | null;
    staff: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
    };
  } | null;
  photos: Array<{
    id: string;
    type: "BEFORE" | "AFTER";
    caption: string | null;
    createdAt: string;
    uploadedBy: { id: string; name: string; role: string };
  }>;
  payments: Array<{
    id: string;
    amountPaise: number;
    method: string;
    status: string;
    providerRef: string | null;
    paidAt: string | null;
    notes: string | null;
    createdAt: string;
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    createdAt: string;
    changedBy: { id: string; name: string; role: string } | null;
  }>;
}

export function BookingDetail({ bookingId }: { bookingId: string }) {
  const [booking, setBooking] = useState<BookingDetailData | null>(null);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [staffReloadToken, setStaffReloadToken] = useState(0);
  const staffLoadedRef = useRef(false);

  // Assign staff state
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [assignNotes, setAssignNotes] = useState("");
  const [assigning, setAssigning] = useState(false);

  // Status update state
  const [nextStatus, setNextStatus] = useState("");
  const [statusReason, setStatusReason] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Payment recording state
  const [amountRupees, setAmountRupees] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "CASH">("UPI");
  const [paymentStatus, setPaymentStatus] = useState<"PAID" | "PENDING">("PAID");
  const [providerRef, setProviderRef] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [recordingPayment, setRecordingPayment] = useState(false);

  const applyBookingPayload = useCallback((b: BookingDetailData) => {
    setBooking(b);
    setSelectedStaffId(b.assignment?.staff.id ?? "");
    setAmountRupees((b.pricePaise / 100).toFixed(0));
    const allowed = NEXT_STATUS_OPTIONS[b.status] ?? [];
    setNextStatus(allowed[0] ?? "");
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchStaff() {
      try {
        const staffRes = await fetch("/api/admin/staff", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!staffRes.ok) {
          return;
        }
        const staffJson = await staffRes.json().catch(() => null);
        if (!cancelled && Array.isArray(staffJson?.data?.staff)) {
          setStaffList(
            (staffJson.data.staff as StaffOption[]).filter((s) => s.isActive)
          );
          staffLoadedRef.current = true;
        }
      } catch {
        // Retryable via handleRetry when staffLoadedRef.current is false
      }
    }

    fetchStaff();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [staffReloadToken]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchDetail() {
      try {
        const bookingRes = await fetch(`/api/admin/bookings/${bookingId}`, {
          cache: "no-store",
          signal: controller.signal,
        });

        let bookingJson: {
          data?: { booking?: BookingDetailData };
          error?: { code?: string; message?: string };
        } | null = null;
        try {
          bookingJson = await bookingRes.json();
        } catch {
          bookingJson = null;
        }

        if (!bookingRes.ok || !bookingJson?.data?.booking) {
          const dbDown =
            bookingRes.status === 503 ||
            bookingJson?.error?.code === "DATABASE_UNAVAILABLE";
          if (!cancelled) setIsDbError(dbDown);
          throw new Error(
            bookingJson?.error?.message ??
              (dbDown
                ? "Database is temporarily unavailable. Verify PostgreSQL is running and try again."
                : "Failed to load booking details.")
          );
        }

        if (!cancelled) {
          applyBookingPayload(bookingJson.data.booking);
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load booking details."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchDetail();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [bookingId, reloadToken, applyBookingPayload]);

  function handleRetry() {
    setLoading(true);
    setError(null);
    setIsDbError(false);
    setReloadToken((t) => t + 1);
    if (!staffLoadedRef.current) {
      setStaffReloadToken((t) => t + 1);
    }
  }

  async function refreshAfterMutation() {
    setReloadToken((t) => t + 1);
  }

  async function handleAssignStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!booking || !selectedStaffId) return;
    setAssigning(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId: selectedStaffId,
          notes: assignNotes.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to assign staff.");
      }
      setFeedback("Staff assigned and notification queued.");
      setAssignNotes("");
      await refreshAfterMutation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign staff.");
    } finally {
      setAssigning(false);
    }
  }

  async function handleStatusUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!booking || !nextStatus) return;
    setUpdatingStatus(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/bookings/${booking.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          reason: statusReason.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to update status.");
      }
      setFeedback(`Booking status updated to ${nextStatus.replace(/_/g, " ")}.`);
      setStatusReason("");
      await refreshAfterMutation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status.");
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!booking) return;
    const rupees = Number(amountRupees);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError("Enter a valid positive payment amount in INR.");
      return;
    }

    setRecordingPayment(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          amountPaise: Math.round(rupees * 100),
          method: paymentMethod,
          status: paymentStatus,
          providerRef: providerRef.trim() || null,
          notes: paymentNotes.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to record payment.");
      }
      setFeedback(
        json?.data?.bookingCompleted
          ? "Payment recorded and booking marked COMPLETED."
          : "Payment recorded."
      );
      setProviderRef("");
      setPaymentNotes("");
      await refreshAfterMutation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment.");
    } finally {
      setRecordingPayment(false);
    }
  }

  if (loading && !booking) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-xl border border-border bg-surface shadow-card"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-border bg-surface shadow-card" />
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="space-y-4">
        <Link
          href="/admin/bookings"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Bookings
        </Link>
        <div
          role="alert"
          className={`flex flex-col gap-3 rounded-xl border p-5 text-sm sm:flex-row sm:items-center sm:justify-between ${
            isDbError
              ? "border-warning/30 bg-warning-soft text-warning"
              : "border-danger/30 bg-danger-soft text-danger"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error ?? "Booking not found."}</span>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-current/25 bg-surface px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-muted sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const allowedTransitions = NEXT_STATUS_OPTIONS[booking.status] ?? [];
  const beforePhotos = booking.photos.filter((p) => p.type === "BEFORE");
  const afterPhotos = booking.photos.filter((p) => p.type === "AFTER");
  const canAssign = !["CANCELLED", "REJECTED", "COMPLETED"].includes(booking.status);
  const canRecordPayment = !["CANCELLED", "REJECTED"].includes(booking.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/admin/bookings"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Bookings
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-bold text-foreground">
              {booking.bookingCode}
            </h1>
            <BookingStatusBadge status={booking.status} />
          </div>
          <p className="text-sm text-muted tabular-nums">
            {booking.service.name} · {formatIstDateTime(booking.scheduledStart)}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRetry}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className={`flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
            isDbError
              ? "border-warning/30 bg-warning-soft text-warning"
              : "border-danger/30 bg-danger-soft text-danger"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-current/25 bg-surface px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-muted sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Customer
          </p>
          <p className="mt-1.5 text-base font-semibold text-foreground">
            {booking.customer.name}
          </p>
          {booking.customer.phone && (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted tabular-nums">
              <Phone className="h-3.5 w-3.5" />
              {booking.customer.phone}
            </p>
          )}
          <p className="mt-0.5 text-xs text-muted-light truncate">
            {booking.customer.email}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Vehicle &amp; Bay
          </p>
          <p className="mt-1.5 flex items-center gap-1.5 font-mono text-base font-semibold text-foreground">
            <Car className="h-4 w-4 text-brand" />
            {booking.vehicle.registrationNumber}
          </p>
          <p className="mt-1 text-sm text-muted">
            {[booking.vehicle.make, booking.vehicle.model, booking.vehicle.color]
              .filter(Boolean)
              .join(" · ") || booking.vehicle.vehicleType}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-light">
            <MapPin className="h-3.5 w-3.5" />
            {booking.location.name}
            {booking.bayLabel ? ` · Bay ${booking.bayLabel}` : ""}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Service &amp; Price
          </p>
          <p className="mt-1.5 text-base font-semibold text-foreground">
            {booking.service.name}
          </p>
          <p className="mt-1 text-xl font-bold text-brand tabular-nums">
            {formatInrFromPaise(booking.pricePaise)}
          </p>
          <p className="mt-0.5 text-xs text-muted-light tabular-nums">
            Duration: {booking.service.durationMinutes} mins
          </p>
        </div>
      </div>

      {booking.notes && (
        <div className="rounded-xl border border-border bg-surface p-4 text-sm shadow-card">
          <span className="font-semibold text-foreground">Customer Notes: </span>
          <span className="text-muted">{booking.notes}</span>
        </div>
      )}

      {/* Operations Grid: Assign Staff & Status Transition */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Staff Assignment */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-card">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-foreground">
              Staff Assignment
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted">
            {booking.assignment?.staff
              ? `Currently assigned to ${booking.assignment.staff.name}`
              : "No staff assigned yet."}
          </p>

          {canAssign ? (
            <form onSubmit={handleAssignStaff} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="assign-staff-select"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Select Active Staff
                </label>
                <select
                  id="assign-staff-select"
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="">-- Choose specialist --</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                      {st.phone ? ` (${st.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="assign-staff-notes"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Assignment Notes (optional)
                </label>
                <input
                  id="assign-staff-notes"
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="e.g. Basement B2 near pillar 14"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <button
                type="submit"
                disabled={assigning || !selectedStaffId}
                className="w-full rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
              >
                {assigning
                  ? "Assigning..."
                  : booking.assignment
                  ? "Reassign Staff"
                  : "Assign Staff"}
              </button>
            </form>
          ) : (
            <p className="mt-3 text-xs text-muted-light">
              Staff assignment is locked for {booking.status} bookings.
            </p>
          )}
        </section>

        {/* Status Transition */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-card">
          <h2 className="text-base font-semibold text-foreground">
            Update Booking Status
          </h2>
          <p className="mt-1 text-xs text-muted">
            Enforces valid state machine transitions with audit logging.
          </p>

          {allowedTransitions.length > 0 ? (
            <form onSubmit={handleStatusUpdate} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="booking-next-status"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Next Status
                </label>
                <select
                  id="booking-next-status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  required
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  {allowedTransitions.map((st) => (
                    <option key={st} value={st}>
                      {st.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="booking-status-reason"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Reason / Note (optional)
                </label>
                <input
                  id="booking-status-reason"
                  type="text"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Optional reason for audit log"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <button
                type="submit"
                disabled={updatingStatus || !nextStatus}
                className="w-full rounded-lg border border-border bg-surface-muted px-4 py-2 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-border/60 active:scale-[0.985] disabled:opacity-60"
              >
                {updatingStatus ? "Updating..." : "Update Status"}
              </button>
            </form>
          ) : (
            <p className="mt-4 rounded-lg bg-surface-muted px-3 py-2.5 text-xs text-muted">
              Booking is in terminal state ({booking.status}). No further status
              transitions are allowed.
            </p>
          )}
        </section>
      </div>

      {/* Photos Section */}
      <section className="rounded-xl border border-border bg-surface p-5 shadow-card">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-brand" />
          <h2 className="text-base font-semibold text-foreground">
            Before &amp; After Photos
          </h2>
        </div>
        {booking.photos.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            No photos uploaded by staff yet.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted tabular-nums">
                Before Wash ({beforePhotos.length})
              </h3>
              {beforePhotos.length === 0 ? (
                <p className="text-xs text-muted-light">No before photos.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {beforePhotos.map((photo) => (
                    <a
                      key={photo.id}
                      href={`/api/photos/${photo.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="group overflow-hidden rounded-lg border border-border bg-surface-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/photos/${photo.id}`}
                        alt={photo.caption ?? "Before wash photo"}
                        loading="lazy"
                        decoding="async"
                        className="h-36 w-full object-cover transition-transform group-hover:scale-105"
                      />
                      <p className="truncate px-2 py-1 text-[11px] text-muted">
                        {photo.uploadedBy.name}
                      </p>
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted tabular-nums">
                After Wash ({afterPhotos.length})
              </h3>
              {afterPhotos.length === 0 ? (
                <p className="text-xs text-muted-light">No after photos.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {afterPhotos.map((photo) => (
                    <a
                      key={photo.id}
                      href={`/api/photos/${photo.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="group overflow-hidden rounded-lg border border-border bg-surface-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/photos/${photo.id}`}
                        alt={photo.caption ?? "After wash photo"}
                        loading="lazy"
                        decoding="async"
                        className="h-36 w-full object-cover transition-transform group-hover:scale-105"
                      />
                      <p className="truncate px-2 py-1 text-[11px] text-muted">
                        {photo.uploadedBy.name}
                      </p>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Payments & Status History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-surface p-5 shadow-card">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-foreground">
              Payments &amp; Recording
            </h2>
          </div>

          {booking.payments.length > 0 && (
            <div className="mt-3 divide-y divide-border rounded-lg border border-border">
              {booking.payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-3 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-semibold text-foreground tabular-nums">
                      {formatInrFromPaise(p.amountPaise)} · {p.method}
                    </p>
                    <p className="text-xs text-muted-light tabular-nums">
                      {p.providerRef ? `Ref: ${p.providerRef} · ` : ""}
                      {formatIstDateTime(p.paidAt ?? p.createdAt)}
                    </p>
                  </div>
                  <PaymentStatusBadge status={p.status} />
                </div>
              ))}
            </div>
          )}

          {canRecordPayment && (
            <form onSubmit={handleRecordPayment} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="detail-payment-amount"
                    className="block text-xs font-medium text-muted mb-1"
                  >
                    Amount (INR ₹)
                  </label>
                  <input
                    id="detail-payment-amount"
                    type="number"
                    min="1"
                    step="1"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    required
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="detail-payment-method"
                    className="block text-xs font-medium text-muted mb-1"
                  >
                    Method
                  </label>
                  <select
                    id="detail-payment-method"
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as "UPI" | "CASH")
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="detail-payment-status"
                    className="block text-xs font-medium text-muted mb-1"
                  >
                    Status
                  </label>
                  <select
                    id="detail-payment-status"
                    value={paymentStatus}
                    onChange={(e) =>
                      setPaymentStatus(e.target.value as "PAID" | "PENDING")
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  >
                    <option value="PAID">PAID</option>
                    <option value="PENDING">PENDING</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="detail-payment-ref"
                    className="block text-xs font-medium text-muted mb-1"
                  >
                    UPI / Ref ID (optional)
                  </label>
                  <input
                    id="detail-payment-ref"
                    type="text"
                    value={providerRef}
                    onChange={(e) => setProviderRef(e.target.value)}
                    placeholder="UTR / Ref"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="detail-payment-notes"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Notes (optional)
                </label>
                <input
                  id="detail-payment-notes"
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Collected at bay / GPay"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>

              <button
                type="submit"
                disabled={recordingPayment}
                className="w-full rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
              >
                {recordingPayment ? "Recording..." : "Record Payment"}
              </button>
            </form>
          )}
        </section>

        {/* Status History */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-card">
          <h2 className="text-base font-semibold text-foreground">
            Status History
          </h2>
          <div className="mt-3 space-y-3">
            {booking.statusHistory.length === 0 ? (
              <p className="text-sm text-muted">No status history recorded.</p>
            ) : (
              booking.statusHistory.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-surface-muted/40 px-3 py-2.5 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {item.fromStatus ? `${item.fromStatus} → ` : ""}
                      {item.toStatus}
                    </span>
                    <span className="text-xs text-muted-light tabular-nums">
                      {formatIstDateTime(item.createdAt)}
                    </span>
                  </div>
                  {(item.reason || item.changedBy) && (
                    <p className="mt-1 text-xs text-muted">
                      {item.changedBy ? `By ${item.changedBy.name}` : "System"}
                      {item.reason ? ` · ${item.reason}` : ""}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
