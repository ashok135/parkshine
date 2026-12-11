"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { formatInrFromPaise, formatIstDateTime } from "@/server/utils/format";
import { PaymentStatusBadge } from "./status-badge";

interface PaymentRow {
  id: string;
  bookingId: string;
  amountPaise: number;
  method: string;
  status: string;
  providerRef: string | null;
  paidAt: string | null;
  notes: string | null;
  createdAt: string;
  booking: {
    id: string;
    bookingCode: string;
    status: string;
    pricePaise: number;
    scheduledStart: string;
    bayLabel: string | null;
    customer: { id: string; name: string; phone: string | null };
    service: { id: string; name: string };
    vehicle: { registrationNumber: string };
  };
}

interface PaymentSummary {
  totalPaidPaise: number;
  upiPaidPaise: number;
  cashPaidPaise: number;
  razorpayPaidPaise: number;
  pendingCount: number;
}

interface AwaitingBooking {
  id: string;
  bookingCode: string;
  pricePaise: number;
  customer: { name: string };
  vehicle: { registrationNumber: string };
}

export function PaymentsManager() {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [awaitingBookings, setAwaitingBookings] = useState<AwaitingBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Filters
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Record payment form
  const [selectedBookingId, setSelectedBookingId] = useState("");
  const [amountRupees, setAmountRupees] = useState("");
  const [method, setMethod] = useState<"UPI" | "CASH">("UPI");
  const [providerRef, setProviderRef] = useState("");
  const [notes, setNotes] = useState("");
  const [recording, setRecording] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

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

    async function fetchPayments() {
      try {
        const qs = new URLSearchParams();
        if (statusFilter !== "ALL") qs.set("status", statusFilter);
        if (methodFilter !== "ALL") qs.set("method", methodFilter);
        if (dateFilter) qs.set("date", dateFilter);
        if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());

        const [payRes, bookingsRes] = await Promise.all([
          fetch(`/api/admin/payments?${qs.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/admin/bookings?status=AWAITING_PAYMENT", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        let payJson: {
          data?: { payments?: PaymentRow[]; summary?: PaymentSummary | null };
          error?: { code?: string; message?: string };
        } | null = null;
        try {
          payJson = await payRes.json();
        } catch {
          payJson = null;
        }

        if (!payRes.ok) {
          const dbDown =
            payRes.status === 503 ||
            payJson?.error?.code === "DATABASE_UNAVAILABLE";
          if (!cancelled) setIsDbError(dbDown);
          throw new Error(
            payJson?.error?.message ??
              (dbDown
                ? "Database is temporarily unavailable. Verify PostgreSQL is running and try again."
                : "Failed to load payments.")
          );
        }

        let awaitingItems: AwaitingBooking[] | null = null;
        if (bookingsRes.ok) {
          try {
            const bookingsJson = await bookingsRes.json();
            if (bookingsJson?.data?.bookings) {
              awaitingItems = bookingsJson.data.bookings;
            }
          } catch {
            awaitingItems = null;
          }
        }

        if (!cancelled) {
          setPayments(payJson?.data?.payments ?? []);
          setSummary(payJson?.data?.summary ?? null);
          if (awaitingItems) {
            setAwaitingBookings(awaitingItems);
          }
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load payments."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchPayments();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [statusFilter, methodFilter, dateFilter, debouncedSearch, reloadToken]);

  function handleRefresh() {
    setLoading(true);
    setError(null);
    setIsDbError(false);
    setReloadToken((t) => t + 1);
  }

  function resetFilters() {
    const hasFetchedFilterChanges =
      statusFilter !== "ALL" ||
      methodFilter !== "ALL" ||
      dateFilter !== "" ||
      debouncedSearch !== "";
    if (hasFetchedFilterChanges) {
      setLoading(true);
    }
    setError(null);
    setStatusFilter("ALL");
    setMethodFilter("ALL");
    setDateFilter("");
    setSearch("");
    setDebouncedSearch("");
  }

  function handleSelectBooking(bookingId: string) {
    setSelectedBookingId(bookingId);
    const found = awaitingBookings.find((b) => b.id === bookingId);
    if (found) {
      setAmountRupees((found.pricePaise / 100).toFixed(0));
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    const rupees = Number(amountRupees);
    if (!selectedBookingId || !Number.isFinite(rupees) || rupees <= 0) {
      setError("Select a booking and enter a valid positive amount.");
      return;
    }

    setRecording(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: selectedBookingId,
          amountPaise: Math.round(rupees * 100),
          method,
          status: "PAID",
          providerRef: providerRef.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to record payment.");
      }
      setSelectedBookingId("");
      setAmountRupees("");
      setProviderRef("");
      setNotes("");
      setFeedback(
        json?.data?.bookingCompleted
          ? "Payment recorded and booking marked COMPLETED."
          : "Payment recorded."
      );
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to record payment."
      );
    } finally {
      setRecording(false);
    }
  }

  async function handleMarkPaid(payment: PaymentRow) {
    setUpdatingId(payment.id);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: payment.id,
          status: "PAID",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to update payment.");
      }
      setFeedback(`Payment for ${payment.booking.bookingCode} marked PAID.`);
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update payment."
      );
    } finally {
      setUpdatingId(null);
    }
  }

  const hasActiveFilters =
    statusFilter !== "ALL" ||
    methodFilter !== "ALL" ||
    Boolean(dateFilter) ||
    Boolean(search.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Payments &amp; Revenue Reports
          </h1>
          <p className="text-sm text-muted">
            Track UPI, Cash, and Razorpay collections and settle awaiting
            bookings.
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

      {/* Revenue Summary Cards */}
      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-brand/25 bg-brand-soft/45 p-4 shadow-card">
            <div className="flex items-center justify-between text-brand">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Total Collected
              </span>
              <IndianRupee className="h-4 w-4" />
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">
              {formatInrFromPaise(summary.totalPaidPaise)}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              UPI Revenue
            </p>
            <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">
              {formatInrFromPaise(summary.upiPaidPaise)}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Cash Revenue
            </p>
            <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">
              {formatInrFromPaise(summary.cashPaidPaise)}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Awaiting Settlement
            </p>
            <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">
              {awaitingBookings.length}
            </p>
            <p className="mt-0.5 text-xs text-muted-light tabular-nums">
              {summary.pendingCount} pending payment records
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Ledger + Filters */}
        <div className="space-y-4 lg:col-span-2">
          <div className="rounded-xl border border-border bg-surface p-4 shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Ledger Filters
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
              <div className="sm:col-span-2 xl:col-span-2">
                <label htmlFor="payments-search" className="sr-only">
                  Search payments by booking code, customer, or UTR
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-light" />
                  <input
                    id="payments-search"
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Booking code, customer, UTR..."
                    className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm text-foreground placeholder:text-muted-light"
                  />
                </div>
              </div>

              <div className="xl:col-span-1">
                <label htmlFor="payments-method-filter" className="sr-only">
                  Filter by payment method
                </label>
                <select
                  id="payments-method-filter"
                  value={methodFilter}
                  onChange={(e) => {
                    setLoading(true);
                    setMethodFilter(e.target.value);
                  }}
                  aria-label="Filter by payment method"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="ALL">All Methods</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="RAZORPAY">Razorpay</option>
                </select>
              </div>

              <div className="xl:col-span-1">
                <label htmlFor="payments-status-filter" className="sr-only">
                  Filter by payment status
                </label>
                <select
                  id="payments-status-filter"
                  value={statusFilter}
                  onChange={(e) => {
                    setLoading(true);
                    setStatusFilter(e.target.value);
                  }}
                  aria-label="Filter by payment status"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PAID">PAID</option>
                  <option value="PENDING">PENDING</option>
                  <option value="FAILED">FAILED</option>
                  <option value="REFUNDED">REFUNDED</option>
                </select>
              </div>

              <div className="sm:col-span-2 xl:col-span-2">
                <label htmlFor="payments-date-filter" className="sr-only">
                  Filter by date
                </label>
                <input
                  id="payments-date-filter"
                  type="date"
                  value={dateFilter}
                  onChange={(e) => {
                    setLoading(true);
                    setDateFilter(e.target.value);
                  }}
                  aria-label="Filter by date"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto rounded-xl border border-border bg-surface shadow-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-surface-muted/60 text-xs font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Booking</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Method &amp; Ref</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Loading payments...
                    </td>
                  </tr>
                ) : payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      No payment records match your filters.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id} className="transition-colors hover:bg-surface-muted/40">
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/bookings/${p.booking.id}`}
                          className="font-mono font-semibold text-brand hover:underline"
                        >
                          {p.booking.bookingCode}
                        </Link>
                        <p className="text-xs text-muted-light tabular-nums">
                          {formatIstDateTime(p.paidAt ?? p.createdAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">
                          {p.booking.customer.name}
                        </p>
                        <p className="font-mono text-xs text-muted">
                          {p.booking.vehicle.registrationNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{p.method}</p>
                        {p.providerRef && (
                          <p className="font-mono text-xs text-muted-light">
                            {p.providerRef}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={p.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-foreground tabular-nums">
                        {formatInrFromPaise(p.amountPaise)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {p.status === "PENDING" ? (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(p)}
                            disabled={updatingId === p.id}
                            className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
                          >
                            Mark Paid
                          </button>
                        ) : (
                          <Link
                            href={`/admin/bookings/${p.booking.id}`}
                            className="text-xs font-semibold text-brand hover:underline"
                          >
                            View
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="space-y-3 md:hidden">
            {loading && payments.length === 0 ? (
              Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-28 animate-pulse rounded-xl border border-border bg-surface p-4 shadow-card"
                />
              ))
            ) : payments.length === 0 ? (
              <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted shadow-card">
                No payment records match your filters.
              </p>
            ) : (
              payments.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-border bg-surface p-4 shadow-card space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/admin/bookings/${p.booking.id}`}
                      className="font-mono text-sm font-bold text-brand hover:underline"
                    >
                      {p.booking.bookingCode}
                    </Link>
                    <PaymentStatusBadge status={p.status} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">
                        {p.booking.customer.name}
                      </p>
                      <p className="font-mono text-xs text-muted">
                        {p.booking.vehicle.registrationNumber} · {p.method}
                        {p.providerRef ? ` · ${p.providerRef}` : ""}
                      </p>
                    </div>
                    <p className="text-base font-bold text-foreground tabular-nums shrink-0">
                      {formatInrFromPaise(p.amountPaise)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
                    <span className="text-muted-light tabular-nums">
                      {formatIstDateTime(p.paidAt ?? p.createdAt)}
                    </span>
                    {p.status === "PENDING" ? (
                      <button
                        type="button"
                        onClick={() => handleMarkPaid(p)}
                        disabled={updatingId === p.id}
                        className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-brand-foreground hover:bg-brand-hover disabled:opacity-60"
                      >
                        Mark Paid
                      </button>
                    ) : (
                      <Link
                        href={`/admin/bookings/${p.booking.id}`}
                        className="font-semibold text-brand hover:underline"
                      >
                        Manage Booking
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Record Payment Panel */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-card h-fit">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-foreground">
              Record Payment
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted">
            Recording a PAID payment for an AWAITING_PAYMENT booking
            automatically completes it.
          </p>

          <form onSubmit={handleRecordPayment} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="record-payment-booking"
                className="block text-xs font-medium text-muted mb-1"
              >
                Awaiting Payment Booking
              </label>
              <select
                id="record-payment-booking"
                value={selectedBookingId}
                onChange={(e) => handleSelectBooking(e.target.value)}
                required
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="">-- Select booking --</option>
                {awaitingBookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingCode} · {b.customer.name} (
                    {formatInrFromPaise(b.pricePaise)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="record-payment-amount"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Amount (INR ₹)
                </label>
                <input
                  id="record-payment-amount"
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
                  htmlFor="record-payment-method"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Method
                </label>
                <select
                  id="record-payment-method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as "UPI" | "CASH")}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="record-payment-ref"
                className="block text-xs font-medium text-muted mb-1"
              >
                UPI / Receipt Ref (optional)
              </label>
              <input
                id="record-payment-ref"
                type="text"
                value={providerRef}
                onChange={(e) => setProviderRef(e.target.value)}
                placeholder="UTR / Transaction ID"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="record-payment-notes"
                className="block text-xs font-medium text-muted mb-1"
              >
                Notes (optional)
              </label>
              <input
                id="record-payment-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Received via GPay / Cash"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <button
              type="submit"
              disabled={recording}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
            >
              <CreditCard className="h-4 w-4" />
              <span>{recording ? "Recording..." : "Record Paid Payment"}</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
