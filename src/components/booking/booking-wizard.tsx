"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { StepIndicator } from "./step-indicator";
import {
  type AvailabilitySlot,
  type BookingConfirmationData,
  type BookingFormData,
  type BookingLocation,
  type BookingSchedule,
  type BookingService,
  formatInrClient,
  normalizeIndianMobileInput,
} from "./types";

interface BookingWizardProps {
  location: BookingLocation;
  services: BookingService[];
  schedules: BookingSchedule[];
  initialServiceSlugOrId?: string;
  initialDateOptions: Array<{
    dateStr: string;
    label: string;
    dayLabel: string;
    dayOfWeek: number;
  }>;
}

const VEHICLE_TYPES = [
  { value: "HATCHBACK", label: "Hatchback" },
  { value: "SEDAN", label: "Sedan" },
  { value: "SUV", label: "SUV" },
  { value: "MUV", label: "MUV" },
  { value: "LUXURY", label: "Luxury" },
] as const;

const COMMON_FLOORS = ["B1", "B2", "B3", "G", "P1", "P2"];

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ps-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function formatIstDateTimeClient(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function BookingWizard({
  location,
  services,
  schedules,
  initialServiceSlugOrId,
  initialDateOptions,
}: BookingWizardProps) {
  const defaultOpenDate = useMemo(() => {
    const openDay = initialDateOptions.find((opt) =>
      schedules.some((s) => s.dayOfWeek === opt.dayOfWeek && s.isOpen)
    );
    return openDay?.dateStr ?? initialDateOptions[0]?.dateStr ?? "";
  }, [initialDateOptions, schedules]);

  const initialServiceId = useMemo(() => {
    const query = initialServiceSlugOrId?.trim().toLowerCase();
    if (query) {
      const matched = services.find(
        (s) => s.slug.toLowerCase() === query || s.id.toLowerCase() === query
      );
      if (matched) return matched.id;
    }
    return services[0]?.id ?? "";
  }, [services, initialServiceSlugOrId]);

  const [step, setStep] = useState<number>(1);
  const [form, setForm] = useState<BookingFormData>({
    serviceId: initialServiceId,
    fullName: "",
    mobile: "",
    consent: false,
    vehicleRegistration: "",
    vehicleType: "HATCHBACK",
    vehicleMake: "",
    vehicleModel: "",
    vehicleColour: "",
    floor: "B1",
    bayNumber: "",
    landmark: "",
    dateStr: defaultOpenDate,
    slotStartIso: "",
    slotLabel: "",
  });

  const [stepError, setStepError] = useState<string | null>(null);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState<boolean>(false);
  const [loadedSlotsKey, setLoadedSlotsKey] = useState<string | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [isDayClosed, setIsDayClosed] = useState<boolean>(false);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [autoAdvanceNotice, setAutoAdvanceNotice] = useState<string | null>(
    null
  );
  const [slotFetchTrigger, setSlotFetchTrigger] = useState<number>(0);

  const hasAutoAdvancedDate = useRef<boolean>(false);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey()
  );
  const [confirmation, setConfirmation] =
    useState<BookingConfirmationData | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const selectedService = useMemo(
    () => services.find((s) => s.id === form.serviceId) ?? null,
    [services, form.serviceId]
  );

  const currentSlotsKey =
    step === 6 && form.serviceId && form.dateStr
      ? `${location.id}:${form.serviceId}:${form.dateStr}:${slotFetchTrigger}`
      : null;
  const isFetchingSlots =
    slotsLoading ||
    (currentSlotsKey !== null && loadedSlotsKey !== currentSlotsKey);

  useEffect(() => {
    if (step !== 6 || !form.serviceId || !form.dateStr) {
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    const activeServiceId = form.serviceId;
    const activeDateStr = form.dateStr;
    const fetchKey = `${location.id}:${activeServiceId}:${activeDateStr}:${slotFetchTrigger}`;

    (async () => {
      // Defer state updates past the synchronous effect body to satisfy react-hooks/set-state-in-effect
      await Promise.resolve();
      if (cancelled) return;

      setSlotsLoading(true);
      setSlotsError(null);
      setIsDayClosed(false);
      setClosedReason(null);

      try {
        const params = new URLSearchParams({
          locationSlug: location.slug,
          serviceId: activeServiceId,
          date: activeDateStr,
        });
        const response = await fetch(`/api/availability?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json();

        if (cancelled || controller.signal.aborted) return;

        if (!response.ok) {
          setSlots([]);
          setSlotsError(
            payload?.error?.message ?? "Unable to load available slots."
          );
          return;
        }

        const data = payload.data;
        const fetchedSlots: AvailabilitySlot[] = Array.isArray(data.slots)
          ? data.slots
          : [];
        const openSlotExists = fetchedSlots.some((s) => s.available);

        if (
          !hasAutoAdvancedDate.current &&
          activeDateStr === defaultOpenDate &&
          (!data.isOpen || !openSlotExists)
        ) {
          const nextOpen = initialDateOptions.find(
            (opt) =>
              opt.dateStr > activeDateStr &&
              schedules.some((s) => s.dayOfWeek === opt.dayOfWeek && s.isOpen)
          );
          hasAutoAdvancedDate.current = true;
          if (nextOpen) {
            setAutoAdvanceNotice(
              "No remaining open slots for the first day—showing the next open date."
            );
            setForm((prev) => ({
              ...prev,
              dateStr: nextOpen.dateStr,
              slotStartIso: "",
              slotLabel: "",
            }));
            return;
          }
        } else {
          hasAutoAdvancedDate.current = true;
        }

        setIsDayClosed(!data.isOpen);
        setClosedReason(data.reason ?? null);
        setSlots(fetchedSlots);
      } catch (err) {
        if (
          cancelled ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setSlots([]);
        setSlotsError("Network error while checking slot availability.");
      } finally {
        if (!cancelled) {
          setLoadedSlotsKey(fetchKey);
          setSlotsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    step,
    form.serviceId,
    form.dateStr,
    location.id,
    location.slug,
    defaultOpenDate,
    initialDateOptions,
    schedules,
    slotFetchTrigger,
  ]);

  function updateField<K extends keyof BookingFormData>(
    key: K,
    value: BookingFormData[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setStepError(null);
  }

  function validateStep(targetStep: number): string | null {
    switch (targetStep) {
      case 1:
        if (!form.serviceId) return "Please select a wash package to continue.";
        return null;
      case 2: {
        if (form.fullName.trim().length < 2) {
          return "Please enter your full name.";
        }
        const digits = form.mobile.replace(/\D/g, "");
        if (digits.length < 10 || digits.length > 15) {
          return "Please enter a valid 10-digit mobile number.";
        }
        if (!form.consent) {
          return "Please accept the consent checkbox to receive booking updates.";
        }
        return null;
      }
      case 3: {
        const reg = form.vehicleRegistration.trim().replace(/\s+/g, "");
        if (reg.length < 4) {
          return "Please enter a valid vehicle registration number (e.g. KA01AB1234).";
        }
        return null;
      }
      case 4:
        if (!form.floor.trim()) {
          return "Please enter or select your parking floor.";
        }
        if (!form.bayNumber.trim()) {
          return "Please enter your parking bay number.";
        }
        return null;
      case 5:
        if (!form.serviceId) return "Please confirm a service package.";
        return null;
      case 6:
        if (!form.dateStr) return "Please select a date.";
        if (!form.slotStartIso) return "Please select an available time slot.";
        return null;
      default:
        return null;
    }
  }

  function handleNext() {
    const error = validateStep(step);
    if (error) {
      setStepError(error);
      return;
    }
    setStepError(null);
    setStep((prev) => Math.min(7, prev + 1));
  }

  function handleBack() {
    setStepError(null);
    setSubmitError(null);
    setStep((prev) => Math.max(1, prev - 1));
  }

  function handleSelectCompletedStep(targetStep: number) {
    if (step >= 8 || targetStep >= step || targetStep < 1) return;
    setStepError(null);
    setSubmitError(null);
    setStep(targetStep);
  }

  async function handleSubmitBooking() {
    setSubmitError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          mobile: form.mobile.trim(),
          consent: form.consent,
          vehicleRegistration: form.vehicleRegistration.trim().toUpperCase(),
          vehicleType: form.vehicleType,
          vehicleMake: form.vehicleMake.trim() || null,
          vehicleModel: form.vehicleModel.trim() || null,
          vehicleColour: form.vehicleColour.trim() || null,
          floor: form.floor.trim().toUpperCase(),
          bayNumber: form.bayNumber.trim().toUpperCase(),
          landmark: form.landmark.trim() || null,
          serviceId: form.serviceId,
          locationSlug: location.slug,
          slotStartIso: form.slotStartIso,
          idempotencyKey,
        }),
      });

      const payload = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          setSubmitError(
            payload?.error?.message ??
              "That slot was just booked. Please pick another time slot."
          );
          setIdempotencyKey(generateIdempotencyKey());
          return;
        }
        setSubmitError(
          payload?.error?.message ?? "Unable to confirm booking. Please try again."
        );
        return;
      }

      setConfirmation(payload.data as BookingConfirmationData);
      setStep(8);
    } catch {
      setSubmitError("Network error while confirming booking. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const trackingPath = confirmation
    ? `/booking/${confirmation.bookingCode}${
        confirmation.accessToken
          ? `?token=${encodeURIComponent(confirmation.accessToken)}`
          : ""
      }`
    : "";

  async function handleCopyTrackingLink() {
    if (!trackingPath || typeof window === "undefined") return;
    const fullUrl = `${window.location.origin}${trackingPath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const formattedBayPreview = `${form.floor.trim().toUpperCase() || "FLOOR"} / ${
    form.bayNumber.trim().toUpperCase() || "BAY"
  }`;

  return (
    <div className="space-y-5">
      <StepIndicator
        currentStep={step}
        onSelectStep={handleSelectCompletedStep}
      />

      {/* Main Step Card */}
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-7">
        {/* STEP 1: PACKAGES */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                Choose Your Wash Package
              </h2>
              <p className="mt-1 text-sm text-muted">
                All services are performed at your parking bay in{" "}
                <span className="font-semibold text-foreground">
                  {location.name}
                </span>
                .
              </p>
            </div>

            <div className="space-y-3">
              {services.map((service) => {
                const isSelected = form.serviceId === service.id;
                return (
                  <button
                    key={service.id}
                    type="button"
                    onClick={() => {
                      updateField("serviceId", service.id);
                      updateField("slotStartIso", "");
                      updateField("slotLabel", "");
                    }}
                    className={`w-full rounded-xl border p-4 text-left transition-all duration-150 active:scale-[0.995] ${
                      isSelected
                        ? "border-brand bg-brand-soft/45 ring-2 ring-brand/20 shadow-xs"
                        : "border-border bg-surface hover:border-border-strong"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-foreground">
                            {service.name}
                          </span>
                          {service.isRecurringPlan && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
                              <Repeat className="h-3 w-3" aria-hidden="true" />
                              {service.washesPerMonth ?? 4} Washes / Month
                            </span>
                          )}
                        </div>
                        {service.description && (
                          <p className="text-xs leading-relaxed text-muted sm:text-sm">
                            {service.description}
                          </p>
                        )}
                        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-light tabular-nums">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {service.durationMinutes} mins
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-lg font-extrabold text-brand tabular-nums">
                          {formatInrClient(service.pricePaise)}
                        </p>
                        {isSelected && (
                          <span className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Selected
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 2: CUSTOMER */}
        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                Your Contact Details
              </h2>
              <p className="mt-1 text-sm text-muted">
                We&apos;ll send your booking code and live photo link here.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="fullName"
                  className="block text-sm font-semibold text-foreground"
                >
                  Full Name <span className="text-danger">*</span>
                </label>
                <div className="relative mt-1.5">
                  <User
                    className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-light"
                    aria-hidden="true"
                  />
                  <input
                    id="fullName"
                    type="text"
                    autoComplete="name"
                    placeholder="e.g. Aarav Sharma"
                    value={form.fullName}
                    onChange={(e) => updateField("fullName", e.target.value)}
                    className="w-full rounded-xl border border-border bg-surface py-3 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="mobile"
                  className="block text-sm font-semibold text-foreground"
                >
                  Mobile Number <span className="text-danger">*</span>
                </label>
                <div className="mt-1.5 flex rounded-xl border border-border bg-surface focus-within:border-brand">
                  <span className="flex items-center border-r border-border bg-surface-muted px-3.5 font-mono text-sm font-semibold text-muted rounded-l-xl tabular-nums">
                    +91
                  </span>
                  <input
                    id="mobile"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="9876543210"
                    value={form.mobile}
                    onChange={(e) =>
                      updateField(
                        "mobile",
                        normalizeIndianMobileInput(e.target.value)
                      )
                    }
                    className="w-full rounded-r-xl bg-transparent px-3.5 py-3 font-mono text-sm text-foreground placeholder:text-muted-light focus:outline-none tabular-nums"
                  />
                </div>
                <p className="mt-1 text-xs text-muted-light">
                  Enter your 10-digit mobile number (any pasted +91 or leading 0
                  is trimmed automatically).
                </p>
              </div>

              <label
                htmlFor="consentCheckbox"
                className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 cursor-pointer transition-colors hover:border-border-strong"
              >
                <input
                  id="consentCheckbox"
                  type="checkbox"
                  checked={form.consent}
                  onChange={(e) => updateField("consent", e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border-strong text-brand focus:ring-brand"
                />
                <span className="text-xs leading-relaxed text-muted">
                  I consent to ParkShine contacting me via WhatsApp/SMS with
                  booking confirmations, wash progress updates, and verified
                  before/after photos.
                </span>
              </label>
            </div>
          </div>
        )}

        {/* STEP 3: VEHICLE */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                Vehicle Details
              </h2>
              <p className="mt-1 text-sm text-muted">
                Helps our specialist locate and verify your car in the bay.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="vehicleRegistration"
                  className="block text-sm font-semibold text-foreground"
                >
                  Registration Number <span className="text-danger">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Car
                    className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-light"
                    aria-hidden="true"
                  />
                  <input
                    id="vehicleRegistration"
                    type="text"
                    placeholder="KA01AB1234"
                    value={form.vehicleRegistration}
                    onChange={(e) =>
                      updateField(
                        "vehicleRegistration",
                        e.target.value.toUpperCase()
                      )
                    }
                    className="w-full rounded-xl border border-border bg-surface py-3 pl-10 pr-4 font-mono text-sm uppercase tracking-wider text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <p className="block text-sm font-semibold text-foreground">
                  Vehicle Class
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {VEHICLE_TYPES.map((vt) => (
                    <button
                      key={vt.value}
                      type="button"
                      onClick={() => updateField("vehicleType", vt.value)}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all duration-150 active:scale-[0.985] ${
                        form.vehicleType === vt.value
                          ? "border-brand bg-brand-soft text-brand ring-1 ring-brand/20"
                          : "border-border bg-surface text-muted hover:border-border-strong"
                      }`}
                    >
                      {vt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="vehicleMake"
                    className="block text-xs font-semibold text-muted"
                  >
                    Make (Optional)
                  </label>
                  <input
                    id="vehicleMake"
                    type="text"
                    placeholder="e.g. Hyundai"
                    value={form.vehicleMake}
                    onChange={(e) => updateField("vehicleMake", e.target.value)}
                    className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vehicleModel"
                    className="block text-xs font-semibold text-muted"
                  >
                    Model (Optional)
                  </label>
                  <input
                    id="vehicleModel"
                    type="text"
                    placeholder="e.g. Creta"
                    value={form.vehicleModel}
                    onChange={(e) =>
                      updateField("vehicleModel", e.target.value)
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vehicleColour"
                    className="block text-xs font-semibold text-muted"
                  >
                    Colour (Optional)
                  </label>
                  <input
                    id="vehicleColour"
                    type="text"
                    placeholder="e.g. White"
                    value={form.vehicleColour}
                    onChange={(e) =>
                      updateField("vehicleColour", e.target.value)
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: PARKING */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                  Parking Bay Location
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Tell us where your car is parked at{" "}
                  <span className="font-semibold text-foreground">
                    {location.name}
                  </span>
                  .
                </p>
              </div>

              {/* Live Bay-Tag Preview */}
              <div className="rounded-xl border border-brand/25 bg-brand-soft/60 px-3.5 py-2 text-right">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-brand">
                  Bay Tag Preview
                </p>
                <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-bold text-foreground">
                  <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  {formattedBayPreview}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="floor"
                  className="block text-sm font-semibold text-foreground"
                >
                  Parking Floor / Level <span className="text-danger">*</span>
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {COMMON_FLOORS.map((fl) => (
                    <button
                      key={fl}
                      type="button"
                      onClick={() => updateField("floor", fl)}
                      className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-all duration-150 active:scale-[0.985] ${
                        form.floor.toUpperCase() === fl
                          ? "border-brand bg-brand text-brand-foreground shadow-xs"
                          : "border-border bg-surface text-muted hover:border-border-strong"
                      }`}
                    >
                      {fl}
                    </button>
                  ))}
                </div>
                <input
                  id="floor"
                  type="text"
                  placeholder="Or type floor (e.g. B1, Ground)"
                  value={form.floor}
                  onChange={(e) => updateField("floor", e.target.value)}
                  className="mt-2.5 w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bayNumber"
                  className="block text-sm font-semibold text-foreground"
                >
                  Bay / Pillar Number <span className="text-danger">*</span>
                </label>
                <input
                  id="bayNumber"
                  type="text"
                  placeholder="e.g. A-14 or P12"
                  value={form.bayNumber}
                  onChange={(e) =>
                    updateField("bayNumber", e.target.value.toUpperCase())
                  }
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface px-3.5 py-3 font-mono text-sm uppercase text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="landmark"
                  className="block text-sm font-semibold text-foreground"
                >
                  Nearby Landmark (Optional)
                </label>
                <input
                  id="landmark"
                  type="text"
                  placeholder="e.g. Near Lift Lobby 2, opposite EV charger"
                  value={form.landmark}
                  onChange={(e) => updateField("landmark", e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: SERVICE CONFIRMATION */}
        {step === 5 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                Confirm Service Details
              </h2>
              <p className="mt-1 text-sm text-muted">
                Verify your selected package before picking a time slot.
              </p>
            </div>

            {selectedService && (
              <div className="rounded-xl border border-brand/30 bg-brand-soft/40 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-bold text-foreground">
                      {selectedService.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted tabular-nums">
                      Estimated duration: {selectedService.durationMinutes} mins
                    </p>
                  </div>
                  <p className="text-xl font-extrabold text-brand tabular-nums">
                    {formatInrClient(selectedService.pricePaise)}
                  </p>
                </div>

                {selectedService.description && (
                  <p className="text-sm text-muted">
                    {selectedService.description}
                  </p>
                )}

                {selectedService.isRecurringPlan && (
                  <div className="rounded-lg border border-accent/25 bg-accent-soft/50 p-3 text-xs text-foreground">
                    <span className="font-bold text-accent">
                      Monthly Plan Included:
                    </span>{" "}
                    Booking today automatically schedules{" "}
                    <span className="tabular-nums font-semibold">
                      {selectedService.washesPerMonth ?? 4}
                    </span>{" "}
                    weekly washes at this same weekday &amp; time slot.
                  </div>
                )}
              </div>
            )}

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-light">
                Want to switch package?
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {services.map((svc) => (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => {
                      updateField("serviceId", svc.id);
                      updateField("slotStartIso", "");
                      updateField("slotLabel", "");
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.985] tabular-nums ${
                      svc.id === form.serviceId
                        ? "border-brand bg-brand text-brand-foreground"
                        : "border-border bg-surface text-muted hover:border-border-strong"
                    }`}
                  >
                    {svc.name} ({formatInrClient(svc.pricePaise)})
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: DATE & SLOT */}
        {step === 6 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                Pick Date &amp; Time Slot
              </h2>
              <p className="mt-1 text-sm text-muted">
                All slots are shown in India Standard Time (IST).
              </p>
            </div>

            {autoAdvanceNotice && (
              <div className="flex items-start gap-2 rounded-xl border border-brand/25 bg-brand-soft/60 px-3.5 py-2.5 text-xs font-medium text-brand">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{autoAdvanceNotice}</span>
              </div>
            )}

            {/* Date selector */}
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-light">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Select Date
              </p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {initialDateOptions.map((opt) => {
                  const isSelected = form.dateStr === opt.dateStr;
                  const schedule = schedules.find(
                    (s) => s.dayOfWeek === opt.dayOfWeek
                  );
                  const closed = !schedule || !schedule.isOpen;

                  return (
                    <button
                      key={opt.dateStr}
                      type="button"
                      onClick={() => {
                        hasAutoAdvancedDate.current = true;
                        setAutoAdvanceNotice(null);
                        updateField("dateStr", opt.dateStr);
                        updateField("slotStartIso", "");
                        updateField("slotLabel", "");
                      }}
                      className={`flex min-w-[82px] shrink-0 flex-col items-center rounded-xl border px-3 py-2.5 text-center transition-all duration-150 active:scale-[0.985] ${
                        isSelected
                          ? "border-brand bg-brand text-brand-foreground shadow-xs"
                          : closed
                            ? "border-border bg-surface-muted text-muted-light"
                            : "border-border bg-surface text-foreground hover:border-border-strong"
                      }`}
                    >
                      <span className="text-[11px] font-semibold uppercase">
                        {opt.dayLabel}
                      </span>
                      <span className="mt-0.5 text-sm font-bold tabular-nums">
                        {opt.label}
                      </span>
                      {closed && (
                        <span className="mt-0.5 text-[10px] font-medium">
                          Closed
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Slots */}
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-light">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Available Slots
              </p>

              {isFetchingSlots ? (
                <div
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
                  aria-busy="true"
                  aria-label="Checking live bay availability"
                >
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-border bg-background px-3 py-3 space-y-2"
                    >
                      <div className="h-4 w-20 animate-pulse rounded bg-surface-muted" />
                      <div className="h-3 w-16 animate-pulse rounded bg-surface-muted" />
                    </div>
                  ))}
                </div>
              ) : slotsError ? (
                <div className="flex flex-col gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger sm:flex-row sm:items-center sm:justify-between">
                  <span>{slotsError}</span>
                  <button
                    type="button"
                    onClick={() => setSlotFetchTrigger((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 self-start rounded-lg border border-danger/30 bg-surface px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft/50 sm:self-auto"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry
                  </button>
                </div>
              ) : isDayClosed ? (
                <div className="rounded-xl border border-border bg-surface-muted p-4 text-sm text-muted">
                  {closedReason ??
                    "Location is closed on this date. Please choose another day."}
                </div>
              ) : slots.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface-muted p-4 text-sm text-muted">
                  No slots configured for this date.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {slots.map((slot) => {
                    const isSelected = form.slotStartIso === slot.scheduledStart;
                    return (
                      <button
                        key={slot.scheduledStart}
                        type="button"
                        disabled={!slot.available}
                        onClick={() => {
                          updateField("slotStartIso", slot.scheduledStart);
                          updateField("slotLabel", slot.label);
                        }}
                        className={`rounded-xl border px-3 py-3 text-left transition-all duration-150 ${
                          !slot.available
                            ? "cursor-not-allowed border-border bg-surface-muted text-muted-light opacity-65"
                            : isSelected
                              ? "border-brand bg-brand-soft ring-2 ring-brand/25 text-brand active:scale-[0.985]"
                              : "border-border bg-surface text-foreground hover:border-brand/50 active:scale-[0.985]"
                        }`}
                      >
                        <p className="font-mono text-sm font-bold tabular-nums">
                          {slot.label}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-muted tabular-nums">
                          {slot.available
                            ? `${slot.remainingCapacity} bay${
                                slot.remainingCapacity === 1 ? "" : "s"
                              } left`
                            : "Unavailable"}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 7: SUMMARY */}
        {step === 7 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                  Review &amp; Confirm Booking
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Pay only after your wash is completed via UPI or Cash.
                </p>
              </div>
              {selectedService && (
                <span className="rounded-lg bg-brand-soft px-3 py-1 font-mono text-sm font-extrabold text-brand tabular-nums">
                  {formatInrClient(selectedService.pricePaise)}
                </span>
              )}
            </div>

            <div className="divide-y divide-border rounded-xl border border-border bg-background text-sm">
              <div className="flex items-start justify-between gap-3 p-3.5">
                <span className="text-muted">Location</span>
                <span className="text-right font-semibold text-foreground">
                  {location.name}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 p-3.5">
                <span className="text-muted">Package</span>
                <span className="text-right font-semibold text-foreground tabular-nums">
                  {selectedService?.name} (
                  {selectedService
                    ? formatInrClient(selectedService.pricePaise)
                    : ""}
                  )
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 p-3.5">
                <span className="text-muted">Date &amp; Time (IST)</span>
                <span className="text-right font-semibold text-foreground tabular-nums">
                  {form.slotStartIso
                    ? formatIstDateTimeClient(form.slotStartIso)
                    : `${form.dateStr} ${form.slotLabel}`}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 p-3.5">
                <span className="text-muted">Customer</span>
                <span className="text-right font-semibold text-foreground tabular-nums">
                  {form.fullName} · +91 {form.mobile}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 p-3.5">
                <span className="text-muted">Vehicle</span>
                <span className="text-right font-semibold text-foreground">
                  <span className="font-mono">{form.vehicleRegistration}</span>
                  {form.vehicleMake || form.vehicleModel || form.vehicleColour
                    ? ` (${[form.vehicleMake, form.vehicleModel, form.vehicleColour].filter(Boolean).join(" ")})`
                    : ""}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 p-3.5">
                <span className="text-muted">Parking Bay</span>
                <span className="text-right font-semibold text-foreground">
                  <span className="font-mono">
                    {form.floor.toUpperCase()} / {form.bayNumber.toUpperCase()}
                  </span>
                  {form.landmark ? ` · ${form.landmark}` : ""}
                </span>
              </div>
            </div>

            {submitError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft p-3.5 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{submitError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitError(null);
                      setStep(6);
                    }}
                    className="mt-1 text-xs font-bold underline"
                  >
                    Change Date / Slot
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 8: CONFIRMATION */}
        {step === 8 && confirmation && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-success/25 bg-background p-5 text-center shadow-card">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success-soft text-success">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>

              <p className="mt-3 text-xs font-bold uppercase tracking-wider text-success">
                Bay Pass Confirmed
              </p>
              <h2 className="mt-1 font-mono text-2xl font-extrabold tracking-tight text-foreground tabular-nums sm:text-3xl">
                {confirmation.bookingCode}
              </h2>
              <p className="mt-1.5 text-sm text-muted tabular-nums">
                Scheduled for{" "}
                <span className="font-semibold text-foreground">
                  {formatIstDateTimeClient(confirmation.booking.scheduledStart)}
                </span>
              </p>

              <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2">
                {confirmation.booking.bayLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 font-mono text-xs font-semibold text-foreground">
                    <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    {location.name} · Bay {confirmation.booking.bayLabel}
                  </span>
                )}
                <span className="inline-flex items-center rounded-full bg-brand-soft px-3 py-1 font-mono text-xs font-bold text-brand tabular-nums">
                  {formatInrClient(confirmation.booking.pricePaise)} · Pay post-wash
                </span>
              </div>
            </div>

            {confirmation.childBookings.length > 0 && (
              <div className="rounded-xl border border-border bg-background p-4 text-left">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-light">
                  Monthly Plan Upcoming Washes
                </p>
                <ul className="mt-2.5 space-y-2 text-xs text-foreground">
                  {confirmation.childBookings.map((child, idx) => (
                    <li
                      key={child.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                    >
                      <span className="font-mono font-semibold tabular-nums">
                        Wash #{idx + 2} · {child.bookingCode}
                      </span>
                      <span className="text-muted tabular-nums">
                        {formatIstDateTimeClient(child.scheduledStart)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Link
                href={trackingPath}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3.5 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Track Live Status &amp; Photos
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={handleCopyTrackingLink}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3.5 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-4 w-4 text-success" aria-hidden="true" />
                    Link Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy Pass Link
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Inline Validation Error */}
        {stepError && step < 8 && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-semibold text-danger"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {stepError}
          </div>
        )}

        {/* Navigation Buttons */}
        {step < 8 && (
          <div className="mt-6 flex items-center justify-between gap-3 border-t border-border pt-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
            ) : (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-muted transition-all duration-150 hover:text-foreground active:scale-[0.985]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Home
              </Link>
            )}

            {step < 7 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground shadow-xs transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Continue
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitBooking}
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-3 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Confirming...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Confirm &amp; Book Wash
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Trust Footer */}
      <div className="flex items-center justify-center gap-2 text-xs text-muted">
        <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
        <span>Zero water wastage · Trained ParkShine specialists</span>
      </div>
    </div>
  );
}
