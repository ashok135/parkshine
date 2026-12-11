import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from "lucide-react";
import { verifyBookingToken } from "@/server/auth/booking-token";
import {
  getCustomerSession,
  normalizeIndianMobile10,
} from "@/server/auth/customer-otp";
import { getSessionUser } from "@/server/auth/session";
import { isDatabaseUnavailableError } from "@/server/db/errors";
import { BookingStatus, PhotoType, UserRole, prisma } from "@/server/db/prisma";
import {
  formatInrFromPaise,
  formatIstDateTime,
  formatIstTime,
} from "@/server/utils/format";

const STATUS_BADGE_MAP: Record<
  BookingStatus,
  { label: string; className: string }
> = {
  PENDING: {
    label: "Pending",
    className: "bg-warning-soft text-warning border-warning/25",
  },
  CONFIRMED: {
    label: "Confirmed",
    className: "bg-brand-soft text-brand border-brand/25",
  },
  ASSIGNED: {
    label: "Specialist Assigned",
    className: "bg-brand-soft text-brand border-brand/25",
  },
  IN_PROGRESS: {
    label: "Wash In Progress",
    className: "bg-accent-soft text-accent border-accent/25",
  },
  AWAITING_PAYMENT: {
    label: "Awaiting Payment",
    className: "bg-warning-soft text-warning border-warning/25",
  },
  COMPLETED: {
    label: "Completed",
    className: "bg-success-soft text-success border-success/25",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "bg-danger-soft text-danger border-danger/25",
  },
  REJECTED: {
    label: "Rejected",
    className: "bg-danger-soft text-danger border-danger/25",
  },
};

const PROGRESS_STAGES = [
  { key: BookingStatus.CONFIRMED, label: "Confirmed" },
  { key: BookingStatus.ASSIGNED, label: "Assigned" },
  { key: BookingStatus.IN_PROGRESS, label: "In Progress" },
  { key: BookingStatus.AWAITING_PAYMENT, label: "Awaiting Payment" },
  { key: BookingStatus.COMPLETED, label: "Completed" },
] as const;

function getStageIndex(status: BookingStatus): number {
  switch (status) {
    case BookingStatus.CONFIRMED:
      return 0;
    case BookingStatus.ASSIGNED:
      return 1;
    case BookingStatus.IN_PROGRESS:
      return 2;
    case BookingStatus.AWAITING_PAYMENT:
      return 3;
    case BookingStatus.COMPLETED:
      return 4;
    default:
      return -1;
  }
}

function TrackerHeader({ refreshHref }: { refreshHref?: string }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-surface/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-brand-foreground shadow-xs">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-base font-extrabold tracking-tight text-foreground">
            Park<span className="text-brand">Shine</span>
          </span>
        </Link>

        {refreshHref ? (
          <Link
            href={refreshHref}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted transition-all duration-150 hover:border-border-strong hover:text-foreground active:scale-[0.985]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh Status
          </Link>
        ) : (
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Home
          </Link>
        )}
      </div>
    </header>
  );
}

async function BookingTrackerContent({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { code } = await params;
  const { token: queryTokenRaw } = await searchParams;
  const normalizedCode = code.trim().toUpperCase();
  const queryToken = queryTokenRaw?.trim() || "";

  let booking = null;
  let dbUnavailable = false;
  let loadError = false;

  try {
    booking = await prisma.booking.findUnique({
      where: { bookingCode: normalizedCode },
      include: {
        location: {
          select: {
            name: true,
            slug: true,
            address: true,
          },
        },
        service: {
          select: {
            name: true,
            description: true,
            pricePaise: true,
            durationMinutes: true,
            isRecurringPlan: true,
            washesPerMonth: true,
          },
        },
        customer: {
          select: {
            name: true,
            phone: true,
          },
        },
        vehicle: {
          select: {
            registrationNumber: true,
            make: true,
            model: true,
            color: true,
            vehicleType: true,
          },
        },
        assignment: {
          include: {
            staff: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        statusHistory: {
          orderBy: { createdAt: "asc" },
        },
        photos: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            type: true,
            caption: true,
            createdAt: true,
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            amountPaise: true,
            method: true,
            status: true,
            paidAt: true,
          },
        },
        childBookings: {
          orderBy: { scheduledStart: "asc" },
          select: {
            id: true,
            bookingCode: true,
            scheduledStart: true,
            status: true,
          },
        },
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    if (isDatabaseUnavailableError(error)) {
      dbUnavailable = true;
    } else {
      console.error("[BookingTrackerPage] Failed to load booking:", error);
      loadError = true;
    }
  }

  const retryHref = `/booking/${encodeURIComponent(normalizedCode)}${
    queryToken ? `?token=${encodeURIComponent(queryToken)}` : ""
  }`;

  if (dbUnavailable || loadError) {
    return (
      <div className="min-h-dvh flex flex-col bg-background text-foreground">
        <TrackerHeader />
        <main
          id="main-content"
          className="mx-auto w-full max-w-lg flex-1 px-4 py-12"
        >
          <div className="rounded-2xl border border-border bg-surface p-7 text-center shadow-card sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <Database className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-foreground">
              Live Tracking Temporarily Unavailable
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {dbUnavailable ? (
                <>
                  We couldn&apos;t reach the database to load Bay Pass{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {normalizedCode}
                  </span>
                  . Please verify PostgreSQL is running and try again.
                </>
              ) : (
                <>
                  We encountered a temporary error while loading Bay Pass{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {normalizedCode}
                  </span>
                  . Please try reloading tracking or return home.
                </>
              )}
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href={retryHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retry Tracking
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Return Home
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="min-h-dvh flex flex-col bg-background text-foreground">
        <TrackerHeader />
        <main
          id="main-content"
          className="mx-auto w-full max-w-lg flex-1 px-4 py-12"
        >
          <div className="rounded-2xl border border-border bg-surface p-7 text-center shadow-card sm:p-8">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Booking Not Found
            </h1>
            <p className="mt-2 text-sm text-muted">
              No booking was found for code{" "}
              <span className="font-mono font-semibold text-foreground">
                {normalizedCode}
              </span>
              .
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href="/book?location=bhive-brigade"
                className="inline-flex items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Book a Wash
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
              >
                Home
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const cookieStore = await cookies();
  const cookieToken =
    cookieStore.get(`parkshine_booking_${booking.bookingCode}`)?.value?.trim() ||
    "";
  const effectiveCustomerToken = queryToken || cookieToken;
  const hasValidToken = effectiveCustomerToken
    ? verifyBookingToken(effectiveCustomerToken, booking.accessTokenHash)
    : false;

  let isAuthorized = hasValidToken;
  if (!isAuthorized && booking.customer.phone) {
    try {
      const customerSession = await getCustomerSession();
      if (
        customerSession &&
        normalizeIndianMobile10(booking.customer.phone) ===
          customerSession.mobile10
      ) {
        isAuthorized = true;
      }
    } catch (error) {
      unstable_rethrow(error);
    }
  }
  if (!isAuthorized) {
    let sessionUser = null;
    try {
      sessionUser = await getSessionUser();
    } catch (error) {
      unstable_rethrow(error);
      console.error("[BookingTrackerPage] Failed to verify session:", error);
      sessionUser = null;
    }
    if (sessionUser) {
      if (sessionUser.role === UserRole.ADMIN) {
        isAuthorized = true;
      } else if (
        sessionUser.role === UserRole.STAFF &&
        booking.assignment?.staffId === sessionUser.id
      ) {
        isAuthorized = true;
      }
    }
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-dvh flex flex-col bg-background text-foreground">
        <TrackerHeader />
        <main
          id="main-content"
          className="mx-auto w-full max-w-lg flex-1 px-4 py-12"
        >
          <div className="rounded-2xl border border-border bg-surface p-7 text-center shadow-card sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-foreground">
              Tracking Access Required
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Please open the full tracking link sent to your WhatsApp/SMS
              (including your private access token), or sign in as assigned
              staff or admin.
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Staff / Admin Login
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
              >
                Back to Home
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const statusMeta = STATUS_BADGE_MAP[booking.status];
  const tokenQuery = effectiveCustomerToken
    ? `?token=${encodeURIComponent(effectiveCustomerToken)}`
    : "";
  const beforePhotos = booking.photos.filter((p) => p.type === PhotoType.BEFORE);
  const afterPhotos = booking.photos.filter((p) => p.type === PhotoType.AFTER);

  const isTerminalNegative =
    booking.status === BookingStatus.CANCELLED ||
    booking.status === BookingStatus.REJECTED;
  const activeStageIdx = getStageIndex(booking.status);
  const latestReason =
    [...booking.statusHistory].reverse().find((h) => Boolean(h.reason))?.reason ??
    null;
  const latestPayment = booking.payments[0] ?? null;

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <TrackerHeader refreshHref={`/booking/${booking.bookingCode}${tokenQuery}`} />

      <main
        id="main-content"
        className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-6 sm:py-8"
      >
        {/* Top Bay Pass Summary Card */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-light">
                ParkShine Bay Pass
              </p>
              <h1 className="mt-1 font-mono text-2xl font-extrabold tracking-tight text-foreground tabular-nums sm:text-3xl">
                {booking.bookingCode}
              </h1>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.className}`}
            >
              {isTerminalNegative ? (
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {statusMeta.label}
            </span>
          </div>

          {/* 5-Stage Progress Bar or Terminal Banner */}
          {isTerminalNegative ? (
            <div className="mt-5 rounded-xl border border-danger/25 bg-danger-soft p-4 text-sm text-danger">
              <div className="flex items-start gap-2.5">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-bold">
                    This booking has been {statusMeta.label.toLowerCase()}.
                  </p>
                  {latestReason && (
                    <p className="mt-1 text-xs text-danger/90">
                      Reason: {latestReason}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-border bg-background p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-muted">
                <span>Wash Progress</span>
                <span className="font-mono text-foreground tabular-nums">
                  {activeStageIdx >= 0
                    ? `Stage ${activeStageIdx + 1} of ${PROGRESS_STAGES.length}`
                    : "Awaiting Confirmation"}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-5 gap-2">
                {PROGRESS_STAGES.map((stage, idx) => {
                  const isDone = activeStageIdx > idx || booking.status === BookingStatus.COMPLETED;
                  const isCurrent =
                    activeStageIdx === idx &&
                    booking.status !== BookingStatus.COMPLETED;

                  return (
                    <div key={stage.key} className="flex flex-col gap-1.5">
                      <div
                        className={`h-2 w-full rounded-full transition-colors ${
                          isDone
                            ? "bg-success"
                            : isCurrent
                              ? "bg-accent-bright"
                              : "bg-surface-muted"
                        }`}
                      />
                      <div className="flex items-center gap-1 min-w-0">
                        {isDone && (
                          <Check
                            className="h-3 w-3 shrink-0 text-success"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={`truncate text-[10px] sm:text-[11px] ${
                            isCurrent
                              ? "font-bold text-accent"
                              : isDone
                                ? "font-semibold text-foreground"
                                : "font-medium text-muted-light"
                          }`}
                        >
                          {stage.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bay Pass Details Grid */}
          <div className="mt-5 grid gap-3 rounded-xl border border-border bg-background p-4 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <Calendar
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-muted-light">
                  Scheduled Slot (IST)
                </p>
                <p className="font-semibold text-foreground tabular-nums">
                  {formatIstDateTime(booking.scheduledStart)} –{" "}
                  {formatIstTime(booking.scheduledEnd)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <MapPin
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-muted-light">
                  Location &amp; Bay
                </p>
                <p className="font-semibold text-foreground">
                  {booking.location.name}
                  {booking.bayLabel && (
                    <span className="ml-1.5 inline-flex items-center rounded-md bg-brand-soft px-2 py-0.5 font-mono text-xs font-bold text-brand">
                      {booking.bayLabel}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Car
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-muted-light">Vehicle</p>
                <p className="font-semibold text-foreground">
                  <span className="inline-flex items-center rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                    {booking.vehicle.registrationNumber}
                  </span>
                  {booking.vehicle.make || booking.vehicle.model
                    ? ` ${[booking.vehicle.make, booking.vehicle.model, booking.vehicle.color].filter(Boolean).join(" ")}`
                    : ""}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-muted-light">
                  Package &amp; Total
                </p>
                <p className="font-semibold text-foreground tabular-nums">
                  {booking.service.name} ·{" "}
                  <span className="text-brand font-bold">
                    {formatInrFromPaise(booking.pricePaise)}
                  </span>
                </p>
              </div>
            </div>

            {booking.assignment && (
              <div className="flex items-start gap-2.5">
                <UserCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-xs font-medium text-muted-light">
                    Assigned Specialist
                  </p>
                  <p className="font-semibold text-foreground">
                    {booking.assignment.staff.name}
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-start gap-2.5">
              <CreditCard
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-muted-light">
                  Payment Status
                </p>
                <p className="font-semibold text-foreground tabular-nums">
                  {latestPayment
                    ? `${latestPayment.status === "PAID" ? "Paid" : latestPayment.status} (${latestPayment.method}) · ${formatInrFromPaise(latestPayment.amountPaise)}`
                    : "Pay post-wash via UPI / Cash"}
                </p>
              </div>
            </div>
          </div>

          {booking.notes && (
            <p className="mt-3 rounded-lg border border-border bg-surface-muted/50 px-3 py-2 text-xs text-muted">
              <span className="font-semibold text-foreground">Note:</span>{" "}
              {booking.notes}
            </p>
          )}
        </section>

        {/* Monthly Plan Occurrences */}
        {booking.childBookings.length > 0 && (
          <section className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
            <h2 className="text-base font-bold text-foreground">
              Monthly Plan Schedule
            </h2>
            <div className="mt-3 space-y-2">
              {booking.childBookings.map((child, idx) => (
                <Link
                  key={child.id}
                  href={`/booking/${child.bookingCode}${tokenQuery}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm transition-colors hover:border-brand/40"
                >
                  <div>
                    <span className="font-mono font-semibold text-foreground tabular-nums">
                      Wash #{idx + 2} · {child.bookingCode}
                    </span>
                    <p className="text-xs text-muted tabular-nums">
                      {formatIstDateTime(child.scheduledStart)}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_MAP[child.status].className}`}
                  >
                    {STATUS_BADGE_MAP[child.status].label}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Side-by-Side Before & After Photos */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="h-5 w-5 text-brand" aria-hidden="true" />
              <h2 className="text-base font-bold text-foreground">
                Before &amp; After Verification
              </h2>
            </div>
            <span className="font-mono text-xs font-semibold text-muted-light tabular-nums">
              {beforePhotos.length} Before · {afterPhotos.length} After
            </span>
          </div>

          {booking.photos.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-border bg-background p-6 text-center text-sm text-muted">
              Before &amp; after photos will appear here once your specialist
              begins the wash at your bay.
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* Before Column */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-light tabular-nums">
                  Before Wash ({beforePhotos.length})
                </h3>
                {beforePhotos.length === 0 ? (
                  <div className="mt-2 rounded-xl border border-dashed border-border bg-background p-5 text-center text-xs text-muted-light">
                    No before photos uploaded yet.
                  </div>
                ) : (
                  <div className="mt-2 space-y-3">
                    {beforePhotos.map((photo) => (
                      <div
                        key={photo.id}
                        className="overflow-hidden rounded-xl border border-border bg-background"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/photos/${photo.id}${tokenQuery}`}
                          alt={photo.caption ?? "Before wash photo"}
                          loading="lazy"
                          decoding="async"
                          className="h-52 w-full object-cover"
                        />
                        {photo.caption && (
                          <p className="px-3 py-2 text-xs text-muted">
                            {photo.caption}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* After Column */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-success tabular-nums">
                  After Wash ({afterPhotos.length})
                </h3>
                {afterPhotos.length === 0 ? (
                  <div className="mt-2 rounded-xl border border-dashed border-border bg-background p-5 text-center text-xs text-muted-light">
                    After photos will appear once your specialist completes the
                    wash.
                  </div>
                ) : (
                  <div className="mt-2 space-y-3">
                    {afterPhotos.map((photo) => (
                      <div
                        key={photo.id}
                        className="overflow-hidden rounded-xl border border-border bg-background"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/photos/${photo.id}${tokenQuery}`}
                          alt={photo.caption ?? "After wash photo"}
                          loading="lazy"
                          decoding="async"
                          className="h-52 w-full object-cover"
                        />
                        {photo.caption && (
                          <p className="px-3 py-2 text-xs text-muted">
                            {photo.caption}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Geometrically Aligned Vertical Status Timeline */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-brand" aria-hidden="true" />
            <h2 className="text-base font-bold text-foreground">
              Status Timeline
            </h2>
          </div>

          <ol className="mt-4">
            {booking.statusHistory.map((entry, idx) => {
              const badge = STATUS_BADGE_MAP[entry.toStatus];
              const isLast = idx === booking.statusHistory.length - 1;
              return (
                <li key={entry.id} className="flex gap-3.5">
                  <div className="flex flex-col items-center">
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-surface ${
                        isLast ? "bg-accent-bright" : "bg-brand"
                      }`}
                      aria-hidden="true"
                    />
                    {!isLast && (
                      <span
                        className="my-1 w-0.5 flex-1 bg-border"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <div className={`flex-1 ${isLast ? "pb-0" : "pb-5"}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {badge.label}
                      </span>
                      <span className="font-mono text-xs text-muted-light tabular-nums">
                        {formatIstDateTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.reason && (
                      <p className="mt-1 text-xs text-muted">{entry.reason}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Footer action */}
        <div className="flex items-center justify-between pt-1">
          <Link
            href={`/book?location=${encodeURIComponent(booking.location.slug)}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand transition-colors hover:text-brand-hover"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Book Another Wash
          </Link>
          <Link
            href="/"
            className="text-xs font-medium text-muted transition-colors hover:text-foreground"
          >
            ParkShine Home
          </Link>
        </div>
      </main>
    </div>
  );
}

function TrackerSkeleton() {
  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <TrackerHeader />
      <main
        id="main-content"
        className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-6 sm:py-8"
        aria-busy="true"
      >
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-card space-y-4">
          <div className="h-7 w-44 animate-pulse rounded bg-surface-muted" />
          <div className="h-14 w-full animate-pulse rounded-xl bg-surface-muted" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-14 animate-pulse rounded-xl bg-surface-muted" />
            <div className="h-14 animate-pulse rounded-xl bg-surface-muted" />
          </div>
        </div>
      </main>
    </div>
  );
}

export default function BookingTrackerPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  return (
    <Suspense fallback={<TrackerSkeleton />}>
      <BookingTrackerContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
