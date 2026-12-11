"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Car, RefreshCw, Search, Users } from "lucide-react";
import { formatIstDate } from "@/server/utils/format";

interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  createdAt: string;
  bookingCount: number;
  vehicles: Array<{
    id: string;
    registrationNumber: string;
    make: string | null;
    model: string | null;
    color: string | null;
    vehicleType: string;
  }>;
  latestBooking: {
    id: string;
    bookingCode: string;
    status: string;
    scheduledStart: string;
  } | null;
}

export function CustomersManager() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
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

    async function fetchCustomers() {
      try {
        const qs = new URLSearchParams();
        if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
        const res = await fetch(`/api/admin/customers?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        let json: {
          data?: { customers?: CustomerRow[] };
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
                : "Failed to load customers.")
          );
        }
        if (!cancelled) {
          setCustomers(json?.data?.customers ?? []);
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load customers."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchCustomers();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedSearch, reloadToken]);

  function handleRefresh() {
    setLoading(true);
    setError(null);
    setIsDbError(false);
    setReloadToken((t) => t + 1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Customers &amp; Vehicles
          </h1>
          <p className="text-sm text-muted">
            Directory of customers, registered vehicles, and booking counts.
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

      <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
        <div className="max-w-md">
          <label
            htmlFor="customers-search"
            className="block text-xs font-medium text-muted mb-1"
          >
            Search directory
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-light" />
            <input
              id="customers-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email, or vehicle plate..."
              className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm text-foreground placeholder:text-muted-light"
            />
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
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-current/25 bg-surface px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-muted sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && customers.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-40 animate-pulse rounded-xl border border-border bg-surface p-4 shadow-card"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {customers.map((customer) => (
            <div
              key={customer.id}
              className="rounded-xl border border-border bg-surface p-4 shadow-card"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-brand shrink-0" />
                    <h2 className="truncate text-base font-semibold text-foreground">
                      {customer.name}
                    </h2>
                  </div>
                  <p className="mt-0.5 text-sm text-muted truncate">
                    {customer.phone ?? "No phone"} · {customer.email}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand tabular-nums">
                  {customer.bookingCount}{" "}
                  {customer.bookingCount === 1 ? "booking" : "bookings"}
                </span>
              </div>

              <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-light tabular-nums">
                  Vehicles ({customer.vehicles.length})
                </p>
                {customer.vehicles.length === 0 ? (
                  <p className="text-xs text-muted">No vehicles registered.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {customer.vehicles.map((v) => (
                      <span
                        key={v.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-muted/60 px-2.5 py-1 text-xs font-medium text-foreground"
                      >
                        <Car className="h-3.5 w-3.5 text-brand" />
                        <span className="font-mono">{v.registrationNumber}</span>
                        {(v.make || v.model) && (
                          <span className="text-muted">
                            ({[v.make, v.model].filter(Boolean).join(" ")})
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-muted-light tabular-nums">
                <span>Joined {formatIstDate(customer.createdAt)}</span>
                {customer.latestBooking && (
                  <Link
                    href={`/admin/bookings/${customer.latestBooking.id}`}
                    className="font-mono font-semibold text-brand hover:underline"
                  >
                    Latest: {customer.latestBooking.bookingCode}
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && customers.length === 0 && (
        <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted shadow-card">
          No customers found.
        </p>
      )}
    </div>
  );
}
