"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { LiveAlertsPoller } from "@/components/shared/live-alerts-poller";

interface StaffHeaderProps {
  staffName: string;
}

export function StaffHeader({ staffName }: StaffHeaderProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-3 px-4">
        <Link
          href="/staff"
          className="flex min-w-0 items-center gap-2.5 text-foreground transition-opacity duration-150 active:opacity-80"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-card">
            <svg
              viewBox="0 0 36 36"
              fill="none"
              aria-hidden="true"
              className="h-5 w-5"
            >
              <rect
                x="3"
                y="3"
                width="30"
                height="30"
                rx="8"
                stroke="currentColor"
                strokeWidth="2.2"
              />
              <path
                d="M11 23V13h5.5a3.5 3.5 0 0 1 0 7H11"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M23.5 13v10"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <circle cx="23.5" cy="23" r="1.5" fill="currentColor" />
            </svg>
          </span>
          <div className="min-w-0 leading-tight">
            <span className="flex items-center gap-1.5 text-sm font-bold tracking-tight text-foreground">
              <span>ParkShine Staff</span>
            </span>
            <span className="block truncate text-xs font-medium text-muted">
              {staffName}
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <LiveAlertsPoller role="STAFF" />
          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-muted transition-all duration-150 hover:border-border-strong hover:bg-surface-muted hover:text-foreground active:scale-[0.985] disabled:opacity-50"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{signingOut ? "Signing out..." : "Sign out"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
