"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  IndianRupee,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { formatInrFromPaise, formatIstDateTime } from "@/server/utils/format";
import { BookingStatusBadge } from "./status-badge";

interface OverviewData {
  todayIst: string;
  todayCount: number;
  upcomingCount: number;
  completedCount: number;
  cancelledCount: number;
  awaitingPaymentCount: number;
  totalRevenuePaise: number;
  todayRevenuePaise: number;
  serviceDistribution: Array<{
    serviceId: string;
    serviceName: string;
    count: number;
    bookedValuePaise: number;
  }>;
  recentBookings: Array<{
    id: string;
    bookingCode: string;
    status: string;
    scheduledStart: string;
    pricePaise: number;
    bayLabel: string | null;
    customer: { id: string; name: string; phone: string | null };
    service: { id: string; name: string };
    vehicle: { registrationNumber: string };
    assignment: { staff: { id: string; name: string } } | null;
  }>;
}

export function OverviewDashboard() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchOverview() {
      try {
        const res = await fetch("/api/admin/overview", {
          cache: "no-store",
          signal: controller.signal,
        });
        let json: { data?: OverviewData; error?: { code?: string; message?: string } } | null = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        if (!res.ok) {
          const dbDown =
            res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
          if (!cancelled) {
            setIsDbError(dbDown);
          }
          throw new Error(
            json?.error?.message ??
              (dbDown
                ? "Database is temporarily unavailable. Verify PostgreSQL is running and try again."
                : "Failed to load operations overview.")
          );
        }
        if (!cancelled && json?.data) {
          setData(json.data);
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load operations overview."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchOverview();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadToken]);

  function handleRetry() {
    setLoading(true);
    setError(null);
    setIsDbError(false);
    setReloadToken((t) => t + 1);
  }

  const maxServiceCount =
    data?.serviceDistribution.reduce((max, s) => Math.max(max, s.count), 0) || 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Operations Overview
          </h1>
          <p className="text-sm text-muted">
            {data ? (
              <span className="tabular-nums">IST Date: {data.todayIst}</span>
            ) : (
              "Live ParkShine bay operations summary"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRetry}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/admin/bookings"
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
          >
            <span>All Bookings</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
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
            <div>
              <p className="font-semibold">
                {isDbError
                  ? "Database connection unavailable"
                  : "Unable to load overview"}
              </p>
              <p className="text-xs opacity-90">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-current/25 bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className={`h-28 animate-pulse rounded-xl border border-border bg-surface p-5 shadow-card ${
                  idx === 4 ? "sm:col-span-2 xl:col-span-1" : ""
                }`}
              >
                <div className="h-3 w-24 rounded bg-surface-muted" />
                <div className="mt-4 h-7 w-16 rounded bg-surface-muted" />
                <div className="mt-2 h-3 w-28 rounded bg-surface-muted" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="h-64 animate-pulse rounded-xl border border-border bg-surface p-5 shadow-card" />
            <div className="h-64 animate-pulse rounded-xl border border-border bg-surface p-5 shadow-card lg:col-span-2" />
          </div>
        </div>
      ) : data ? (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <div className="rounded-xl border border-border bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-muted">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Today&apos;s Washes
                </span>
                <CalendarCheck className="h-4 w-4 text-brand" />
              </div>
              <p className="mt-2 text-3xl font-bold text-foreground tabular-nums">
                {data.todayCount}
              </p>
              <p className="mt-1 text-xs text-muted-light">
                Scheduled today (IST)
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-muted">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Upcoming
                </span>
                <Clock className="h-4 w-4 text-accent" />
              </div>
              <p className="mt-2 text-3xl font-bold text-foreground tabular-nums">
                {data.upcomingCount}
              </p>
              <p className="mt-1 text-xs text-muted-light">
                Pending, confirmed &amp; assigned
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-muted">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Completed
                </span>
                <CheckCircle2 className="h-4 w-4 text-success" />
              </div>
              <p className="mt-2 text-3xl font-bold text-foreground tabular-nums">
                {data.completedCount}
              </p>
              <p className="mt-1 text-xs text-muted-light tabular-nums">
                {data.awaitingPaymentCount} awaiting payment
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-muted">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Cancelled
                </span>
                <XCircle className="h-4 w-4 text-danger" />
              </div>
              <p className="mt-2 text-3xl font-bold text-foreground tabular-nums">
                {data.cancelledCount}
              </p>
              <p className="mt-1 text-xs text-muted-light">
                Cancelled or rejected
              </p>
            </div>

            <div className="rounded-xl border border-brand/25 bg-brand-soft/45 p-5 shadow-card sm:col-span-2 xl:col-span-1">
              <div className="flex items-center justify-between text-brand">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Total Revenue
                </span>
                <IndianRupee className="h-4 w-4" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">
                {formatInrFromPaise(data.totalRevenuePaise)}
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">
                Today: {formatInrFromPaise(data.todayRevenuePaise)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Service Distribution */}
            <section className="rounded-xl border border-border bg-surface p-5 shadow-card">
              <h2 className="text-base font-semibold text-foreground">
                Service Distribution
              </h2>
              <p className="mt-0.5 text-xs text-muted-light">
                Active bookings by service package
              </p>
              <div className="mt-4 space-y-4">
                {data.serviceDistribution.length === 0 ? (
                  <p className="rounded-lg bg-surface-muted/60 px-3 py-4 text-center text-sm text-muted">
                    No bookings recorded yet.
                  </p>
                ) : (
                  data.serviceDistribution.map((svc) => {
                    const pct = Math.max(
                      6,
                      Math.round((svc.count / maxServiceCount) * 100)
                    );
                    return (
                      <div key={svc.serviceId} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="font-medium text-foreground truncate">
                            {svc.serviceName}
                          </span>
                          <span className="text-xs font-semibold text-muted whitespace-nowrap tabular-nums">
                            {svc.count} · {formatInrFromPaise(svc.bookedValuePaise)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand to-accent-bright transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Recent Bookings */}
            <section className="rounded-xl border border-border bg-surface p-5 shadow-card lg:col-span-2">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Recent Bookings
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-light">
                    Latest bookings across locations
                  </p>
                </div>
                <Link
                  href="/admin/bookings"
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  View all
                </Link>
              </div>

              <div className="mt-4 divide-y divide-border">
                {data.recentBookings.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted">
                    No bookings found.
                  </p>
                ) : (
                  data.recentBookings.map((booking) => (
                    <Link
                      key={booking.id}
                      href={`/admin/bookings/${booking.id}`}
                      className="flex flex-col gap-2 py-3 transition-colors hover:bg-surface-muted/50 sm:flex-row sm:items-center sm:justify-between px-2.5 -mx-2.5 rounded-lg"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-brand">
                            {booking.bookingCode}
                          </span>
                          <BookingStatusBadge status={booking.status} />
                          <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                            {booking.vehicle.registrationNumber}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-foreground truncate">
                          {booking.customer.name}
                          {booking.bayLabel ? ` · Bay ${booking.bayLabel}` : ""}
                        </p>
                        <p className="text-xs text-muted-light tabular-nums">
                          {booking.service.name} ·{" "}
                          {formatIstDateTime(booking.scheduledStart)}
                        </p>
                      </div>
                      <div className="flex items-center justify-between sm:flex-col sm:items-end gap-1 shrink-0">
                        <span className="text-sm font-semibold text-foreground tabular-nums">
                          {formatInrFromPaise(booking.pricePaise)}
                        </span>
                        <span className="text-xs text-muted">
                          {booking.assignment?.staff
                            ? `Staff: ${booking.assignment.staff.name}`
                            : "Unassigned"}
                        </span>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
