import { Suspense } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import {
  ArrowRight,
  CalendarClock,
  Camera,
  CheckCircle2,
  Droplets,
  MapPin,
  Repeat,
  ShieldCheck,
  Sparkles,
  Timer,
  UserCheck,
  Wallet,
} from "lucide-react";
import { isDatabaseUnavailableError } from "@/server/db/errors";
import { resolveActiveLocationBySlug } from "@/server/services/location";
import { formatInrFromPaise } from "@/server/utils/format";

interface DisplayPackage {
  id: string;
  slug: string;
  name: string;
  pricePaise: number;
  durationMinutes: number;
  description: string;
  isRecurringPlan: boolean;
  washesPerMonth: number | null;
  highlight: boolean;
}

const FALLBACK_PACKAGES: DisplayPackage[] = [
  {
    id: "fallback-exterior-waterless",
    slug: "exterior-waterless",
    name: "Exterior Waterless",
    pricePaise: 29900,
    durationMinutes: 25,
    description:
      "Eco-friendly polymer waterless wash, microfiber buffing, glass wipe, and tyre dressing.",
    isRecurringPlan: false,
    washesPerMonth: null,
    highlight: false,
  },
  {
    id: "fallback-exterior-interior",
    slug: "exterior-interior",
    name: "Exterior + Interior",
    pricePaise: 49900,
    durationMinutes: 45,
    description:
      "Complete waterless exterior shine plus interior vacuuming, dashboard conditioning, and mat cleaning.",
    isRecurringPlan: false,
    washesPerMonth: null,
    highlight: true,
  },
  {
    id: "fallback-monthly-plan",
    slug: "monthly-plan",
    name: "Monthly Plan",
    pricePaise: 99900,
    durationMinutes: 25,
    description:
      "Scheduled weekly exterior waterless care at your bay—book once and stay spotless all month.",
    isRecurringPlan: true,
    washesPerMonth: 4,
    highlight: false,
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Book your bay in 60 seconds",
    description:
      "Select a package, enter your registration plate and parking floor/bay, and lock in an available IST slot.",
    icon: Timer,
  },
  {
    step: "02",
    title: "Park and head to your desk",
    description:
      "Our trained specialist comes directly to your bay—no app install or key handover required for exterior washes.",
    icon: MapPin,
  },
  {
    step: "03",
    title: "Inspect before & after photos",
    description:
      "Track live wash status and verify timestamped before & after photos from your private Bay Pass link before paying.",
    icon: Camera,
  },
];

const WATERLESS_STANDARDS = [
  {
    title: "Zero water runoff on parking decks",
    detail:
      "High-lubricity polymer encapsulators lift dust safely without puddles or basement drain strain.",
    icon: Droplets,
  },
  {
    title: "Fresh dual-microfiber protocol",
    detail:
      "Separate plush towels for upper body panels, glass, and lower sills prevent swirl marks.",
    icon: ShieldCheck,
  },
  {
    title: "Pay only after inspection",
    detail:
      "Review your vehicle or before/after photo proof first, then settle via UPI or cash at the bay.",
    icon: Wallet,
  },
];

async function ActivePackagesGrid() {
  await connection();

  let packages: DisplayPackage[] = FALLBACK_PACKAGES;
  let locationName = "BHIVE Brigade";

  try {
    const resolved = await resolveActiveLocationBySlug("bhive-brigade");
    if (resolved) {
      locationName = resolved.location.name;
      if (resolved.services.length > 0) {
        packages = resolved.services.map((svc) => ({
          id: svc.id,
          slug: svc.slug,
          name: svc.name,
          pricePaise: svc.pricePaise,
          durationMinutes: svc.durationMinutes,
          description:
            svc.description ??
            "Professional bay-side car care performed by a verified ParkShine specialist.",
          isRecurringPlan: svc.isRecurringPlan,
          washesPerMonth: svc.washesPerMonth,
          highlight: svc.slug === "exterior-interior",
        }));
      }
    }
  } catch (error) {
    unstable_rethrow(error);
    if (!isDatabaseUnavailableError(error)) {
      console.error("[HomePage] Failed to load active services:", error);
    }
  }

  return (
    <div className="mt-8 grid gap-5 sm:grid-cols-3">
      {packages.map((pkg) => (
        <article
          key={pkg.id}
          className={`flex flex-col justify-between rounded-2xl border p-6 transition-all duration-150 ${
            pkg.highlight
              ? "border-brand bg-surface shadow-elevated ring-1 ring-brand/15"
              : "border-border bg-surface shadow-card hover:border-border-strong"
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-2 min-h-[26px]">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-light tabular-nums">
                {pkg.isRecurringPlan ? (
                  <>
                    <Repeat className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    {pkg.washesPerMonth ?? 4} washes / month
                  </>
                ) : (
                  <>
                    <Timer className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    {pkg.durationMinutes} mins
                  </>
                )}
              </span>

              {pkg.highlight ? (
                <span className="rounded-md bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
                  Most Popular
                </span>
              ) : pkg.isRecurringPlan ? (
                <span className="rounded-md bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                  Best Value
                </span>
              ) : null}
            </div>

            <h3 className="mt-3 text-lg font-bold tracking-tight text-foreground">
              {pkg.name}
            </h3>

            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-3xl font-extrabold tracking-tight text-brand tabular-nums">
                {formatInrFromPaise(pkg.pricePaise)}
              </span>
              <span className="text-xs font-medium text-muted-light">
                {pkg.isRecurringPlan ? "/ month" : "per wash"}
              </span>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-muted">
              {pkg.description}
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-border/70">
            <Link
              href={`/book?location=bhive-brigade&service=${encodeURIComponent(pkg.slug)}`}
              aria-label={`Select ${pkg.name} at ${locationName}`}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-150 active:scale-[0.985] ${
                pkg.highlight
                  ? "bg-brand text-brand-foreground shadow-sm hover:bg-brand-hover"
                  : "bg-surface-muted text-foreground hover:bg-border"
              }`}
            >
              Select {pkg.name}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}

function PackagesGridSkeleton() {
  return (
    <div className="mt-8 grid gap-5 sm:grid-cols-3" aria-busy="true">
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-6 shadow-card"
        >
          <div className="space-y-3">
            <div className="h-5 w-24 animate-pulse rounded bg-surface-muted" />
            <div className="h-6 w-40 animate-pulse rounded bg-surface-muted" />
            <div className="h-8 w-24 animate-pulse rounded bg-surface-muted" />
            <div className="h-14 w-full animate-pulse rounded bg-surface-muted" />
          </div>
          <div className="mt-6 h-10 w-full animate-pulse rounded-xl bg-surface-muted" />
        </div>
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      {/* Sticky Translucent Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-surface/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-sm">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-foreground">
              Park<span className="text-brand">Shine</span>
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-muted"
          >
            <a
              href="#packages"
              className="transition-colors hover:text-foreground"
            >
              Packages
            </a>
            <a
              href="#how-it-works"
              className="transition-colors hover:text-foreground"
            >
              How it works
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-muted transition-all duration-150 hover:border-border-strong hover:text-foreground active:scale-[0.985] sm:text-sm"
            >
              Staff / Admin Login
            </Link>
            <Link
              href="/book?location=bhive-brigade"
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground shadow-sm transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] sm:text-sm"
            >
              Book Wash
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        {/* Asymmetric Split Hero with Architectural Bay Grid */}
        <section className="relative overflow-hidden border-b border-border bg-surface bg-bay-grid">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-12 lg:py-20">
            {/* Left Copy & Primary Actions */}
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand-soft/75 px-3.5 py-1.5 text-xs font-semibold text-brand">
                <span
                  className="h-2 w-2 rounded-full bg-accent-bright"
                  aria-hidden="true"
                />
                <span>BHIVE Brigade · Mon–Sat, 09:30 AM – 06:30 PM IST</span>
              </div>

              <h1 className="mt-5 max-w-[16ch] text-balance text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                Spotless car care, right at your parking bay.
              </h1>

              <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-muted sm:text-lg">
                Zero water runoff, zero wasted time. Book an eco-friendly
                waterless wash or interior detail in under a minute and track
                live before &amp; after photo proof from your desk.
              </p>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/book?location=bhive-brigade"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3.5 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] sm:text-base"
                >
                  Book at BHIVE Brigade
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#packages"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-5 py-3.5 text-sm font-semibold text-foreground transition-all duration-150 hover:border-border-strong hover:bg-surface-muted active:scale-[0.985]"
                >
                  Compare Packages
                </a>
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center px-2 py-2 text-sm font-semibold text-muted underline-offset-4 transition-colors hover:text-brand hover:underline"
                >
                  Operations Portal
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs font-medium text-muted sm:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Droplets className="h-4 w-4 text-accent" aria-hidden="true" />
                  100% Waterless Polymer Tech
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
                  Before &amp; After Verification
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                  Pay Post-Wash via UPI / Cash
                </span>
              </div>
            </div>

            {/* Right Bespoke Live Bay Pass Preview */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-border bg-surface p-5 shadow-elevated sm:p-6">
                {/* Pass Header */}
                <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-light">
                      Live Bay Pass Preview
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold tracking-tight text-foreground tabular-nums">
                      PS-BHV-4K9M
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-accent-bright"
                      aria-hidden="true"
                    />
                    Wash In Progress
                  </span>
                </div>

                {/* Bay Coordinates & Vehicle */}
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border bg-background px-3.5 py-2.5">
                    <p className="text-[11px] font-medium text-muted-light">
                      Parking Bay
                    </p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-foreground">
                      B1 / A-14
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background px-3.5 py-2.5">
                    <p className="text-[11px] font-medium text-muted-light">
                      Vehicle Plate
                    </p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-foreground">
                      KA01AB1234
                    </p>
                  </div>
                </div>

                {/* Package & Specialist */}
                <div className="mt-3 rounded-xl border border-border bg-background px-3.5 py-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-foreground">
                      Exterior + Interior
                    </span>
                    <span className="font-bold text-brand tabular-nums">
                      ₹499
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <UserCheck
                        className="h-3.5 w-3.5 text-accent"
                        aria-hidden="true"
                      />
                      Specialist: <strong className="text-foreground">Ramesh Kumar</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-muted-light">
                      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                      11:30 AM IST
                    </span>
                  </div>
                </div>

                {/* Before / After Verification Strip */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-muted-light">
                    <span>Photo Inspection Strip</span>
                    <span className="text-accent">Token-protected link</span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2.5">
                    <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-muted/60 px-3 py-2.5">
                      <svg
                        viewBox="0 0 36 24"
                        className="h-6 w-9 shrink-0 text-muted-light"
                        fill="none"
                        aria-hidden="true"
                      >
                        <rect
                          x="1"
                          y="1"
                          width="34"
                          height="22"
                          rx="4"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                        <path
                          d="M6 17l7-6 5 4 5-5 7 7"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">
                          Before
                        </p>
                        <p className="truncate text-[11px] text-success font-medium">
                          Uploaded
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-brand/40 bg-brand-soft/40 px-3 py-2.5">
                      <svg
                        viewBox="0 0 36 24"
                        className="h-6 w-9 shrink-0 text-brand"
                        fill="none"
                        aria-hidden="true"
                      >
                        <rect
                          x="1"
                          y="1"
                          width="34"
                          height="22"
                          rx="4"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                        <path
                          d="M12 12l4 4 8-8"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">
                          After
                        </p>
                        <p className="truncate text-[11px] text-brand font-medium">
                          On completion
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Transparent Packages */}
        <section
          id="packages"
          className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Transparent Packages
              </h2>
              <p className="mt-1.5 text-sm text-muted">
                Available at BHIVE Brigade (Mon–Sat, 09:30 AM – 06:30 PM IST).
              </p>
            </div>
            <Link
              href="/book?location=bhive-brigade"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand transition-colors hover:text-brand-hover"
            >
              Check live bay slots
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <Suspense fallback={<PackagesGridSkeleton />}>
            <ActivePackagesGrid />
          </Suspense>
        </section>

        {/* Workflow & Waterless Standards */}
        <section
          id="how-it-works"
          className="border-t border-border bg-surface py-14 sm:py-16"
        >
          <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:gap-10">
            {/* Left: 3-Step Numbered Bay Timeline */}
            <div className="lg:col-span-7">
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                How ParkShine Works
              </h2>
              <p className="mt-1.5 text-sm text-muted">
                Designed around busy workday parking at BHIVE Brigade.
              </p>

              <ol className="mt-7 space-y-4">
                {WORKFLOW_STEPS.map((item, idx) => {
                  const Icon = item.icon;
                  const isLast = idx === WORKFLOW_STEPS.length - 1;
                  return (
                    <li key={item.step} className="flex gap-4">
                      <div className="flex flex-col items-center">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand/20 bg-brand-soft font-mono text-xs font-bold text-brand tabular-nums">
                          {item.step}
                        </span>
                        {!isLast && (
                          <span
                            className="my-1.5 w-px flex-1 bg-border"
                            aria-hidden="true"
                          />
                        )}
                      </div>

                      <div className="flex-1 rounded-2xl border border-border bg-background p-5 shadow-card">
                        <div className="flex items-center gap-2.5">
                          <Icon
                            className="h-4 w-4 text-brand shrink-0"
                            aria-hidden="true"
                          />
                          <h3 className="text-base font-bold text-foreground">
                            {item.title}
                          </h3>
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-muted">
                          {item.description}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Right: ParkShine Waterless Standards Card */}
            <aside className="lg:col-span-5 lg:pt-11">
              <div className="rounded-2xl border border-border bg-background p-6 shadow-card">
                <div className="inline-flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  ParkShine Bay Standards
                </div>

                <h3 className="mt-4 text-xl font-extrabold tracking-tight text-foreground">
                  Clean finish without a drop wasted
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Every service follows our basement-safe SOP so your car stays
                  protected and your workspace bay remains spotless.
                </p>

                <ul className="mt-5 space-y-4 border-t border-border pt-5">
                  {WATERLESS_STANDARDS.map((std) => {
                    const Icon = std.icon;
                    return (
                      <li key={std.title} className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface text-brand border border-border">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-foreground">
                            {std.title}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted">
                            {std.detail}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-6 border-t border-border pt-4">
                  <Link
                    href="/book?location=bhive-brigade"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
                  >
                    Book a Bay Wash Now
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </aside>
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:px-6">
          <div>
            <p className="font-semibold text-foreground">
              ParkShine · BHIVE Brigade Workspace, Bengaluru
            </p>
            <p className="mt-0.5 text-muted-light">
              Mon–Sat, 09:30 AM – 06:30 PM IST · &copy; 2026 ParkShine
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a href="#packages" className="font-medium hover:text-foreground">
              Packages
            </a>
            <Link
              href="/book?location=bhive-brigade"
              className="font-medium text-brand hover:text-brand-hover"
            >
              Book BHIVE Brigade
            </Link>
            <Link href="/login" className="font-medium hover:text-foreground">
              Staff / Admin Login
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
