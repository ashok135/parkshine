"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  Save,
} from "lucide-react";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

interface ScheduleRow {
  id: string;
  locationId: string;
  dayOfWeek: number;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
  slotIntervalMinutes: number;
  bufferMinutes: number;
  maxConcurrentBookings: number;
}

interface LocationWithSchedules {
  id: string;
  name: string;
  slug: string;
  address: string;
  autoAssignStaff?: boolean;
  schedules: ScheduleRow[];
}

function isRowTimeInvalid(row: ScheduleRow): boolean {
  if (!row.isOpen) return false;
  return !row.openTime || !row.closeTime || row.openTime >= row.closeTime;
}

export function SchedulesManager() {
  const [locations, setLocations] = useState<LocationWithSchedules[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string>("");
  const selectedLocationIdRef = useRef<string>("");
  const [draftSchedules, setDraftSchedules] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDbError, setIsDbError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    selectedLocationIdRef.current = selectedLocationId;
  }, [selectedLocationId]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchSchedules() {
      try {
        const res = await fetch("/api/admin/schedules", {
          cache: "no-store",
          signal: controller.signal,
        });
        let json: {
          data?: { locations?: LocationWithSchedules[] };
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
                : "Failed to load schedules.")
          );
        }

        const locs: LocationWithSchedules[] = json?.data?.locations ?? [];
        const currentSelected = selectedLocationIdRef.current;
        const activeLoc =
          locs.find((l) => l.id === currentSelected) ?? locs[0] ?? null;

        if (!cancelled) {
          setLocations(locs);
          if (activeLoc) {
            setSelectedLocationId(activeLoc.id);
            selectedLocationIdRef.current = activeLoc.id;
            setDraftSchedules(activeLoc.schedules);
          } else {
            setDraftSchedules([]);
          }
          setError(null);
          setIsDbError(false);
        }
      } catch (err) {
        if (controller.signal.aborted || cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load schedules."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchSchedules();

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

  function handleLocationChange(locId: string) {
    setSelectedLocationId(locId);
    selectedLocationIdRef.current = locId;
    const found = locations.find((l) => l.id === locId);
    setDraftSchedules(found?.schedules ?? []);
    setFeedback(null);
    setError(null);
  }

  function updateRow(
    dayOfWeek: number,
    patch: Partial<Omit<ScheduleRow, "id" | "locationId" | "dayOfWeek">>
  ) {
    setDraftSchedules((prev) =>
      prev.map((row) =>
        row.dayOfWeek === dayOfWeek ? { ...row, ...patch } : row
      )
    );
  }

  const invalidDays = draftSchedules.filter(isRowTimeInvalid);
  const hasInvalidTimes = invalidDays.length > 0;

  async function handleSaveAll() {
    if (!selectedLocationId || draftSchedules.length === 0) return;
    if (hasInvalidTimes) {
      const names = invalidDays
        .map((d) => DAY_NAMES[d.dayOfWeek] ?? `Day ${d.dayOfWeek}`)
        .join(", ");
      setError(`Open time must be earlier than close time for: ${names}.`);
      return;
    }

    setSaving(true);
    setError(null);
    setIsDbError(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: selectedLocationId,
          schedules: draftSchedules.map((s) => ({
            dayOfWeek: s.dayOfWeek,
            isOpen: s.isOpen,
            openTime: s.openTime,
            closeTime: s.closeTime,
            slotIntervalMinutes: Number(s.slotIntervalMinutes),
            bufferMinutes: Number(s.bufferMinutes),
            maxConcurrentBookings: Number(s.maxConcurrentBookings),
          })),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const dbDown =
          res.status === 503 || json?.error?.code === "DATABASE_UNAVAILABLE";
        setIsDbError(dbDown);
        throw new Error(json?.error?.message ?? "Failed to save schedules.");
      }
      setFeedback("Operating hours, buffer, and capacity saved.");
      setReloadToken((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save schedules."
      );
    } finally {
      setSaving(false);
    }
  }

  const [togglingAutoAssign, setTogglingAutoAssign] = useState(false);

  const selectedLocation =
    locations.find((l) => l.id === selectedLocationId) ?? locations[0] ?? null;

  async function handleToggleAutoAssign() {
    if (!selectedLocation) return;
    const nextValue = !selectedLocation.autoAssignStaff;
    setTogglingAutoAssign(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: selectedLocation.id,
          autoAssignStaff: nextValue,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Failed to update auto-assign.");
      }
      setLocations((prev) =>
        prev.map((l) =>
          l.id === selectedLocation.id ? { ...l, autoAssignStaff: nextValue } : l
        )
      );
      setFeedback(
        nextValue
          ? "Auto-Assign Free Staff enabled. New bookings will automatically assign a free specialist & alert them."
          : "Auto-Assign Free Staff disabled. Admin will assign bookings manually."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update auto-assign."
      );
    } finally {
      setTogglingAutoAssign(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Slots &amp; Capacity
          </h1>
          <p className="text-sm text-muted">
            Configure operating days, IST hours, buffer minutes, and concurrent
            bay capacity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving || draftSchedules.length === 0 || hasInvalidTimes}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Save All Days"}</span>
          </button>
        </div>
      </div>

      {selectedLocation && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-foreground">
              Auto-Assign Free Staff ({selectedLocation.name})
            </p>
            <p className="mt-0.5 text-xs text-muted">
              When enabled, new bookings automatically assign an available staff
              member for that time slot and send them a WhatsApp/live alert.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(selectedLocation.autoAssignStaff)}
            disabled={togglingAutoAssign}
            onClick={handleToggleAutoAssign}
            className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
              selectedLocation.autoAssignStaff
                ? "bg-success text-white"
                : "border border-border bg-surface-muted text-foreground hover:bg-background"
            }`}
          >
            {togglingAutoAssign
              ? "Updating..."
              : selectedLocation.autoAssignStaff
                ? "Auto-Assign: ON"
                : "Auto-Assign: OFF"}
          </button>
        </div>
      )}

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

      {locations.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-card">
          <CalendarClock className="h-4 w-4 text-brand" />
          <label
            htmlFor="schedules-location-select"
            className="text-sm font-medium text-foreground"
          >
            Location:
          </label>
          <select
            id="schedules-location-select"
            value={selectedLocationId}
            onChange={(e) => handleLocationChange(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
          >
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} ({loc.slug})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-border bg-surface shadow-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-surface-muted/60 text-xs font-semibold uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3">Day</th>
              <th className="px-4 py-3">Open</th>
              <th className="px-4 py-3">Open Time (IST)</th>
              <th className="px-4 py-3">Close Time (IST)</th>
              <th className="px-4 py-3">Buffer (mins)</th>
              <th className="px-4 py-3">Max Concurrent</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && draftSchedules.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  Loading schedules...
                </td>
              </tr>
            ) : draftSchedules.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  No schedules found for this location.
                </td>
              </tr>
            ) : (
              draftSchedules.map((row) => {
                const dayName = DAY_NAMES[row.dayOfWeek] ?? `Day ${row.dayOfWeek}`;
                const timeInvalid = isRowTimeInvalid(row);
                return (
                  <tr
                    key={row.dayOfWeek}
                    className={`transition-colors ${
                      timeInvalid
                        ? "bg-danger-soft/35"
                        : "hover:bg-surface-muted/30"
                    }`}
                  >
                    <td className="px-4 py-3 font-semibold text-foreground">
                      <span>{dayName}</span>
                      {timeInvalid && (
                        <p className="mt-0.5 text-xs font-medium text-danger">
                          Open time must precede close time
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.isOpen}
                          onChange={(e) =>
                            updateRow(row.dayOfWeek, { isOpen: e.target.checked })
                          }
                          aria-label={`${dayName} open status`}
                          className="h-4 w-4 rounded border-border"
                        />
                        <span className="text-xs text-muted">
                          {row.isOpen ? "Open" : "Closed"}
                        </span>
                      </label>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        value={row.openTime}
                        disabled={!row.isOpen}
                        aria-label={`${dayName} open time IST`}
                        aria-invalid={timeInvalid || undefined}
                        onChange={(e) =>
                          updateRow(row.dayOfWeek, { openTime: e.target.value })
                        }
                        className={`rounded-lg border bg-background px-2.5 py-1.5 text-sm tabular-nums disabled:opacity-50 ${
                          timeInvalid ? "border-danger" : "border-border"
                        }`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        value={row.closeTime}
                        disabled={!row.isOpen}
                        aria-label={`${dayName} close time IST`}
                        aria-invalid={timeInvalid || undefined}
                        onChange={(e) =>
                          updateRow(row.dayOfWeek, { closeTime: e.target.value })
                        }
                        className={`rounded-lg border bg-background px-2.5 py-1.5 text-sm tabular-nums disabled:opacity-50 ${
                          timeInvalid ? "border-danger" : "border-border"
                        }`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="0"
                        max="120"
                        value={row.bufferMinutes}
                        aria-label={`${dayName} buffer minutes`}
                        onChange={(e) =>
                          updateRow(row.dayOfWeek, {
                            bufferMinutes: Number(e.target.value),
                          })
                        }
                        className="w-24 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={row.maxConcurrentBookings}
                        aria-label={`${dayName} max concurrent bookings`}
                        onChange={(e) =>
                          updateRow(row.dayOfWeek, {
                            maxConcurrentBookings: Number(e.target.value),
                          })
                        }
                        className="w-24 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Card View */}
      <div className="space-y-3 md:hidden">
        {loading && draftSchedules.length === 0 ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-xl border border-border bg-surface p-4 shadow-card"
            />
          ))
        ) : draftSchedules.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted shadow-card">
            No schedules found for this location.
          </p>
        ) : (
          draftSchedules.map((row) => {
            const dayName = DAY_NAMES[row.dayOfWeek] ?? `Day ${row.dayOfWeek}`;
            const timeInvalid = isRowTimeInvalid(row);
            const openId = `mobile-open-${row.dayOfWeek}`;
            const openTimeId = `mobile-open-time-${row.dayOfWeek}`;
            const closeTimeId = `mobile-close-time-${row.dayOfWeek}`;
            const bufferId = `mobile-buffer-${row.dayOfWeek}`;
            const capId = `mobile-cap-${row.dayOfWeek}`;

            return (
              <div
                key={row.dayOfWeek}
                className={`rounded-xl border bg-surface p-4 shadow-card space-y-3 ${
                  timeInvalid ? "border-danger" : "border-border"
                }`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-foreground">
                    {dayName}
                  </h2>
                  <label
                    htmlFor={openId}
                    className="inline-flex items-center gap-2 text-xs font-medium text-muted"
                  >
                    <input
                      id={openId}
                      type="checkbox"
                      checked={row.isOpen}
                      onChange={(e) =>
                        updateRow(row.dayOfWeek, { isOpen: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-border"
                    />
                    <span>{row.isOpen ? "Open" : "Closed"}</span>
                  </label>
                </div>

                {timeInvalid && (
                  <p className="rounded-lg bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger">
                    Open time must be earlier than close time.
                  </p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor={openTimeId}
                      className="block text-xs font-medium text-muted mb-1"
                    >
                      Open Time (IST)
                    </label>
                    <input
                      id={openTimeId}
                      type="time"
                      value={row.openTime}
                      disabled={!row.isOpen}
                      onChange={(e) =>
                        updateRow(row.dayOfWeek, { openTime: e.target.value })
                      }
                      className={`w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm tabular-nums disabled:opacity-50 ${
                        timeInvalid ? "border-danger" : "border-border"
                      }`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={closeTimeId}
                      className="block text-xs font-medium text-muted mb-1"
                    >
                      Close Time (IST)
                    </label>
                    <input
                      id={closeTimeId}
                      type="time"
                      value={row.closeTime}
                      disabled={!row.isOpen}
                      onChange={(e) =>
                        updateRow(row.dayOfWeek, { closeTime: e.target.value })
                      }
                      className={`w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm tabular-nums disabled:opacity-50 ${
                        timeInvalid ? "border-danger" : "border-border"
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor={bufferId}
                      className="block text-xs font-medium text-muted mb-1"
                    >
                      Buffer (mins)
                    </label>
                    <input
                      id={bufferId}
                      type="number"
                      min="0"
                      max="120"
                      value={row.bufferMinutes}
                      onChange={(e) =>
                        updateRow(row.dayOfWeek, {
                          bufferMinutes: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={capId}
                      className="block text-xs font-medium text-muted mb-1"
                    >
                      Max Concurrent
                    </label>
                    <input
                      id={capId}
                      type="number"
                      min="1"
                      max="50"
                      value={row.maxConcurrentBookings}
                      onChange={(e) =>
                        updateRow(row.dayOfWeek, {
                          maxConcurrentBookings: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
