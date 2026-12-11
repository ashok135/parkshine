"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import {
  STATUS_META,
  type StaffJobDetail,
  type StaffJobPhoto,
  formatParkingSpot,
} from "./types";

interface JobDetailApiResponse {
  data?: {
    job: StaffJobDetail;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

interface PhotoUploadApiResponse {
  data?: {
    photo: StaffJobPhoto;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

interface StaffJobDetailProps {
  jobId: string;
}

function parseJsonSafe<T>(rawText: string): T | Record<string, never> {
  if (!rawText) {
    return {};
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    return {};
  }
}

export function StaffJobDetail({ jobId }: StaffJobDetailProps) {
  const [job, setJob] = useState<StaffJobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [uploadingType, setUploadingType] = useState<"BEFORE" | "AFTER" | null>(
    null
  );
  const [transitioning, setTransitioning] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<StaffJobPhoto | null>(null);

  const beforeInputRef = useRef<HTMLInputElement | null>(null);
  const afterInputRef = useRef<HTMLInputElement | null>(null);
  const refreshControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchJobDetail() {
      try {
        const response = await fetch(`/api/staff/jobs/${jobId}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const rawText = await response.text();
        const payload = parseJsonSafe<JobDetailApiResponse>(rawText);

        if (cancelled || controller.signal.aborted) {
          return;
        }

        if (!response.ok || !payload.data?.job) {
          setError(payload.error?.message ?? "Unable to load job details.");
          setLoading(false);
          return;
        }

        setJob(payload.data.job);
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
        setError("Network error while loading job details.");
        setLoading(false);
      }
    }

    void fetchJobDetail();

    return () => {
      cancelled = true;
      controller.abort();
      refreshControllerRef.current?.abort();
    };
  }, [jobId]);

  useEffect(() => {
    if (!previewPhoto) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewPhoto(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [previewPhoto]);

  const handleRefresh = useCallback(async () => {
    refreshControllerRef.current?.abort();
    const controller = new AbortController();
    refreshControllerRef.current = controller;

    setRefreshing(true);
    setActionError(null);

    try {
      const response = await fetch(`/api/staff/jobs/${jobId}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const rawText = await response.text();
      const payload = parseJsonSafe<JobDetailApiResponse>(rawText);

      if (controller.signal.aborted) {
        return;
      }

      if (!response.ok || !payload.data?.job) {
        setActionError(
          payload.error?.message ?? "Unable to refresh job details."
        );
        return;
      }

      setJob(payload.data.job);
      setError(null);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setActionError("Network error while refreshing job details.");
    } finally {
      if (!controller.signal.aborted) {
        setRefreshing(false);
      }
    }
  }, [jobId]);

  async function handlePhotoSelected(
    type: "BEFORE" | "AFTER",
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setActionError(null);
    setActionSuccess(null);
    setUploadingType(type);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", type);

      const response = await fetch(`/api/staff/jobs/${jobId}/photos`, {
        method: "POST",
        body: formData,
      });

      const rawText = await response.text();
      const payload = parseJsonSafe<PhotoUploadApiResponse>(rawText);
      if (!response.ok || !payload.data?.photo) {
        setActionError(payload.error?.message ?? "Failed to upload photo.");
        return;
      }

      const uploadedPhoto = payload.data.photo;
      setJob((prev) => {
        if (!prev) return prev;
        const nextPhotos = [...prev.photos, uploadedPhoto];
        return {
          ...prev,
          photos: nextPhotos,
          photoCounts: {
            before: nextPhotos.filter((p) => p.type === "BEFORE").length,
            after: nextPhotos.filter((p) => p.type === "AFTER").length,
          },
        };
      });
      setActionSuccess(
        `${type === "BEFORE" ? "Before" : "After"} photo uploaded.`
      );
    } catch {
      setActionError("Network error while uploading photo. Please retry.");
    } finally {
      setUploadingType(null);
    }
  }

  async function handleTransition(action: "START_WASH" | "COMPLETE_WASH") {
    setActionError(null);
    setActionSuccess(null);
    setTransitioning(true);

    try {
      const response = await fetch(`/api/staff/jobs/${jobId}/transition`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action }),
      });

      const rawText = await response.text();
      const payload = parseJsonSafe<JobDetailApiResponse>(rawText);
      if (!response.ok || !payload.data?.job) {
        setActionError(
          payload.error?.message ?? "Unable to update wash status."
        );
        return;
      }

      setJob(payload.data.job);
      setActionSuccess(
        action === "START_WASH"
          ? "Wash started. Customer has been notified."
          : payload.data.job.status === "COMPLETED"
            ? "Wash completed and marked Paid."
            : "Wash completed. Booking is now Awaiting Payment."
      );
    } catch {
      setActionError("Network error while updating status. Please retry.");
    } finally {
      setTransitioning(false);
    }
  }

  if (loading) {
    return (
      <div
        className="flex flex-1 flex-col gap-4 px-4 py-4"
        aria-busy="true"
        aria-label="Loading job details"
      >
        <div className="flex items-center justify-between">
          <div className="h-11 w-24 animate-pulse rounded-xl bg-surface-muted" />
          <div className="h-11 w-28 animate-pulse rounded-xl bg-surface-muted" />
        </div>
        <div className="h-48 animate-pulse rounded-2xl border border-border bg-surface shadow-card" />
        <div className="h-32 animate-pulse rounded-2xl border border-border bg-surface shadow-card" />
        <div className="h-28 animate-pulse rounded-2xl border border-border bg-surface shadow-card" />
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="flex flex-1 flex-col gap-4 px-4 py-6">
        <Link
          href="/staff"
          className="inline-flex h-11 w-fit items-center gap-2 rounded-xl border border-border bg-surface px-3.5 text-sm font-semibold text-foreground shadow-card transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Jobs
        </Link>

        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-danger/25 bg-danger-soft p-4 text-sm font-medium text-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error ?? "Job not found."}</span>
        </div>
      </div>
    );
  }

  const beforePhotos = job.photos.filter((p) => p.type === "BEFORE");
  const afterPhotos = job.photos.filter((p) => p.type === "AFTER");
  const statusMeta = STATUS_META[job.status];
  const isAssigned = job.status === "ASSIGNED";
  const isInProgress = job.status === "IN_PROGRESS";
  const isFinished =
    job.status === "AWAITING_PAYMENT" || job.status === "COMPLETED";
  const isTerminalClosed =
    job.status === "CANCELLED" || job.status === "REJECTED";

  const canStartWash = isAssigned && beforePhotos.length >= 1;
  const canCompleteWash = isInProgress && afterPhotos.length >= 1;

  const vehicleDescriptor = [
    job.vehicle.make,
    job.vehicle.model,
    job.vehicle.color,
  ]
    .filter(Boolean)
    .join(" · ");

  const checklistSteps = [
    {
      step: "1. Before",
      done: beforePhotos.length > 0,
      active: isAssigned && beforePhotos.length === 0,
      icon: beforePhotos.length > 0 ? CheckCircle2 : Camera,
    },
    {
      step: "2. Start",
      done: isInProgress || isFinished,
      active: canStartWash,
      icon: isInProgress || isFinished ? CheckCircle2 : Play,
    },
    {
      step: "3. After",
      done: afterPhotos.length > 0,
      active: isInProgress && afterPhotos.length === 0,
      icon: afterPhotos.length > 0 ? CheckCircle2 : Camera,
    },
    {
      step: "4. Done",
      done: isFinished,
      active: canCompleteWash,
      icon: isFinished ? CheckCircle2 : ShieldCheck,
    },
  ];

  return (
    <div className="flex flex-1 flex-col">
      {/* Hidden camera/file inputs */}
      <input
        ref={beforeInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label="Upload before wash photo"
        className="sr-only"
        onChange={(e) => void handlePhotoSelected("BEFORE", e)}
      />
      <input
        ref={afterInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label="Upload after wash photo"
        className="sr-only"
        onChange={(e) => void handlePhotoSelected("AFTER", e)}
      />

      <div className="flex-1 space-y-4 px-4 py-4 pb-36">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/staff"
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-sm font-semibold text-foreground shadow-card transition-all duration-150 hover:border-border-strong hover:bg-surface-muted active:scale-[0.985]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Jobs</span>
          </Link>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusMeta.className}`}
            >
              {statusMeta.label}
            </span>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface text-foreground shadow-card transition-all duration-150 hover:border-border-strong hover:bg-surface-muted active:scale-[0.985] disabled:opacity-50"
              aria-label="Refresh job"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin text-brand" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Feedback banners */}
        {actionError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{actionError}</span>
          </div>
        )}
        {actionSuccess && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-success/25 bg-success-soft px-4 py-3 text-sm font-medium text-success"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* Vehicle & Parking Spot Card */}
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-muted">
              {job.bookingCode}
            </span>
            <span className="tabular-nums inline-flex items-center gap-1 rounded-lg bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {job.scheduledAtIst}
            </span>
          </div>

          <div className="mt-3 inline-flex items-center gap-2.5 rounded-xl border border-border-strong bg-surface-muted/75 px-3 py-1.5">
            <span
              className="h-5 w-1 rounded-full bg-brand"
              aria-hidden="true"
            />
            <h1 className="font-mono text-2xl font-bold tracking-wider text-foreground">
              {job.vehicle.registrationNumber}
            </h1>
          </div>

          <p className="mt-2 text-sm font-medium text-muted">
            {vehicleDescriptor || job.vehicle.vehicleType}
          </p>

          <div className="mt-4 space-y-2 rounded-xl border border-border/80 bg-surface-muted/65 p-3.5 text-sm">
            <div className="flex items-start gap-2.5">
              <MapPin
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="font-semibold text-foreground">
                  {job.location.name}
                </p>
                <p className="font-semibold text-foreground">
                  {formatParkingSpot(job)}
                </p>
                {job.notes && (
                  <p className="pt-1 text-xs text-muted">
                    Landmark / Note: {job.notes}
                  </p>
                )}
                {job.assignmentNotes && (
                  <p className="pt-0.5 text-xs font-medium text-brand">
                    Dispatch Note: {job.assignmentNotes}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Customer & Service Card */}
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <User className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {job.customer.name}
                </p>
                <p className="tabular-nums truncate text-xs text-muted">
                  {job.customer.mobile ?? "No mobile number"}
                </p>
              </div>
            </div>

            {job.customer.mobile && (
              <a
                href={`tel:${job.customer.mobile}`}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-brand/20 bg-brand-soft px-3.5 text-xs font-semibold text-brand transition-all duration-150 hover:bg-brand hover:text-brand-foreground active:scale-[0.985]"
              >
                <Phone className="h-4 w-4" aria-hidden="true" />
                <span>Call</span>
              </a>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/80 pt-3 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <Car
                className="h-4 w-4 shrink-0 text-muted"
                aria-hidden="true"
              />
              <span className="truncate font-semibold text-foreground">
                {job.service.name}
              </span>
              <span className="tabular-nums shrink-0 text-xs text-muted">
                ({job.service.durationMinutes}m)
              </span>
            </div>
            <span className="tabular-nums shrink-0 font-bold text-foreground">
              {job.priceFormatted}
            </span>
          </div>
        </section>

        {/* 4-Step Workflow Progress */}
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <h2 className="text-xs font-semibold tracking-wide text-muted">
            Wash Checklist
          </h2>
          <ol className="mt-3 grid grid-cols-4 gap-2 text-center text-[11px] font-semibold">
            {checklistSteps.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.step}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2.5 transition-colors ${
                    item.done
                      ? "border-success/30 bg-success-soft text-success"
                      : item.active
                        ? "border-brand/35 bg-brand-soft text-brand"
                        : "border-border bg-surface-muted text-muted"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.step}</span>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Photos Section */}
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-foreground">
              Before &amp; After Photos
            </h2>
            <span className="tabular-nums text-xs font-semibold text-muted">
              {beforePhotos.length} Before · {afterPhotos.length} After
            </span>
          </div>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-semibold text-muted">
                Before Wash (
                <span className="tabular-nums">{beforePhotos.length}</span>)
              </p>
              {beforePhotos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-strong bg-surface-muted/70 px-3 py-4 text-center text-xs text-muted">
                  No before photos yet. Capture at least 1 photo to start wash.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {beforePhotos.map((photo, index) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setPreviewPhoto(photo)}
                      aria-label={`View before wash photo ${index + 1}`}
                      className="group relative aspect-square overflow-hidden rounded-xl border border-border bg-surface-muted transition-transform duration-150 active:scale-[0.98]"
                    >
                      <Image
                        src={photo.url}
                        alt={`Before wash photo ${index + 1}`}
                        fill
                        unoptimized
                        sizes="(max-width: 512px) 30vw, 160px"
                        className="object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-muted">
                After Wash (
                <span className="tabular-nums">{afterPhotos.length}</span>)
              </p>
              {afterPhotos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-strong bg-surface-muted/70 px-3 py-4 text-center text-xs text-muted">
                  No after photos yet. Capture after finishing the wash.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {afterPhotos.map((photo, index) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setPreviewPhoto(photo)}
                      aria-label={`View after wash photo ${index + 1}`}
                      className="group relative aspect-square overflow-hidden rounded-xl border border-border bg-surface-muted transition-transform duration-150 active:scale-[0.98]"
                    >
                      <Image
                        src={photo.url}
                        alt={`After wash photo ${index + 1}`}
                        fill
                        unoptimized
                        sizes="(max-width: 512px) 30vw, 160px"
                        className="object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Sticky Thumb-Friendly Bottom Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur-md pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-lg px-4 pt-3">
          {isAssigned && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => beforeInputRef.current?.click()}
                disabled={uploadingType !== null || transitioning}
                className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-brand/30 bg-brand-soft px-3 text-sm font-semibold text-brand transition-all duration-150 hover:bg-brand hover:text-brand-foreground active:scale-[0.985] disabled:opacity-50"
              >
                {uploadingType === "BEFORE" ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="h-5 w-5" aria-hidden="true" />
                )}
                <span>
                  {uploadingType === "BEFORE" ? "Uploading..." : "Before Photo"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleTransition("START_WASH")}
                disabled={!canStartWash || transitioning || uploadingType !== null}
                className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-brand px-3 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {transitioning ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5" aria-hidden="true" />
                )}
                <span>Start Wash</span>
              </button>
            </div>
          )}

          {isInProgress && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => afterInputRef.current?.click()}
                disabled={uploadingType !== null || transitioning}
                className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-brand/30 bg-brand-soft px-3 text-sm font-semibold text-brand transition-all duration-150 hover:bg-brand hover:text-brand-foreground active:scale-[0.985] disabled:opacity-50"
              >
                {uploadingType === "AFTER" ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="h-5 w-5" aria-hidden="true" />
                )}
                <span>
                  {uploadingType === "AFTER" ? "Uploading..." : "After Photo"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleTransition("COMPLETE_WASH")}
                disabled={
                  !canCompleteWash || transitioning || uploadingType !== null
                }
                className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-success px-3 text-sm font-semibold text-white shadow-card transition-all duration-150 hover:opacity-95 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {transitioning ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                )}
                <span>Submit Done</span>
              </button>
            </div>
          )}

          {isFinished && (
            <div className="flex items-center justify-between gap-3">
              <div
                className={`flex items-center gap-2 text-sm font-semibold ${
                  job.status === "COMPLETED" ? "text-success" : "text-accent"
                }`}
              >
                {job.status === "COMPLETED" ? (
                  <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {job.status === "COMPLETED"
                    ? "Completed & Paid"
                    : "Completed · Awaiting Payment"}
                </span>
              </div>
              <Link
                href="/staff"
                className="inline-flex h-12 shrink-0 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Back to Jobs
              </Link>
            </div>
          )}

          {isTerminalClosed && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-danger">
                Job {statusMeta.label}
              </span>
              <Link
                href="/staff"
                className="inline-flex h-12 shrink-0 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Back to Jobs
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Photo Preview Modal */}
      {previewPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
          className="fixed inset-0 z-50 flex flex-col bg-foreground/95 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div className="flex items-center justify-between text-white">
            <span className="text-sm font-semibold">
              {previewPhoto.type === "BEFORE" ? "Before Wash" : "After Wash"}
            </span>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-hidden py-4">
            <Image
              src={previewPhoto.url}
              alt={`${previewPhoto.type === "BEFORE" ? "Before" : "After"} wash photo`}
              width={1200}
              height={900}
              unoptimized
              className="max-h-[82dvh] max-w-full h-auto w-auto rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
