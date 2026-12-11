import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { UserRole } from "@/server/db/prisma";
import { getSessionUser } from "@/server/auth/session";
import { LoginForm } from "./login-form";

export const instant = false;

export const metadata: Metadata = {
  title: "Staff & Admin Login",
  description: "Sign in to the ParkShine Staff and Admin operations portal.",
};

async function LoginGate() {
  let user = null;
  try {
    user = await getSessionUser();
  } catch (error) {
    unstable_rethrow(error);
  }

  if (user?.role === UserRole.ADMIN) {
    redirect("/admin");
  }
  if (user?.role === UserRole.STAFF) {
    redirect("/staff");
  }

  return <LoginForm />;
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginForm />}>
      <LoginGate />
    </Suspense>
  );
}
