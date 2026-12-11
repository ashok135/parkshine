"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Camera,
  Car,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  MapPin,
  RefreshCw,
} from "lucide-react";
import {
  STATUS_META,
  type StaffJobSummary,
  formatParkingSpot,
} from "./types";

interface JobsApiResponse {
  data?: {
    active: StaffJobSummary[];
    history: StaffJobSummary[];
  };
  error?: {
    code?: string;
    message?: string;
  };
}

function parseJobsPayload(rawText: string): JobsApiResponse {
  if (!rawText) {
    return {};
  }
  try {
    return JSON.parse(rawText) as JobsApiResponse;
  } catch {
    return {};
  }
}

export function StaffJobsList() {
  const [tab, setTab] = useState<"active" | "history">("active");
  const [activeJobs, setActiveJobs] = useState<StaffJobSummary[]>([]);
  const [historyJobs, setHistoryJobs] = useState<StaffJobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchInitialJobs() {
      try {
        const response = await fetch("/api/staff/jobs", {
          cache: "no-store",
          signal: controller.signal,
        });
        const rawText = await response.text();
        const payload = parseJobsPayload(rawText);

        if (cancelled || controller.signal.aborted) {
          return;
        }

        if (!response.ok || !payload.data) {
          setError(
            payload.error?.message ?? "Unable to load assigned jobs."
          );
          setLoading(false);
          return;
        }

        setActiveJobs(payload.data.active);
        setHistoryJobs(payload.data.history);
        setError(null);
        setLoading(false);
      } catch (err) {
        if (
          cancelled ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setError("Network error while loading jobs. Tap refresh to retry.");
        setLoading(false);
      }
    }

    void fetchInitialJobs();

    return () => {
      cancelled = true;
      controller.abort();
      refreshControllerRef.current?.abort();
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    refreshControllerRef.current?.abort();
    const controller = new AbortController();
    refreshControllerRef.current = controller;

    setRefreshing(true);
    setError(null);

    try {
      const response = await fetch("/api/staff/jobs", {
        cache: "no-store",
        signal: controller.signal,
      });
      const rawText = await response.text();
      const payload = parseJobsPayload(rawText);

      if (controller.signal.aborted) {
        return;
      }

      if (!response.ok || !payload.data) {
        setError(payload.error?.message ?? "Unable to load assigned jobs.");
        return;
      }

      setActiveJobs(payload.data.active);
      setHistoryJobs(payload.data.history);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setError("Network error while loading jobs. Tap refresh to retry.");
    } finally {
      if (!controller.signal.aborted) {
        setRefreshing(false);
      }
    }
  }, []);

  const jobs = tab === "active" ? activeJobs : historyJobs;

  return (
    <div className="flex flex-1 flex-col gap-4 px-4 py-5 pb-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">
            My Wash Jobs
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted">
            Select a bay assignment to capture photos and update progress
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing || loading}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-foreground shadow-card transition-all duration-150 hover:border-border-strong hover:bg-surface-muted active:scale-[0.985] disabled:opacity-50"
          aria-label="Refresh jobs"
        >
          <RefreshCw
            className={`h-4.5 w-4.5 ${refreshing ? "animate-spin text-brand" : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Job list filter"
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-surface-muted p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "active"}
          aria-controls="staff-jobs-panel"
          onClick={() => setTab("active")}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all duration-150 active:scale-[0.985] ${
            tab === "active"
              ? "bg-surface text-foreground shadow-card"
              : "text-muted hover:text-foreground"
          }`}
        >
          <span>Active Jobs</span>
          <span
            className={`tabular-nums rounded-full px-2 py-0.5 text-xs font-semibold ${
              tab === "active"
                ? "bg-brand text-brand-foreground"
                : "bg-border text-muted"
            }`}
          >
            {activeJobs.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          aria-controls="staff-jobs-panel"
          onClick={() => setTab("history")}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all duration-150 active:scale-[0.985] ${
            tab === "history"
              ? "bg-surface text-foreground shadow-card"
              : "text-muted hover:text-foreground"
          }`}
        >
          <span>History</span>
          <span
            className={`tabular-nums rounded-full px-2 py-0.5 text-xs font-semibold ${
              tab === "history"
                ? "bg-brand text-brand-foreground"
                : "bg-border text-muted"
            }`}
          >
            {historyJobs.length}
          </span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="shrink-0 rounded-lg border border-danger/30 bg-surface px-2.5 py-1 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft"
          >
            Retry
          </button>
        </div>
      )}

      <div id="staff-jobs-panel" role="tabpanel" className="flex flex-1 flex-col">
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading jobs">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="rounded-2xl border border-border bg-surface p-4 shadow-card space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="h-5 w-36 animate-pulse rounded-lg bg-surface-muted" />
                  <div className="h-6 w-20 animate-pulse rounded-lg bg-surface-muted" />
                </div>
                <div className="h-8 w-32 animate-pulse rounded-lg bg-surface-muted" />
                <div className="h-4 w-48 animate-pulse rounded bg-surface-muted" />
              </div>
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center shadow-card">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-muted text-brand">
              {tab === "active" ? (
                <ClipboardList className="h-6 w-6" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <p className="text-base font-semibold text-foreground">
              {tab === "active"
                ? "No active jobs assigned"
                : "No completed jobs yet"}
            </p>
            <p className="mt-1 max-w-xs text-sm text-muted">
              {tab === "active"
                ? "New washes assigned to you by operations will appear here."
                : "Finished washes will show up in your history."}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {jobs.map((job) => {
              const statusMeta = STATUS_META[job.status];
              const vehicleDescriptor = [
                job.vehicle.make,
                job.vehicle.model,
                job.vehicle.color,
              ]
                .filter(Boolean)
                .join(" · ");

              const hasAnyPhoto =
                job.photoCounts.before > 0 || job.photoCounts.after > 0;

              return (
                <Link
                  key={job.id}
                  href={`/staff/jobs/${job.id}`}
                  className="block rounded-2xl border border-border bg-surface p-4 shadow-card transition-all duration-150 hover:border-brand/45 active:scale-[0.985]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-muted">
                          {job.bookingCode}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-border-strong bg-surface-muted/75 px-2.5 py-1">
                        <span
                          className="h-3.5 w-1 rounded-full bg-brand"
                          aria-hidden="true"
                        />
                        <h2 className="font-mono text-base font-bold tracking-wider text-foreground">
                          {job.vehicle.registrationNumber}
                        </h2>
                      </div>

                      {vehicleDescriptor && (
                        <p className="mt-1.5 text-xs font-medium text-muted">
                          {vehicleDescriptor}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="tabular-nums inline-flex items-center gap-1 rounded-lg bg-surface-muted px-2.5 py-1 text-xs font-semibold text-foreground">
                        <Clock
                          className="h-3.5 w-3.5 text-brand"
                          aria-hidden="true"
                        />
                        {job.scheduledTimeIst}
                      </span>
                      <ChevronRight
                        className="mt-2 h-5 w-5 text-muted-light"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 border-t border-border/80 pt-3 text-xs text-muted">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0 text-brand"
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold text-foreground">
                        {job.location.name}
                      </span>
                      <span className="text-muted-light" aria-hidden="true">
                        ·
                      </span>
                      <span className="truncate font-semibold text-foreground">
                        {formatParkingSpot(job)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 truncate">
                        <Car
                          className="h-3.5 w-3.5 shrink-0 text-muted"
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium">
                          {job.service.name}
                        </span>
                      </div>

                      <div
                        className={`tabular-nums inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          hasAnyPhoto
                            ? "border-accent/25 bg-accent-soft text-accent"
                            : "border-border bg-surface-muted text-muted"
                        }`}
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {job.photoCounts.before} Before ·{" "}
                          {job.photoCounts.after} After
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
