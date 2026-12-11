import Link from "next/link";
import { ArrowLeft, CalendarCheck, Compass } from "lucide-react";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="min-h-dvh flex items-center justify-center bg-background bg-bay-grid px-4 py-12"
    >
      <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-7 shadow-card sm:p-9">
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="rounded-full border border-border bg-surface-muted px-3 py-1 font-mono text-xs font-semibold text-muted">
            404 · Not Found
          </span>
        </div>

        <h1 className="mt-5 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          We couldn&apos;t find that bay or page
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted sm:text-base">
          The link may have expired or the address was typed incorrectly. Head
          back to ParkShine or schedule a waterless wash at BHIVE Brigade.
        </p>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Return Home
          </Link>
          <Link
            href="/book?location=bhive-brigade"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
          >
            <CalendarCheck className="h-4 w-4" aria-hidden="true" />
            Book a Wash
          </Link>
        </div>
      </div>
    </main>
  );
}
