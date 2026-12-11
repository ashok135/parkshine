"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, BellRing, X } from "lucide-react";

interface LiveAlertsPollerProps {
  role: "ADMIN" | "STAFF";
}

interface AlertToast {
  id: string;
  title: string;
  body: string;
  href: string;
}

export function LiveAlertsPoller({ role }: LiveAlertsPollerProps) {
  const [permission, setPermission] = useState<string>(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      return Notification.permission;
    }
    return "unsupported";
  });
  const [toast, setToast] = useState<AlertToast | null>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);

  async function requestPushPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const res = await Notification.requestPermission();
      setPermission(res);
    } catch {
      // Ignore permission errors in restricted browsers
    }
  }

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function poll() {
      if (
        cancelled ||
        (typeof document !== "undefined" &&
          document.visibilityState === "hidden")
      ) {
        return;
      }

      try {
        const endpoint =
          role === "ADMIN" ? "/api/admin/bookings?limit=10" : "/api/staff/jobs";
        const res = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = await res.json();

        const items: Array<{
          id: string;
          bookingCode: string;
          status?: string;
          service?: { name?: string };
          bayLabel?: string | null;
          vehicle?: { registrationNumber?: string };
        }> =
          role === "ADMIN"
            ? json?.data?.bookings ?? []
            : json?.data?.activeJobs ?? [];

        const currentIds = new Set(items.map((item) => item.id));

        if (seenIdsRef.current === null) {
          seenIdsRef.current = currentIds;
          return;
        }

        const newlyArrived = items.filter(
          (item) => !seenIdsRef.current?.has(item.id)
        );
        seenIdsRef.current = currentIds;

        if (newlyArrived.length > 0 && !cancelled) {
          const latest = newlyArrived[0];
          const title =
            role === "ADMIN"
              ? `New Booking ${latest.bookingCode}`
              : `New Job Assigned: ${latest.bookingCode}`;
          const body = [
            latest.service?.name,
            latest.vehicle?.registrationNumber,
            latest.bayLabel,
          ]
            .filter(Boolean)
            .join(" · ");
          const href =
            role === "ADMIN"
              ? `/admin/bookings/${latest.id}`
              : `/staff/jobs/${latest.id}`;

          setToast({ id: latest.id, title, body: body || "Tap to view details", href });

          if (
            typeof window !== "undefined" &&
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            try {
              new Notification(title, { body: body || "Open ParkShine to view" });
            } catch {
              // Some mobile browsers require ServiceWorkerRegistration for Notification
            }
          }
        }
      } catch {
        // Ignore transient poll failures
      }
    }

    void poll();
    const interval = setInterval(() => {
      void poll();
    }, 15_000);

    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
    };
  }, [role]);

  return (
    <>
      {permission === "default" && (
        <button
          type="button"
          onClick={requestPushPermission}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand/30 bg-brand-soft px-2.5 py-1.5 text-xs font-semibold text-brand transition-colors hover:bg-brand-soft/80"
        >
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Enable Alerts</span>
        </button>
      )}
      {permission === "granted" && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-success/25 bg-success-soft px-2 py-1 text-[11px] font-semibold text-success">
          <BellRing className="h-3 w-3" aria-hidden="true" />
          <span className="hidden sm:inline">Alerts On</span>
        </span>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-brand/30 bg-surface p-4 shadow-elevated"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{toast.title}</p>
              <p className="mt-0.5 text-xs text-muted">{toast.body}</p>
              <Link
                href={toast.href}
                onClick={() => setToast(null)}
                className="mt-2 inline-flex items-center rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-brand-foreground hover:bg-brand-hover"
              >
                Open Now
              </Link>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss alert"
              className="rounded-lg p-1 text-muted hover:bg-surface-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
