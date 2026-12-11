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
  History,
  KeyRound,
  Loader2,
  MapPin,
  Phone,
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
  type SavedVehicleOption,
  type VerifiedCustomerProfile,
  type WashHistoryItem,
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
  serverNowIso?: string;
}

const IST_OFFSET_MS = 330 * 60_000;

function parseMinutesSinceMidnight(timeHHmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(timeHHmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function getIstClockInfo(isoString: string): {
  dateStr: string;
  minutesSinceMidnight: number;
} | null {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return null;
  const istShifted = new Date(parsed.getTime() + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = String(istShifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(istShifted.getUTCDate()).padStart(2, "0");
  const minutesSinceMidnight =
    istShifted.getUTCHours() * 60 + istShifted.getUTCMinutes();
  return {
    dateStr: `${year}-${month}-${day}`,
    minutesSinceMidnight,
  };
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
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

const HISTORY_STATUS_STYLES: Record<string, string> = {
  COMPLETED: "bg-success-soft text-success border-success/25",
  CONFIRMED: "bg-brand-soft text-brand border-brand/25",
  ASSIGNED: "bg-brand-soft text-brand border-brand/25",
  IN_PROGRESS: "bg-accent-soft text-accent border-accent/25",
  AWAITING_PAYMENT: "bg-warning-soft text-warning border-warning/25",
  CANCELLED: "bg-danger-soft text-danger border-danger/25",
  REJECTED: "bg-danger-soft text-danger border-danger/25",
};

export function BookingWizard({
  location,
  services,
  schedules,
  initialServiceSlugOrId,
  initialDateOptions,
  serverNowIso,
}: BookingWizardProps) {
  const initialServiceId = useMemo(() => {
    if (initialServiceSlugOrId) {
      const normalized = initialServiceSlugOrId.trim().toLowerCase();
      const matched = services.find(
        (s) =>
          s.id === initialServiceSlugOrId ||
          s.slug.toLowerCase() === normalized
      );
      if (matched) return matched.id;
    }
    return services[0]?.id ?? "";
  }, [initialServiceSlugOrId, services]);

  const defaultOpenDate = useMemo(() => {
    const openDates = initialDateOptions.filter((d) => {
      const sched = schedules.find((s) => s.dayOfWeek === d.dayOfWeek);
      return sched?.isOpen;
    });
    if (openDates.length === 0) {
      return initialDateOptions[0]?.dateStr ?? "";
    }

    const istClock = serverNowIso ? getIstClockInfo(serverNowIso) : null;
    if (istClock && openDates[0]?.dateStr === istClock.dateStr) {
      const todaySchedule = schedules.find(
        (s) => s.dayOfWeek === openDates[0].dayOfWeek
      );
      const closeMins = todaySchedule
        ? parseMinutesSinceMidnight(todaySchedule.closeTime)
        : null;
      const intervalMins = todaySchedule?.slotIntervalMinutes ?? 30;
      const selectedDuration =
        services.find((s) => s.id === initialServiceId)?.durationMinutes ?? 25;
      const lastPossibleSlotStart =
        closeMins !== null ? closeMins - Math.max(selectedDuration, intervalMins) : null;

      if (
        lastPossibleSlotStart !== null &&
        istClock.minutesSinceMidnight >= lastPossibleSlotStart - 15 &&
        openDates.length > 1
      ) {
        return openDates[1].dateStr;
      }
    }

    return openDates[0].dateStr;
  }, [initialDateOptions, schedules, serverNowIso, services, initialServiceId]);

  const [step, setStep] = useState<number>(1);
  const [form, setForm] = useState<BookingFormData>({
    serviceId: initialServiceId,
    fullName: "",
    mobile: "",
    consent: true,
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

  // OTP & Customer Profile State
  const [checkingSession, setCheckingSession] = useState(true);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [customerProfile, setCustomerProfile] =
    useState<VerifiedCustomerProfile | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>("new");
  const [showAllHistory, setShowAllHistory] = useState(false);

  // Availability & Submission State
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotRefreshTick, setSlotRefreshTick] = useState(0);

  const [stepError, setStepError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<BookingConfirmationData | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const wizardTopRef = useRef<HTMLDivElement | null>(null);

  const selectedService = useMemo(
    () => services.find((s) => s.id === form.serviceId) ?? services[0],
    [services, form.serviceId]
  );

  function applyVerifiedProfile(profile: VerifiedCustomerProfile) {
    setCustomerProfile(profile);
    setPhoneVerified(true);
    setOtpSent(false);
    setOtpInput("");
    setDevOtpHint(null);

    const firstVehicle = profile.vehicles[0];
    if (firstVehicle) {
      setSelectedVehicleId(firstVehicle.id);
    }

    setForm((prev) => ({
      ...prev,
      mobile: profile.mobile,
      fullName: prev.fullName.trim() || profile.customer?.fullName || "",
      ...(firstVehicle && !prev.vehicleRegistration
        ? {
            vehicleRegistration: firstVehicle.registrationNumber,
            vehicleType: (VEHICLE_TYPES.some(
              (t) => t.value === firstVehicle.vehicleType
            )
              ? firstVehicle.vehicleType
              : "HATCHBACK") as BookingFormData["vehicleType"],
            vehicleMake: firstVehicle.make,
            vehicleModel: firstVehicle.model,
            vehicleColour: firstVehicle.colour,
          }
        : {}),
      ...(profile.lastParkingBay && !prev.bayNumber
        ? {
            floor: profile.lastParkingBay.floor || prev.floor,
            bayNumber: profile.lastParkingBay.bayNumber || prev.bayNumber,
            landmark: profile.lastParkingBay.landmark ?? prev.landmark,
          }
        : {}),
    }));
  }

  // Auto-load verified customer session if cookie exists
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/customer/me", {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!controller.signal.aborted && json?.data?.verified) {
          applyVerifiedProfile(json.data as VerifiedCustomerProfile);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
      } finally {
        if (!controller.signal.aborted) {
          setCheckingSession(false);
        }
      }
    })();

    return () => controller.abort();
  }, []);

  // Fetch available slots when on Step 3
  useEffect(() => {
    if (step !== 3 || !form.serviceId || !form.dateStr) return;

    const controller = new AbortController();

    (async () => {
      setLoadingSlots(true);
      setSlotsError(null);
      try {
        const params = new URLSearchParams({
          locationSlug: location.slug,
          serviceId: form.serviceId,
          date: form.dateStr,
        });
        const res = await fetch(`/api/availability?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(
            json?.error?.message ?? "Failed to load available slots."
          );
        }
        const fetchedSlots: AvailabilitySlot[] = json.data?.slots ?? [];
        setSlots(fetchedSlots);
        setForm((prev) => {
          const stillValid = fetchedSlots.find(
            (s) => s.scheduledStart === prev.slotStartIso && s.available
          );
          if (stillValid) return prev;
          return { ...prev, slotStartIso: "", slotLabel: "" };
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setSlotsError(
          err instanceof Error
            ? err.message
            : "Unable to load slots. Please try again."
        );
        setSlots([]);
      } finally {
        if (!controller.signal.aborted) {
          setLoadingSlots(false);
        }
      }
    })();

    return () => controller.abort();
  }, [step, form.serviceId, form.dateStr, location.slug, slotRefreshTick]);

  function scrollToTop() {
    wizardTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function updateField<K extends keyof BookingFormData>(
    key: K,
    value: BookingFormData[K]
  ) {
    setStepError(null);
    setSubmitError(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleSelectSavedVehicle(v: SavedVehicleOption) {
    setSelectedVehicleId(v.id);
    setStepError(null);
    setForm((prev) => ({
      ...prev,
      vehicleRegistration: v.registrationNumber,
      vehicleType: (VEHICLE_TYPES.some((t) => t.value === v.vehicleType)
        ? v.vehicleType
        : "HATCHBACK") as BookingFormData["vehicleType"],
      vehicleMake: v.make,
      vehicleModel: v.model,
      vehicleColour: v.colour,
    }));
  }

  function handleUseNewVehicle() {
    setSelectedVehicleId("new");
    setStepError(null);
    setForm((prev) => ({
      ...prev,
      vehicleRegistration: "",
      vehicleMake: "",
      vehicleModel: "",
      vehicleColour: "",
    }));
  }

  async function handleSendOtp() {
    setStepError(null);
    const mobile10 = normalizeIndianMobileInput(form.mobile);
    if (!/^[6-9]\d{9}$/.test(mobile10)) {
      setStepError("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    setSendingOtp(true);
    try {
      const res = await fetch("/api/customer/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile: mobile10 }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Could not send OTP.");
      }
      setChallengeToken(json.data.challengeToken);
      setDevOtpHint(json.data.devOtp ?? null);
      setOtpSent(true);
      setOtpInput("");
    } catch (err) {
      setStepError(err instanceof Error ? err.message : "Failed to send OTP.");
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleVerifyOtp() {
    setStepError(null);
    if (!/^\d{6}$/.test(otpInput.trim())) {
      setStepError("Enter the 6-digit OTP.");
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await fetch("/api/customer/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: form.mobile,
          otp: otpInput.trim(),
          challengeToken,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "OTP verification failed.");
      }
      applyVerifiedProfile(json.data as VerifiedCustomerProfile);
    } catch (err) {
      setStepError(
        err instanceof Error ? err.message : "Could not verify OTP."
      );
    } finally {
      setVerifyingOtp(false);
    }
  }

  async function handleSwitchPhone() {
    await fetch("/api/customer/logout", { method: "POST" }).catch(() => null);
    setPhoneVerified(false);
    setCustomerProfile(null);
    setOtpSent(false);
    setOtpInput("");
    setChallengeToken("");
    setDevOtpHint(null);
    setSelectedVehicleId("new");
    setForm((prev) => ({
      ...prev,
      mobile: "",
      fullName: "",
      vehicleRegistration: "",
      vehicleMake: "",
      vehicleModel: "",
      vehicleColour: "",
      bayNumber: "",
      landmark: "",
    }));
  }

  function goToStep(target: number) {
    setStepError(null);
    setSubmitError(null);
    setStep(target);
    scrollToTop();
  }

  function validateStep1AndProceed() {
    if (!phoneVerified) {
      setStepError("Please verify your mobile number with OTP first.");
      return;
    }
    if (form.fullName.trim().length < 2) {
      setStepError("Please enter your full name (at least 2 characters).");
      return;
    }
    if (!form.consent) {
      setStepError("Please consent to receive booking & wash notifications.");
      return;
    }
    goToStep(2);
  }

  function validateStep2AndProceed() {
    if (form.vehicleRegistration.trim().length < 4) {
      setStepError(
        "Enter a valid vehicle registration number (e.g. KA01AB1234)."
      );
      return;
    }
    if (form.vehicleMake.trim().length < 2) {
      setStepError("Please enter your vehicle make (e.g. Hyundai, Tata).");
      return;
    }
    if (form.vehicleModel.trim().length < 1) {
      setStepError("Please enter your vehicle model (e.g. Creta, Nexon).");
      return;
    }
    if (form.vehicleColour.trim().length < 2) {
      setStepError("Please enter your vehicle colour (e.g. White, Silver).");
      return;
    }
    if (!form.floor.trim()) {
      setStepError("Please select or enter the parking floor.");
      return;
    }
    if (!form.bayNumber.trim()) {
      setStepError("Please enter the parking bay number (e.g. B2-14).");
      return;
    }
    if (!form.serviceId) {
      setStepError("Please select a wash package.");
      return;
    }
    goToStep(3);
  }

  async function handleConfirmBooking() {
    if (!form.slotStartIso) {
      setStepError("Please select an available time slot.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationSlug: location.slug,
          serviceId: form.serviceId,
          fullName: form.fullName.trim(),
          mobile: form.mobile.trim(),
          consent: form.consent,
          vehicleRegistration: form.vehicleRegistration.trim().toUpperCase(),
          vehicleType: form.vehicleType,
          vehicleMake: form.vehicleMake.trim(),
          vehicleModel: form.vehicleModel.trim(),
          vehicleColour: form.vehicleColour.trim(),
          floor: form.floor.trim(),
          bayNumber: form.bayNumber.trim(),
          landmark: form.landmark.trim() || undefined,
          slotStartIso: form.slotStartIso,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          idempotencyKeyRef.current = generateIdempotencyKey();
          setSlotRefreshTick((t) => t + 1);
        }
        throw new Error(
          json?.error?.message ?? "Unable to confirm booking. Please try again."
        );
      }

      setConfirmation(json.data as BookingConfirmationData);
      scrollToTop();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Booking failed. Please retry."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForNewBooking() {
    idempotencyKeyRef.current = generateIdempotencyKey();
    setConfirmation(null);
    setSubmitError(null);
    setStepError(null);
    setForm((prev) => ({
      ...prev,
      slotStartIso: "",
      slotLabel: "",
    }));
    setStep(2);
    scrollToTop();
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const inputBaseClass =
    "mt-1.5 h-11 w-full rounded-xl border border-border-strong/70 bg-surface px-3.5 text-sm font-medium text-foreground placeholder:text-muted-light/80 shadow-xs transition-all focus:border-brand focus:outline-none focus:ring-3 focus:ring-brand/15";

  // Confirmation View
  if (confirmation) {
    const trackerUrl = confirmation.accessToken
      ? `/booking/${confirmation.bookingCode}?token=${encodeURIComponent(
          confirmation.accessToken
        )}`
      : `/booking/${confirmation.bookingCode}`;

    return (
      <div ref={wizardTopRef} className="space-y-4">
        <div className="rounded-2xl border border-success/30 bg-surface p-5 shadow-card sm:p-7">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-success-soft text-success">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </div>
            <h2 className="mt-3 text-xl font-bold tracking-tight text-foreground">
              Booking Confirmed!
            </h2>
            <p className="mt-1 text-sm text-muted">
              Your wash at {location.name} is scheduled.
            </p>

            <div className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-surface-muted px-4 py-2.5">
              <span className="font-mono text-base font-bold tracking-wider text-foreground">
                {confirmation.bookingCode}
              </span>
              <button
                type="button"
                onClick={() => handleCopyCode(confirmation.bookingCode)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-surface-muted"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                {copiedCode ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <div className="mt-6 grid gap-3 rounded-xl border border-border bg-background p-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-muted">Service</p>
              <p className="font-semibold text-foreground">
                {selectedService?.name} ·{" "}
                {formatInrClient(confirmation.booking.pricePaise)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted">Scheduled Time</p>
              <p className="font-semibold text-foreground">
                {formatIstDateTimeClient(confirmation.booking.scheduledStart)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted">Vehicle</p>
              <p className="font-semibold text-foreground">
                {form.vehicleRegistration.toUpperCase()} · {form.vehicleMake}{" "}
                {form.vehicleModel}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted">Parking Bay</p>
              <p className="font-semibold text-foreground">
                {confirmation.booking.bayLabel ??
                  `${form.floor} · ${form.bayNumber}`}
              </p>
            </div>
          </div>

          {confirmation.childBookings.length > 0 && (
            <div className="mt-4 rounded-xl border border-brand/20 bg-brand-soft/40 p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold text-brand">
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                Monthly Plan Schedule ({confirmation.childBookings.length + 1}{" "}
                washes)
              </p>
              <ul className="mt-2 space-y-1 text-xs text-foreground">
                {confirmation.childBookings.map((cb) => (
                  <li key={cb.id} className="flex justify-between">
                    <span className="font-mono font-semibold">
                      {cb.bookingCode}
                    </span>
                    <span>{formatIstDateTimeClient(cb.scheduledStart)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link
              href={trackerUrl}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-brand-foreground transition-all hover:bg-brand-hover active:scale-[0.985]"
            >
              View Status &amp; Photos
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={handleResetForNewBooking}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground transition-all hover:bg-surface-muted active:scale-[0.985]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Book Another Wash
            </button>
          </div>
        </div>
      </div>
    );
  }

  const visibleHistory: WashHistoryItem[] = showAllHistory
    ? customerProfile?.washHistory ?? []
    : (customerProfile?.washHistory ?? []).slice(0, 3);

  return (
    <div ref={wizardTopRef} className="space-y-4">
      <StepIndicator
        currentStep={step}
        onSelectStep={(target) => {
          if (target < step) goToStep(target);
        }}
      />

      {stepError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{stepError}</span>
        </div>
      )}

      {/* STEP 1: Phone OTP + Wash History + Name */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground">
                  {phoneVerified
                    ? "Verified Mobile & Wash History"
                    : "Verify Your Mobile Number"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {phoneVerified
                    ? "Your saved vehicles and wash history are ready."
                    : "Enter your phone number for a quick OTP — no password needed."}
                </p>
              </div>
              {phoneVerified && (
                <button
                  type="button"
                  onClick={handleSwitchPhone}
                  className="shrink-0 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-muted hover:text-foreground"
                >
                  Switch
                </button>
              )}
            </div>

            {checkingSession ? (
              <div className="mt-5 flex items-center gap-2 text-sm text-muted">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Checking verified session...
              </div>
            ) : !phoneVerified ? (
              <div className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="booking-mobile"
                    className="block text-sm font-semibold text-foreground"
                  >
                    Mobile Number
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <div className="relative flex-1">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted">
                        +91
                      </span>
                      <input
                        id="booking-mobile"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        placeholder="9876543210"
                        value={form.mobile}
                        onChange={(e) =>
                          updateField(
                            "mobile",
                            normalizeIndianMobileInput(e.target.value)
                          )
                        }
                        className="w-full rounded-xl border border-border bg-background py-2.5 pl-12 pr-3.5 font-mono text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={sendingOtp}
                      onClick={handleSendOtp}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brand-foreground transition-all hover:bg-brand-hover disabled:opacity-60"
                    >
                      {sendingOtp ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Phone className="h-4 w-4" aria-hidden="true" />
                      )}
                      {otpSent ? "Resend" : "Send OTP"}
                    </button>
                  </div>
                </div>

                {otpSent && (
                  <div className="rounded-xl border border-brand/25 bg-brand-soft/40 p-4 space-y-3">
                    {devOtpHint && (
                      <div className="flex items-center justify-between rounded-lg border border-brand/25 bg-surface px-3 py-2 text-xs">
                        <span className="font-medium text-muted">
                          Dev/Demo OTP (WhatsApp fallback):
                        </span>
                        <button
                          type="button"
                          onClick={() => setOtpInput(devOtpHint)}
                          className="font-mono text-sm font-bold text-brand underline"
                        >
                          {devOtpHint} (Tap to fill)
                        </button>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="booking-otp"
                        className="block text-sm font-semibold text-foreground"
                      >
                        Enter 6-Digit OTP
                      </label>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          id="booking-otp"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="••••••"
                          value={otpInput}
                          onChange={(e) =>
                            setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                          }
                          className="flex-1 rounded-xl border border-border bg-surface px-3.5 py-2.5 font-mono text-base tracking-[0.35em] text-foreground focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                        />
                        <button
                          type="button"
                          disabled={verifyingOtp}
                          onClick={handleVerifyOtp}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-success px-4 py-2.5 text-sm font-semibold text-white transition-all hover:opacity-95 disabled:opacity-60"
                        >
                          {verifyingOtp ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <KeyRound className="h-4 w-4" aria-hidden="true" />
                          )}
                          Verify
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex items-center gap-2.5 rounded-xl border border-success/25 bg-success-soft px-3.5 py-2.5 text-sm text-success">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="font-semibold">
                    Verified +91 {form.mobile}
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="booking-fullname"
                    className="block text-sm font-semibold text-foreground"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <User
                      className="pointer-events-none absolute left-3.5 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-muted"
                      aria-hidden="true"
                    />
                    <input
                      id="booking-fullname"
                      type="text"
                      autoComplete="name"
                      placeholder="e.g. Rohan Sharma"
                      value={form.fullName}
                      onChange={(e) => updateField("fullName", e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-border bg-background py-2.5 pl-10 pr-3.5 text-sm text-foreground placeholder:text-muted-light focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background p-3 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={form.consent}
                    onChange={(e) => updateField("consent", e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-border text-brand focus:ring-brand"
                  />
                  <span>
                    Send me wash status updates &amp; before/after photo alerts for
                    my booking.
                  </span>
                </label>

                <button
                  type="button"
                  onClick={validateStep1AndProceed}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all hover:bg-brand-hover active:scale-[0.985]"
                >
                  Continue to Vehicle, Bay &amp; Wash
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {/* Customer Wash History Card (shown once verified) */}
          {phoneVerified && (
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-brand" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-foreground">
                    Your Wash History
                  </h3>
                </div>
                <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold text-muted tabular-nums">
                  {customerProfile?.washHistory.length ?? 0} total
                </span>
              </div>

              {!customerProfile?.washHistory.length ? (
                <p className="mt-3 text-xs text-muted">
                  No previous washes on this number yet. Your upcoming washes
                  and before/after photos will appear here!
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {visibleHistory.map((item) => {
                    const badgeClass =
                      HISTORY_STATUS_STYLES[item.status] ??
                      "bg-surface-muted text-foreground border-border";
                    return (
                      <Link
                        key={item.id}
                        href={`/booking/${item.bookingCode}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background p-3 transition-colors hover:border-brand/40"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {item.bookingCode}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}
                            >
                              {item.status.replaceAll("_", " ")}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-medium text-foreground">
                            {item.serviceName} · {item.vehicleRegistration}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            {formatIstDateTimeClient(item.scheduledStart)} ·{" "}
                            {item.bayLabel}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono text-xs font-bold text-foreground">
                            {formatInrClient(item.pricePaise)}
                          </p>
                          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-brand">
                            {item.photoCount > 0
                              ? `${item.photoCount} Photos`
                              : "Details"}
                            <ExternalLink className="h-3 w-3" />
                          </span>
                        </div>
                      </Link>
                    );
                  })}

                  {(customerProfile?.washHistory.length ?? 0) > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllHistory((v) => !v)}
                      className="w-full rounded-xl border border-border bg-surface-muted py-2 text-xs font-semibold text-foreground hover:bg-background"
                    >
                      {showAllHistory
                        ? "Show less"
                        : `View all ${customerProfile.washHistory.length} washes`}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 2: Vehicle + Parking + Service (All-in-One) */}
      {step === 2 && (
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-card sm:p-8 space-y-8">
          {/* Section A: Vehicle */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-soft text-brand">
                  <Car className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-bold tracking-tight text-foreground">
                    Vehicle Details
                  </h2>
                  <p className="text-xs text-muted">
                    Select a saved car or enter details once.
                  </p>
                </div>
              </div>
            </div>

            {customerProfile && customerProfile.vehicles.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {customerProfile.vehicles.map((v) => {
                  const active = selectedVehicleId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleSelectSavedVehicle(v)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                        active
                          ? "border-brand bg-brand-soft text-brand"
                          : "border-border bg-background text-foreground hover:border-brand/40"
                      }`}
                    >
                      <span className="font-mono font-bold">
                        {v.registrationNumber}
                      </span>
                      <span className="text-muted">
                        · {v.make} {v.model}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={handleUseNewVehicle}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    selectedVehicleId === "new"
                      ? "border-brand bg-brand-soft text-brand"
                      : "border-dashed border-border bg-background text-muted hover:text-foreground"
                  }`}
                >
                  + Different Car
                </button>
              </div>
            )}

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="veh-reg"
                  className="block text-xs font-semibold text-foreground"
                >
                  Registration Number
                </label>
                <input
                  id="veh-reg"
                  type="text"
                  placeholder="KA01AB1234"
                  value={form.vehicleRegistration}
                  onChange={(e) => {
                    setSelectedVehicleId("new");
                    updateField(
                      "vehicleRegistration",
                      e.target.value.toUpperCase()
                    );
                  }}
                  className={`${inputBaseClass} font-mono uppercase`}
                />
              </div>
              <div>
                <label
                  htmlFor="veh-type"
                  className="block text-xs font-semibold text-foreground"
                >
                  Vehicle Type
                </label>
                <select
                  id="veh-type"
                  value={form.vehicleType}
                  onChange={(e) =>
                    updateField(
                      "vehicleType",
                      e.target.value as BookingFormData["vehicleType"]
                    )
                  }
                  className={inputBaseClass}
                >
                  {VEHICLE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="veh-make"
                  className="block text-xs font-semibold text-foreground"
                >
                  Make
                </label>
                <input
                  id="veh-make"
                  type="text"
                  placeholder="Hyundai"
                  value={form.vehicleMake}
                  onChange={(e) => updateField("vehicleMake", e.target.value)}
                  className={inputBaseClass}
                />
              </div>
              <div>
                <label
                  htmlFor="veh-model"
                  className="block text-xs font-semibold text-foreground"
                >
                  Model
                </label>
                <input
                  id="veh-model"
                  type="text"
                  placeholder="Creta"
                  value={form.vehicleModel}
                  onChange={(e) => updateField("vehicleModel", e.target.value)}
                  className={inputBaseClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="veh-colour"
                  className="block text-xs font-semibold text-foreground"
                >
                  Colour
                </label>
                <input
                  id="veh-colour"
                  type="text"
                  placeholder="White"
                  value={form.vehicleColour}
                  onChange={(e) => updateField("vehicleColour", e.target.value)}
                  className={inputBaseClass}
                />
              </div>
            </div>
          </div>

          <hr className="border-border" />

          {/* Section B: Parking Bay */}
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <MapPin className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold tracking-tight text-foreground">
                  Parking Bay at {location.name}
                </h2>
                <p className="text-xs text-muted">
                  Helps our specialist find your car quickly.
                </p>
              </div>
            </div>

            <div className="mt-3">
              <span className="block text-xs font-semibold text-foreground">
                Parking Floor
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {COMMON_FLOORS.map((fl) => (
                  <button
                    key={fl}
                    type="button"
                    onClick={() => updateField("floor", fl)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                      form.floor === fl
                        ? "border-brand bg-brand text-brand-foreground"
                        : "border-border bg-background text-foreground hover:border-brand/40"
                    }`}
                  >
                    {fl}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="park-bay"
                  className="block text-xs font-semibold text-foreground"
                >
                  Bay Number
                </label>
                <input
                  id="park-bay"
                  type="text"
                  placeholder="e.g. B2-14 or 42"
                  value={form.bayNumber}
                  onChange={(e) => updateField("bayNumber", e.target.value)}
                  className={inputBaseClass}
                />
              </div>
              <div>
                <label
                  htmlFor="park-landmark"
                  className="block text-xs font-semibold text-foreground"
                >
                  Landmark (Optional)
                </label>
                <input
                  id="park-landmark"
                  type="text"
                  placeholder="Near Lift Lobby B"
                  value={form.landmark}
                  onChange={(e) => updateField("landmark", e.target.value)}
                  className={inputBaseClass}
                />
              </div>
            </div>
          </div>

          <hr className="border-border" />

          {/* Section C: Wash Package */}
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold tracking-tight text-foreground">
                  Select Wash Package
                </h2>
                <p className="text-xs text-muted">
                  Eco-friendly waterless care at your parking bay.
                </p>
              </div>
            </div>

            <div className="mt-3 grid gap-2.5">
              {services.map((svc) => {
                const isSelected = svc.id === form.serviceId;
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => updateField("serviceId", svc.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                      isSelected
                        ? "border-brand bg-brand-soft/50 ring-2 ring-brand/20"
                        : "border-border bg-background hover:border-brand/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-foreground">
                            {svc.name}
                          </span>
                          <span className="rounded-md bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-muted">
                            {svc.durationMinutes} min
                          </span>
                          {svc.isRecurringPlan && (
                            <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                              {svc.washesPerMonth ?? 4} washes/mo
                            </span>
                          )}
                        </div>
                        {svc.description && (
                          <p className="mt-1 text-xs text-muted">
                            {svc.description}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-base font-bold text-foreground">
                          {formatInrClient(svc.pricePaise)}
                        </span>
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                            isSelected
                              ? "border-brand bg-brand text-white"
                              : "border-border bg-surface"
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => goToStep(1)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground hover:bg-surface-muted"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              onClick={validateStep2AndProceed}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all hover:bg-brand-hover active:scale-[0.985]"
            >
              Pick Date &amp; Slot
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Date, Slot & Confirm */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6 space-y-5">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-brand" aria-hidden="true" />
                <h2 className="text-base font-bold text-foreground">
                  Choose Date &amp; Time Slot
                </h2>
              </div>
              <p className="mt-1 text-xs text-muted">
                Operating Mon–Sat, 9:30 AM – 6:30 PM IST at {location.name}.
              </p>

              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {initialDateOptions.map((d) => {
                  const sched = schedules.find(
                    (s) => s.dayOfWeek === d.dayOfWeek
                  );
                  const isOpen = Boolean(sched?.isOpen);
                  const isSelected = form.dateStr === d.dateStr;
                  return (
                    <button
                      key={d.dateStr}
                      type="button"
                      disabled={!isOpen}
                      onClick={() => updateField("dateStr", d.dateStr)}
                      className={`shrink-0 rounded-xl border px-3.5 py-2 text-center transition-all ${
                        !isOpen
                          ? "cursor-not-allowed border-border bg-surface-muted opacity-50"
                          : isSelected
                            ? "border-brand bg-brand text-brand-foreground"
                            : "border-border bg-background text-foreground hover:border-brand/40"
                      }`}
                    >
                      <div className="text-[11px] font-semibold uppercase">
                        {d.dayLabel}
                      </div>
                      <div className="text-xs font-bold">{d.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Clock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  Available Slots
                </span>
                <button
                  type="button"
                  onClick={() => setSlotRefreshTick((t) => t + 1)}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Refresh
                </button>
              </div>

              {loadingSlots ? (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-12 animate-pulse rounded-xl bg-surface-muted"
                    />
                  ))}
                </div>
              ) : slotsError ? (
                <div className="mt-3 rounded-xl border border-danger/30 bg-danger-soft p-3 text-xs text-danger">
                  {slotsError}
                </div>
              ) : slots.length === 0 ? (
                <div className="mt-3 rounded-xl border border-border bg-background p-4 text-center text-xs text-muted">
                  No slots available on this date. Try another day.
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {slots.map((slot) => {
                    const isSelected =
                      form.slotStartIso === slot.scheduledStart;
                    return (
                      <button
                        key={slot.scheduledStart}
                        type="button"
                        disabled={!slot.available}
                        onClick={() => {
                          setStepError(null);
                          setSubmitError(null);
                          setForm((prev) => ({
                            ...prev,
                            slotStartIso: slot.scheduledStart,
                            slotLabel: slot.label,
                          }));
                        }}
                        className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                          !slot.available
                            ? "cursor-not-allowed border-border bg-surface-muted opacity-45"
                            : isSelected
                              ? "border-brand bg-brand-soft ring-2 ring-brand/25"
                              : "border-border bg-background hover:border-brand/40"
                        }`}
                      >
                        <div className="text-xs font-bold text-foreground">
                          {slot.startTime}
                        </div>
                        <div className="text-[11px] text-muted">
                          {slot.available
                            ? `${slot.remainingCapacity} left`
                            : "Full"}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Compact Live Summary */}
            <div className="rounded-xl border border-border bg-background p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-foreground">
                  Booking Summary
                </span>
                <span className="font-mono text-base font-bold text-brand">
                  {selectedService
                    ? formatInrClient(selectedService.pricePaise)
                    : ""}
                </span>
              </div>
              <div className="grid gap-1.5 text-muted sm:grid-cols-2">
                <p>
                  <strong className="text-foreground">Customer:</strong>{" "}
                  {form.fullName} (+91 {form.mobile})
                </p>
                <p>
                  <strong className="text-foreground">Vehicle:</strong>{" "}
                  {form.vehicleRegistration} · {form.vehicleMake}{" "}
                  {form.vehicleModel}
                </p>
                <p>
                  <strong className="text-foreground">Bay:</strong> {form.floor}{" "}
                  · {form.bayNumber}
                </p>
                <p>
                  <strong className="text-foreground">Package:</strong>{" "}
                  {selectedService?.name}
                </p>
              </div>
              {form.slotLabel && (
                <p className="text-foreground font-semibold">
                  Slot: {form.dateStr} · {form.slotLabel}
                </p>
              )}
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground hover:bg-surface-muted"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
              <button
                type="button"
                disabled={submitting || !form.slotStartIso}
                onClick={handleConfirmBooking}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all hover:bg-brand-hover disabled:opacity-50 active:scale-[0.985]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Confirming...
                  </>
                ) : (
                  <>
                    Confirm Booking
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
