"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarClock,
  ClipboardList,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  Sparkles,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { LiveAlertsPoller } from "@/components/shared/live-alerts-poller";

interface AdminShellProps {
  userName: string;
  userEmail: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/bookings", label: "Bookings", icon: ClipboardList, exact: false },
  { href: "/admin/payments", label: "Payments", icon: CreditCard, exact: false },
  { href: "/admin/services", label: "Services & Pricing", icon: Sparkles, exact: false },
  { href: "/admin/schedules", label: "Slots & Capacity", icon: CalendarClock, exact: false },
  { href: "/admin/staff", label: "Staff", icon: UserCog, exact: false },
  { href: "/admin/customers", label: "Customers", icon: Users, exact: false },
];

export function AdminShell({ userName, userEmail, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  function isActiveLink(href: string, exact: boolean) {
    if (exact) {
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div className="min-h-0 overflow-y-auto">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <Link
            href="/admin"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-brand-foreground font-bold text-sm shadow-xs">
              PS
            </span>
            <div>
              <p className="text-sm font-bold tracking-tight text-foreground">
                ParkShine
              </p>
              <p className="text-[11px] font-medium text-muted-light">
                Admin Operations
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-muted hover:text-foreground lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1 p-3" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActiveLink(item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
                  active
                    ? "bg-brand-soft text-brand font-semibold"
                    : "text-muted hover:bg-surface-muted hover:text-foreground"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-brand"
                  />
                )}
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-border p-4">
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center justify-between rounded-lg border border-border bg-background/70 px-3 py-2 text-xs font-semibold text-brand transition-colors hover:bg-brand-soft/60"
        >
          <span>Customer Booking Site</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        </Link>

        <div className="rounded-lg bg-surface-muted px-3 py-2.5">
          <p className="truncate text-sm font-semibold text-foreground">
            {userName}
          </p>
          <p className="truncate text-xs text-muted-light">{userEmail}</p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          disabled={signingOut}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985] disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" />
          <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-background text-foreground flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 border-r border-border bg-surface sticky top-0 h-dvh">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] bg-surface shadow-elevated">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-surface/95 px-4 py-3 backdrop-blur-xs lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
            <span>Menu</span>
          </button>
          <Link href="/admin" className="text-sm font-bold text-brand">
            ParkShine Admin
          </Link>
          <div className="flex items-center gap-2">
            <LiveAlertsPoller role="ADMIN" />
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs font-semibold text-brand transition-colors hover:bg-brand-soft/80"
            >
              <span>Booking Site</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </header>

        <div className="hidden lg:flex items-center justify-end border-b border-border bg-surface/80 px-8 py-2.5">
          <LiveAlertsPoller role="ADMIN" />
        </div>

        <main
          id="main-content"
          className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
