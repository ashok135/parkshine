import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { UserRole } from "@/server/db/prisma";
import { isDatabaseUnavailableError } from "@/server/db/errors";
import {
  AuthError,
  getSessionUser,
  requireRole,
  type SessionUser,
} from "@/server/auth/session";
import { AdminShell } from "@/components/admin/admin-shell";

export const instant = false;

export const metadata: Metadata = {
  title: "Admin Operations",
};

function AdminDatabaseUnavailableFallback() {
  return (
    <main
      id="main-content"
      className="min-h-dvh bg-background text-foreground flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-card text-center space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-warning-soft text-warning font-bold text-sm">
          DB
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold text-foreground">
            Database Temporarily Unavailable
          </h1>
          <p className="text-sm text-muted">
            Admin Operations cannot verify your session right now because
            PostgreSQL is unreachable. Please ensure the database service is
            running and retry.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/admin"
            className="inline-flex items-center justify-center rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-all duration-150 hover:bg-brand-hover active:scale-[0.985]"
          >
            Retry Admin Console
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-all duration-150 hover:bg-surface-muted active:scale-[0.985]"
          >
            Back to Booking Site
          </Link>
        </div>
      </div>
    </main>
  );
}

async function AdminAuthGate({ children }: { children: React.ReactNode }) {
  let adminUser: SessionUser;

  try {
    adminUser = await requireRole([UserRole.ADMIN]);
  } catch (error) {
    unstable_rethrow(error);

    if (isDatabaseUnavailableError(error)) {
      return <AdminDatabaseUnavailableFallback />;
    }

    if (error instanceof AuthError && error.status === 403) {
      try {
        const currentUser = await getSessionUser();
        if (currentUser?.role === UserRole.STAFF) {
          redirect("/staff");
        }
      } catch (innerError) {
        unstable_rethrow(innerError);
        if (isDatabaseUnavailableError(innerError)) {
          return <AdminDatabaseUnavailableFallback />;
        }
      }
    }

    redirect("/login");
  }

  return (
    <AdminShell userName={adminUser.name} userEmail={adminUser.email}>
      {children}
    </AdminShell>
  );
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main
          id="main-content"
          aria-busy="true"
          aria-label="Loading ParkShine Admin"
          className="min-h-dvh flex items-center justify-center bg-background text-sm text-muted"
        >
          Loading ParkShine Admin...
        </main>
      }
    >
      <AdminAuthGate>{children}</AdminAuthGate>
    </Suspense>
  );
}
