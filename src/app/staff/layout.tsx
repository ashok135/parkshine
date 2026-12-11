import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { UserRole } from "@/server/db/prisma";
import { getSessionUser } from "@/server/auth/session";
import { StaffHeader } from "@/components/staff/staff-header";

export const instant = false;

export const metadata: Metadata = {
  title: "Staff Portal",
  description: "Mobile-first wash job queue and execution for ParkShine staff.",
};

async function StaffAuthShell({ children }: { children: React.ReactNode }) {
  let user = null;
  try {
    user = await getSessionUser();
  } catch (error) {
    unstable_rethrow(error);
  }

  if (!user) {
    redirect("/login");
  }
  if (user.role === UserRole.ADMIN) {
    redirect("/admin");
  }
  if (user.role !== UserRole.STAFF) {
    redirect("/login");
  }

  return (
    <div className="min-h-dvh flex flex-col bg-background">
      <StaffHeader staffName={user.name} />
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-lg flex-1 flex-col"
      >
        {children}
      </main>
    </div>
  );
}

function StaffPortalFallback() {
  return (
    <div className="min-h-dvh flex flex-col bg-background">
      <div className="h-14 border-b border-border bg-surface/95" />
      <main
        id="main-content"
        aria-busy="true"
        aria-label="Loading Staff Portal"
        className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 py-4"
      >
        <div className="h-10 w-44 animate-pulse rounded-xl bg-surface-muted" />
        <div className="h-12 animate-pulse rounded-2xl bg-surface-muted" />
        <div className="h-36 animate-pulse rounded-2xl border border-border bg-surface" />
        <div className="h-36 animate-pulse rounded-2xl border border-border bg-surface" />
      </main>
    </div>
  );
}

export default function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<StaffPortalFallback />}>
      <StaffAuthShell>{children}</StaffAuthShell>
    </Suspense>
  );
}
