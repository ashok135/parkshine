import { Suspense } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Database,
  MapPin,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { BookingWizard } from "@/components/booking/booking-wizard";
import { isDatabaseUnavailableError } from "@/server/db/errors";
import {
  addDaysToIstDateStr,
  getIstDayOfWeek,
} from "@/server/services/availability";
import {
  type ActiveLocationWithDetails,
  resolveActiveLocationBySlug,
} from "@/server/services/location";
import { formatIstDateKey, IST_TIMEZONE } from "@/server/utils/format";

function buildDateOptions(days = 7, now: Date = new Date()) {
  const todayStr = formatIstDateKey(now);
  const options: Array<{
    dateStr: string;
    label: string;
    dayLabel: string;
    dayOfWeek: number;
  }> = [];

  for (let i = 0; i < days; i++) {
    const dateStr = addDaysToIstDateStr(todayStr, i);
    const midday = new Date(`${dateStr}T12:00:00+05:30`);
    const dayOfWeek = getIstDayOfWeek(dateStr);

    const dayLabel =
      i === 0
        ? "Today"
        : i === 1
          ? "Tmrw"
          : new Intl.DateTimeFormat("en-IN", {
              timeZone: IST_TIMEZONE,
              weekday: "short",
            }).format(midday);

    const label = new Intl.DateTimeFormat("en-IN", {
      timeZone: IST_TIMEZONE,
      day: "2-digit",
      month: "short",
    }).format(midday);

    options.push({
      dateStr,
      label,
      dayLabel,
      dayOfWeek,
    });
  }

  return options;
}

function BookingHeader({ locationName }: { locationName?: string | null }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-surface/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3.5">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            aria-label="Back to ParkShine home"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-muted transition-all duration-150 hover:border-border-strong hover:text-foreground active:scale-[0.985]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>

          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-brand-foreground shadow-xs">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-extrabold tracking-tight text-foreground">
              Park<span className="text-brand">Shine</span>
            </span>
          </Link>
        </div>

        {locationName && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/20 bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[160px] sm:max-w-none">
              {locationName}
            </span>
          </span>
        )}
      </div>
    </header>
  );
}

async function BookPageContent({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; service?: string }>;
}) {
  const params = await searchParams;
  const locationSlug = params.location?.trim() ?? "";
  const serviceSlugOrId = params.service?.trim() || undefined;
  const now = new Date();

  let resolved: ActiveLocationWithDetails | null = null;
  let dbUnavailable = false;
  let unexpectedError = false;

  if (locationSlug) {
    try {
      resolved = await resolveActiveLocationBySlug(locationSlug);
    } catch (error) {
      unstable_rethrow(error);
      if (isDatabaseUnavailableError(error)) {
        dbUnavailable = true;
      } else {
        console.error("[BookPage] Failed to load booking page:", error);
        unexpectedError = true;
      }
    }
  }

  const retryHref = `/book${
    locationSlug
      ? `?location=${encodeURIComponent(locationSlug)}${
          serviceSlugOrId
            ? `&service=${encodeURIComponent(serviceSlugOrId)}`
            : ""
        }`
      : ""
  }`;

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <BookingHeader locationName={resolved?.location.name} />

      <main
        id="main-content"
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:py-8"
      >
        {dbUnavailable || unexpectedError ? (
          <div className="rounded-2xl border border-border bg-surface p-7 text-center shadow-card sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-warning-soft text-warning">
              {dbUnavailable ? (
                <Database className="h-6 w-6" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-foreground">
              {dbUnavailable
                ? "Booking Service Temporarily Unavailable"
                : "Unable to Load Booking Page"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {dbUnavailable
                ? "We cannot reach the live bay scheduling database right now. Please verify PostgreSQL is running and try loading this booking page again."
                : "Something interrupted loading this booking location. Please retry your connection or return to the ParkShine home page."}
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href={retryHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retry Connection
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
        ) : !resolved ? (
          <div className="rounded-2xl border border-border bg-surface p-7 text-center shadow-card sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-foreground">
              {locationSlug
                ? "Location Not Found or Inactive"
                : "Select a ParkShine Location"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {locationSlug
                ? `We couldn't find an active ParkShine service bay for "${locationSlug}". Please scan a valid QR code or book at BHIVE Brigade.`
                : "Please scan a ParkShine QR code at your parking bay or start a booking at BHIVE Brigade."}
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href="/book?location=bhive-brigade"
                className="inline-flex items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
              >
                Book at BHIVE Brigade
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Home
              </Link>
            </div>
          </div>
        ) : resolved.services.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-7 text-center shadow-card sm:p-8">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              No Services Available
            </h1>
            <p className="mt-2 text-sm text-muted">
              {resolved.location.name} currently has no active wash packages.
              Please check back shortly.
            </p>
            <div className="mt-6">
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-muted"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Return Home
              </Link>
            </div>
          </div>
        ) : (
          <BookingWizard
            location={{
              id: resolved.location.id,
              name: resolved.location.name,
              slug: resolved.location.slug,
              address: resolved.location.address,
              timezone: resolved.location.timezone,
            }}
            services={resolved.services.map((s) => ({
              id: s.id,
              name: s.name,
              slug: s.slug,
              description: s.description,
              pricePaise: s.pricePaise,
              durationMinutes: s.durationMinutes,
              isRecurringPlan: s.isRecurringPlan,
              washesPerMonth: s.washesPerMonth,
            }))}
            schedules={resolved.schedules.map((sch) => ({
              dayOfWeek: sch.dayOfWeek,
              isOpen: sch.isOpen,
              openTime: sch.openTime,
              closeTime: sch.closeTime,
              slotIntervalMinutes: sch.slotIntervalMinutes,
            }))}
            initialServiceSlugOrId={serviceSlugOrId}
            initialDateOptions={buildDateOptions(7, now)}
            serverNowIso={now.toISOString()}
          />
        )}
      </main>
    </div>
  );
}

function BookPageSkeleton() {
  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <BookingHeader />
      <main
        id="main-content"
        className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-6 sm:py-8"
        aria-busy="true"
      >
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-card space-y-3">
          <div className="h-5 w-40 animate-pulse rounded bg-surface-muted" />
          <div className="h-2 w-full animate-pulse rounded-full bg-surface-muted" />
        </div>
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-card space-y-3">
          <div className="h-6 w-56 animate-pulse rounded bg-surface-muted" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-surface-muted" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-surface-muted" />
        </div>
      </main>
    </div>
  );
}

export default function BookPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; service?: string }>;
}) {
  return (
    <Suspense fallback={<BookPageSkeleton />}>
      <BookPageContent searchParams={searchParams} />
    </Suspense>
  );
}
