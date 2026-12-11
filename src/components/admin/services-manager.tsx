"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { formatInrFromPaise } from "@/server/utils/format";

interface ServiceItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  pricePaise: number;
  durationMinutes: number;
  isRecurringPlan: boolean;
  washesPerMonth: number | null;
  isActive: boolean;
  sortOrder: number;
  _count: { bookings: number };
}

export function ServicesManager() {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Create form
  const [name, setName] = useState("");
  const [priceRupees, setPriceRupees] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("45");
  const [description, setDescription] = useState("");
  const [isRecurringPlan, setIsRecurringPlan] = useState(false);
  const [washesPerMonth, setWashesPerMonth] = useState("4");
  const [creating, setCreating] = useState(false);

  // Inline edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPriceRupees, setEditPriceRupees] = useState("");
  const [editDuration, setEditDuration] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchServices() {
      try {
        const res = await fetch("/api/admin/services", {
          cache: "no-store",
          signal: controller.signal,
        });
        let json: {
          data?: { services?: ServiceItem[] };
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
                : "Failed to load services.")
          );
        }
        if (!cancelled) {
          setServices(json?.data?.services ?? []);
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load services."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchServices();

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
    const rupees = Number(priceRupees);
    const dur = Number(durationMinutes);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError("Enter a valid positive price in INR.");
      return;
    }

    setCreating(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          pricePaise: Math.round(rupees * 100),
          durationMinutes: Math.round(dur),
          isRecurringPlan,
          washesPerMonth: isRecurringPlan ? Number(washesPerMonth) || 4 : null,
          sortOrder: services.length,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to create service.");
      }
      setName("");
      setPriceRupees("");
      setDescription("");
      setIsRecurringPlan(false);
      setFeedback("Service created.");
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create service."
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(svc: ServiceItem) {
    setSavingId(svc.id);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/services", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: svc.id,
          isActive: !svc.isActive,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to update service.");
      }
      setFeedback(
        `${svc.name} ${!svc.isActive ? "activated" : "deactivated"}.`
      );
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update service."
      );
    } finally {
      setSavingId(null);
    }
  }

  function startEdit(svc: ServiceItem) {
    setEditingId(svc.id);
    setEditPriceRupees((svc.pricePaise / 100).toFixed(0));
    setEditDuration(String(svc.durationMinutes));
  }

  async function saveEdit(svc: ServiceItem) {
    const rupees = Number(editPriceRupees);
    const dur = Number(editDuration);
    if (
      !Number.isFinite(rupees) ||
      rupees <= 0 ||
      !Number.isFinite(dur) ||
      dur < 5
    ) {
      setError("Price must be positive and duration at least 5 minutes.");
      return;
    }
    setSavingId(svc.id);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/services", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: svc.id,
          pricePaise: Math.round(rupees * 100),
          durationMinutes: Math.round(dur),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to save changes.");
      }
      setEditingId(null);
      setFeedback(`Updated ${svc.name}.`);
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Services &amp; Pricing
          </h1>
          <p className="text-sm text-muted">
            Configure wash packages, durations, and active availability.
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
        {/* Service List */}
        <div className="space-y-3 lg:col-span-2">
          {loading && services.length === 0 ? (
            Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-28 animate-pulse rounded-xl border border-border bg-surface p-4 shadow-card"
              />
            ))
          ) : (
            services.map((svc) => {
              const isEditing = editingId === svc.id;
              const editPriceId = `edit-price-${svc.id}`;
              const editDurId = `edit-duration-${svc.id}`;
              return (
                <div
                  key={svc.id}
                  className="rounded-xl border border-border bg-surface p-4 shadow-card"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Sparkles className="h-4 w-4 text-brand" />
                        <h2 className="text-base font-semibold text-foreground">
                          {svc.name}
                        </h2>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            svc.isActive
                              ? "bg-success-soft text-success"
                              : "bg-surface-muted text-muted"
                          }`}
                        >
                          {svc.isActive ? "Active" : "Inactive"}
                        </span>
                        {svc.isRecurringPlan && (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand tabular-nums">
                            Monthly ({svc.washesPerMonth ?? 4} washes)
                          </span>
                        )}
                      </div>
                      {svc.description && (
                        <p className="mt-1 text-sm text-muted">
                          {svc.description}
                        </p>
                      )}
                      <p className="mt-1.5 text-xs text-muted-light tabular-nums">
                        Slug: <span className="font-mono">{svc.slug}</span> ·{" "}
                        {svc._count.bookings} bookings
                      </p>
                    </div>

                    <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                      {isEditing ? (
                        <div className="flex flex-wrap items-end gap-2">
                          <div>
                            <label
                              htmlFor={editPriceId}
                              className="block text-[11px] font-medium text-muted mb-0.5"
                            >
                              INR (₹)
                            </label>
                            <input
                              id={editPriceId}
                              type="number"
                              min="1"
                              value={editPriceRupees}
                              onChange={(e) => setEditPriceRupees(e.target.value)}
                              className="w-24 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={editDurId}
                              className="block text-[11px] font-medium text-muted mb-0.5"
                            >
                              Mins
                            </label>
                            <input
                              id={editDurId}
                              type="number"
                              min="5"
                              value={editDuration}
                              onChange={(e) => setEditDuration(e.target.value)}
                              className="w-20 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => saveEdit(svc)}
                            disabled={savingId === svc.id}
                            className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-brand-foreground hover:bg-brand-hover"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface-muted"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <p className="text-lg font-bold text-foreground tabular-nums">
                            {formatInrFromPaise(svc.pricePaise)}
                          </p>
                          <p className="text-xs text-muted tabular-nums">
                            {svc.durationMinutes} mins
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEdit(svc)}
                              className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted"
                            >
                              Edit Price/Duration
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(svc)}
                              disabled={savingId === svc.id}
                              className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted disabled:opacity-60"
                            >
                              {svc.isActive ? "Deactivate" : "Activate"}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {!loading && services.length === 0 && (
            <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted shadow-card">
              No services configured yet.
            </p>
          )}
        </div>

        {/* Create Service Form */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-card h-fit">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-brand" />
            <h2 className="text-base font-semibold text-foreground">
              Add New Service
            </h2>
          </div>
          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="service-name"
                className="block text-xs font-medium text-muted mb-1"
              >
                Service Name
              </label>
              <input
                id="service-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Exterior Foam Wash"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="service-price-inr"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Price (INR ₹)
                </label>
                <input
                  id="service-price-inr"
                  type="number"
                  min="1"
                  step="1"
                  value={priceRupees}
                  onChange={(e) => setPriceRupees(e.target.value)}
                  required
                  placeholder="499"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="service-duration-mins"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Duration (mins)
                </label>
                <input
                  id="service-duration-mins"
                  type="number"
                  min="5"
                  max="480"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  required
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="service-description"
                className="block text-xs font-medium text-muted mb-1"
              >
                Description (optional)
              </label>
              <textarea
                id="service-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What is included in this wash..."
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <label
              htmlFor="service-recurring-toggle"
              className="flex items-center gap-2 text-sm text-foreground cursor-pointer"
            >
              <input
                id="service-recurring-toggle"
                type="checkbox"
                checked={isRecurringPlan}
                onChange={(e) => setIsRecurringPlan(e.target.checked)}
                className="h-4 w-4 rounded border-border"
              />
              <span>Monthly Recurring Plan</span>
            </label>

            {isRecurringPlan && (
              <div>
                <label
                  htmlFor="service-washes-per-month"
                  className="block text-xs font-medium text-muted mb-1"
                >
                  Washes Per Month
                </label>
                <input
                  id="service-washes-per-month"
                  type="number"
                  min="1"
                  max="31"
                  value={washesPerMonth}
                  onChange={(e) => setWashesPerMonth(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
            >
              {creating ? "Creating..." : "Create Service"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
