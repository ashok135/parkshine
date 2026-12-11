"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Filter, RefreshCw, Search } from "lucide-react";
import { formatInrFromPaise, formatIstDateTime } from "@/server/utils/format";
import { BookingStatusBadge } from "./status-badge";

interface BookingRow {
  id: string;
  bookingCode: string;
  status: string;
  scheduledStart: string;
  pricePaise: number;
  bayLabel: string | null;
  location: { id: string; name: string };
  service: { id: string; name: string };
  customer: { id: string; name: string; phone: string | null };
  vehicle: { registrationNumber: string; make: string | null; model: string | null };
  assignment: { staff: { id: string; name: string } } | null;
  payments: Array<{ id: string; status: string; amountPaise: number }>;
  _count: { photos: number };
}

interface ServiceOption {
  id: string;
  name: string;
}

interface StaffOption {
  id: string;
  name: string;
  isActive: boolean;
}

const BOOKING_STATUSES = [
  "ALL",
  "PENDING",
  "CONFIRMED",
  "ASSIGNED",
  "IN_PROGRESS",
  "AWAITING_PAYMENT",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
];

export function BookingsManager() {
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);

  const [date, setDate] = useState("");
  const [status, setStatus] = useState("ALL");
  const [serviceId, setServiceId] = useState("ALL");
  const [staffId, setStaffId] = useState("ALL");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (search === debouncedSearch) {
      return;
    }
    const timer = window.setTimeout(() => {
      setLoading(true);
      setDebouncedSearch(search);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, debouncedSearch]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchFilterOptions() {
      try {
        const [svcRes, staffRes] = await Promise.all([
          fetch("/api/admin/services", { signal: controller.signal }),
          fetch("/api/admin/staff", { signal: controller.signal }),
        ]);
        const [svcJson, staffJson] = await Promise.all([
          svcRes.json().catch(() => null),
          staffRes.json().catch(() => null),
        ]);
        if (!cancelled) {
          if (svcRes.ok && svcJson?.data?.services) {
            setServices(svcJson.data.services);
          }
          if (staffRes.ok && staffJson?.data?.staff) {
            setStaffList(staffJson.data.staff);
          }
        }
      } catch {
        // Filter dropdown options are non-blocking
      }
    }

    fetchFilterOptions();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchBookings() {
      try {
        const qs = new URLSearchParams();
        if (date) qs.set("date", date);
        if (status !== "ALL") qs.set("status", status);
        if (serviceId !== "ALL") qs.set("serviceId", serviceId);
        if (staffId !== "ALL") qs.set("staffId", staffId);
        if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());

        const res = await fetch(`/api/admin/bookings?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        let json: {
          data?: { bookings?: BookingRow[] };
          error?: { code?: string; message?: string };
        } | null = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        if (!res.ok) {
          const dbDown =
            res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
          if (!cancelled) setIsDbError(dbDown);
          throw new Error(
            json?.error?.message ??
              (dbDown
                ? "Database is temporarily unavailable. Verify PostgreSQL is running and try again."
                : "Failed to load bookings.")
          );
        }
        if (!cancelled) {
          setBookings(json?.data?.bookings ?? []);
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load bookings.");
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchBookings();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [date, status, serviceId, staffId, debouncedSearch, reloadToken]);

  function handleRefresh() {
    setLoading(true);
    setError(null);
    setIsDbError(false);
    setReloadToken((t) => t + 1);
  }

  function resetFilters() {
    const hasFetchedFilterChanges =
      date !== "" ||
      status !== "ALL" ||
      serviceId !== "ALL" ||
      staffId !== "ALL" ||
      debouncedSearch !== "";
    if (hasFetchedFilterChanges) {
      setLoading(true);
    }
    setError(null);
    setDate("");
    setStatus("ALL");
    setServiceId("ALL");
    setStaffId("ALL");
    setSearch("");
    setDebouncedSearch("");
  }

  const hasActiveFilters =
    Boolean(date) ||
    status !== "ALL" ||
    serviceId !== "ALL" ||
    staffId !== "ALL" ||
    Boolean(search.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Bookings
          </h1>
          <p className="text-sm text-muted">
            Filter, assign specialists, and inspect wash progress.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Filter className="h-3.5 w-3.5" />
            Filters
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-brand hover:underline"
            >
              Clear all
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label
              htmlFor="bookings-search"
              className="sr-only"
            >
              Search bookings by code, customer, phone, or vehicle plate
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-light" />
              <input
                id="bookings-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Code, name, phone, plate..."
                className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm text-foreground placeholder:text-muted-light"
              />
            </div>
          </div>

          <div>
            <label htmlFor="bookings-date" className="sr-only">
              Filter by IST date
            </label>
            <input
              id="bookings-date"
              type="date"
              value={date}
              onChange={(e) => {
                setLoading(true);
                setDate(e.target.value);
              }}
              aria-label="Filter by IST date"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div>
            <label htmlFor="bookings-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="bookings-status"
              value={status}
              onChange={(e) => {
                setLoading(true);
                setStatus(e.target.value);
              }}
              aria-label="Filter by status"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              {BOOKING_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s === "ALL" ? "All Statuses" : s.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bookings-service" className="sr-only">
              Filter by service
            </label>
            <select
              id="bookings-service"
              value={serviceId}
              onChange={(e) => {
                setLoading(true);
                setServiceId(e.target.value);
              }}
              aria-label="Filter by service"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="ALL">All Services</option>
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bookings-staff" className="sr-only">
              Filter by staff
            </label>
            <select
              id="bookings-staff"
              value={staffId}
              onChange={(e) => {
                setLoading(true);
                setStaffId(e.target.value);
              }}
              aria-label="Filter by staff"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="ALL">All Staff</option>
              <option value="UNASSIGNED">Unassigned Only</option>
              {staffList.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                  {!st.isActive ? " (Inactive)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className={`flex flex-col gap-3 rounded-xl border px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between ${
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
            onClick={handleRefresh}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-current/25 bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-border bg-surface shadow-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-surface-muted/60 text-xs font-semibold uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3">Booking</th>
              <th className="px-4 py-3">Customer &amp; Vehicle</th>
              <th className="px-4 py-3">Service &amp; Slot (IST)</th>
              <th className="px-4 py-3">Staff</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && bookings.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Loading bookings...
                </td>
              </tr>
            ) : bookings.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No bookings match the selected filters.
                </td>
              </tr>
            ) : (
              bookings.map((b) => (
                <tr key={b.id} className="transition-colors hover:bg-surface-muted/40">
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/bookings/${b.id}`}
                      className="font-mono font-semibold text-brand hover:underline"
                    >
                      {b.bookingCode}
                    </Link>
                    <p className="text-xs text-muted-light">
                      {b.bayLabel ? `Bay ${b.bayLabel}` : b.location.name}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-foreground">{b.customer.name}</p>
                    <p className="text-xs text-muted">
                      {b.customer.phone ?? "No phone"} ·{" "}
                      <span className="font-mono">{b.vehicle.registrationNumber}</span>
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-foreground">{b.service.name}</p>
                    <p className="text-xs text-muted-light tabular-nums">
                      {formatIstDateTime(b.scheduledStart)}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {b.assignment?.staff ? (
                      <span className="text-sm font-medium text-foreground">
                        {b.assignment.staff.name}
                      </span>
                    ) : (
                      <span className="text-xs italic text-muted-light">
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <BookingStatusBadge status={b.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-foreground tabular-nums">
                    {formatInrFromPaise(b.pricePaise)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/admin/bookings/${b.id}`}
                      className="inline-flex items-center rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted"
                    >
                      Manage
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {loading && bookings.length === 0 ? (
          Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-xl border border-border bg-surface p-4 shadow-card"
            />
          ))
        ) : bookings.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted shadow-card">
            No bookings match the selected filters.
          </p>
        ) : (
          bookings.map((b) => (
            <Link
              key={b.id}
              href={`/admin/bookings/${b.id}`}
              className="block rounded-xl border border-border bg-surface p-4 shadow-card transition-colors hover:bg-surface-muted/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-bold text-brand">
                  {b.bookingCode}
                </span>
                <BookingStatusBadge status={b.status} />
              </div>
              <p className="mt-2 text-sm font-semibold text-foreground">
                {b.customer.name} ·{" "}
                <span className="font-mono">{b.vehicle.registrationNumber}</span>
              </p>
              <p className="text-xs text-muted tabular-nums">
                {b.service.name} · {formatIstDateTime(b.scheduledStart)}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs">
                <span className="text-muted">
                  {b.assignment?.staff
                    ? `Staff: ${b.assignment.staff.name}`
                    : "Unassigned"}
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {formatInrFromPaise(b.pricePaise)}
                </span>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
