"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function AppError({
  error,
  retry,
  reset,
}: {
  error: Error & { digest?: string };
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error("[ParkShine:ErrorBoundary]", error);
  }, [error]);

  const handleRetry = () => {
    if (typeof retry === "function") {
      retry();
      return;
    }
    if (typeof reset === "function") {
      reset();
      return;
    }
    window.location.reload();
  };

  return (
    <main
      id="main-content"
      className="min-h-dvh flex items-center justify-center bg-background bg-bay-grid px-4 py-12"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-7 shadow-card sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-warning-soft text-warning">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="rounded-full border border-border bg-surface-muted px-3 py-1 font-mono text-xs font-semibold text-muted">
            ParkShine Recovery
          </span>
        </div>

        <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Unable to load this page
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Something interrupted this request—usually a temporary connection or
          database outage. Try loading again or return to the ParkShine home
          page.
        </p>

        {error.digest && (
          <div className="mt-4 rounded-lg border border-border bg-surface-muted px-3.5 py-2.5">
            <p className="text-xs font-medium text-muted-light">
              Reference ID
            </p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-foreground">
              {error.digest}
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            Return Home
          </Link>
        </div>
      </div>
    </main>
  );
}
