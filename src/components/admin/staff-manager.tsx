"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  UserPlus,
} from "lucide-react";

interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  locationId: string | null;
  location: { id: string; name: string } | null;
  activeJobsCount: number;
  totalAssignmentsCount: number;
}

interface LocationOption {
  id: string;
  name: string;
}

export function StaffManager() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Create form
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [locationId, setLocationId] = useState("");
  const [creating, setCreating] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchStaff() {
      try {
        const res = await fetch("/api/admin/staff", {
          cache: "no-store",
          signal: controller.signal,
        });
        let json: {
          data?: { staff?: StaffMember[]; locations?: LocationOption[] };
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
                : "Failed to load staff.")
          );
        }
        if (!cancelled) {
          setStaff(json?.data?.staff ?? []);
          setLocations(json?.data?.locations ?? []);
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load staff.");
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchStaff();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadToken]);

  function handleRefresh() {
    setLoading(true);
    setError(null);
    setIsDbError(false);
    setReloadToken((t) => t + 1);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          password,
          locationId: locationId || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to create staff.");
      }
      setName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setFeedback("Staff account created.");
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create staff.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(member: StaffMember) {
    setTogglingId(member.id);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: member.id,
          isActive: !member.isActive,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to update staff.");
      }
      setFeedback(
        `${member.name} ${!member.isActive ? "activated" : "deactivated"}.`
      );
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update staff.");
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Staff Specialists
          </h1>
          <p className="text-sm text-muted">
            Manage field wash specialists, location assignments, and access.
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {loading && staff.length === 0 ? (
            Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 animate-pulse rounded-xl border border-border bg-surface p-4 shadow-card"
              />
            ))
          ) : (
            staff.map((member) => (
              <div
                key={member.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-card sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-foreground">
                      {member.name}
                    </h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        member.isActive
                          ? "bg-success-soft text-success"
                          : "bg-surface-muted text-muted"
                      }`}
                    >
                      {member.isActive ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-muted truncate">
                    {member.email}
                    {member.phone ? ` · ${member.phone}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-light tabular-nums">
                    {member.location?.name ?? "All Locations"} ·{" "}
                    {member.activeJobsCount} active jobs ·{" "}
                    {member.totalAssignmentsCount} total assignments
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleActive(member)}
                  disabled={togglingId === member.id}
                  className="self-start sm:self-center rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted disabled:opacity-60"
                >
                  {member.isActive ? "Deactivate" : "Activate"}
                </button>
              </div>
            ))
          )}
          {!loading && staff.length === 0 && (
            <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted shadow-card">
              No staff accounts found.
            </p>
          )}
        </div>

        <section className="rounded-xl border border-border bg-surface p-5 shadow-card h-fit">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-foreground">
              Add Staff Specialist
            </h2>
          </div>
          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="staff-full-name"
                className="block text-xs font-medium text-muted mb-1"
              >
                Full Name
              </label>
              <input
                id="staff-full-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Ramesh Kumar"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="staff-email"
                className="block text-xs font-medium text-muted mb-1"
              >
                Email
              </label>
              <input
                id="staff-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="ramesh@parkshine.in"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="staff-mobile"
                className="block text-xs font-medium text-muted mb-1"
              >
                Mobile (optional)
              </label>
              <input
                id="staff-mobile"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="staff-password"
                className="block text-xs font-medium text-muted mb-1"
              >
                Password (min 8 chars)
              </label>
              <input
                id="staff-password"
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="staff-location"
                className="block text-xs font-medium text-muted mb-1"
              >
                Primary Location (optional)
              </label>
              <select
                id="staff-location"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="">All Locations</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
            >
              {creating ? "Creating..." : "Create Staff Account"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
