"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Camera,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";

interface LoginResponse {
  data?: {
    user: {
      id: string;
      email: string;
      name: string;
      role: "ADMIN" | "STAFF" | "CUSTOMER";
      locationId: string | null;
    };
  };
  error?: {
    code?: string;
    message?: string;
  };
}

function ParkShineMark() {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="h-6 w-6"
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
  );
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Enter both your work email and password to sign in.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });

      const rawText = await response.text();
      let payload: LoginResponse = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText) as LoginResponse;
        } catch {
          payload = {};
        }
      }

      if (!response.ok || !payload.data?.user) {
        if (
          response.status === 503 ||
          payload.error?.code === "DATABASE_UNAVAILABLE"
        ) {
          setError(
            payload.error?.message ??
              "Database is temporarily unavailable. Please verify PostgreSQL is running and try again."
          );
        } else if (response.status === 401) {
          setError(payload.error?.message ?? "Invalid email or password.");
        } else {
          setError(
            payload.error?.message ??
              `Unable to sign in (HTTP ${response.status}). Please try again.`
          );
        }
        setIsSubmitting(false);
        return;
      }

      const { role } = payload.data.user;
      if (role === "ADMIN") {
        router.push("/admin");
        router.refresh();
        return;
      }
      if (role === "STAFF") {
        router.push("/staff");
        router.refresh();
        return;
      }

      setError("This portal is restricted to ParkShine staff and admins.");
      setIsSubmitting(false);
    } catch {
      setError("Network error. Please check your connection and try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <main
      id="main-content"
      className="min-h-dvh grid grid-cols-1 lg:grid-cols-2 bg-background"
    >
      {/* Left Architectural Brand Panel */}
      <section
        aria-label="ParkShine Operations overview"
        className="order-2 lg:order-1 flex flex-col justify-between border-t lg:border-t-0 lg:border-r border-border bg-surface bg-bay-grid px-6 py-10 sm:px-10 lg:px-14 lg:py-12"
      >
        <div className="mx-auto w-full max-w-lg space-y-8">
          <div className="hidden lg:flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-card">
              <ParkShineMark />
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-foreground">
                ParkShine Operations
              </p>
              <p className="text-xs font-medium text-muted">
                Bayline Precision Field &amp; Dispatch
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <span className="inline-flex items-center gap-2 rounded-lg border border-border bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              BHIVE Brigade Hub · Bengaluru
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground text-balance leading-tight">
              Coordinated bay execution from arrival to final inspection
            </h2>
            <p className="text-sm leading-relaxed text-muted max-w-[54ch]">
              One sign-in routes technicians to their mobile bay queue and
              supervisors to live dispatch, schedules, and payment tracking.
            </p>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
              <div className="flex items-center gap-2.5 text-brand">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-foreground">
                  Staff Field Portal
                </h3>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-muted">
                Mobile-first bay queue with Before &amp; After photo capture and
                1-tap wash stage updates.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
              <div className="flex items-center gap-2.5 text-accent">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft">
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-foreground">
                  Admin Console
                </h3>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-muted">
                Assign specialists, manage bay capacity &amp; shift windows,
                audit photos, and record payments.
              </p>
            </div>
          </div>
        </div>

        <div className="mx-auto mt-8 w-full max-w-lg rounded-xl border border-border bg-surface-muted/75 px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Clock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              Mon–Sat · 09:30 AM – 06:30 PM IST
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ShieldCheck
                className="h-3.5 w-3.5 text-accent"
                aria-hidden="true"
              />
              Waterless bay protocol
            </span>
          </div>
        </div>
      </section>

      {/* Right Focused Sign-in Panel */}
      <section
        aria-label="Sign in"
        className="order-1 lg:order-2 flex flex-col justify-center px-4 py-10 sm:px-8 lg:px-14"
      >
        <div className="mx-auto w-full max-w-md">
          {/* Compact mobile brand header */}
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-card">
              <ParkShineMark />
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-foreground">
                ParkShine Operations
              </p>
              <p className="text-xs font-medium text-muted">
                BHIVE Brigade · Staff &amp; Admin
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-6 shadow-elevated sm:p-8">
            <div className="mb-6">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Sign in
              </h1>
              <p className="mt-1 text-sm text-muted">
                Enter your ParkShine work credentials to continue.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-sm font-semibold text-foreground"
                >
                  Work Email
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-light"
                    aria-hidden="true"
                  />
                  <input
                    id="email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@parkshine.in"
                    className="w-full rounded-xl border border-border bg-surface py-2.5 pl-10 pr-3.5 text-base text-foreground placeholder:text-muted-light transition-colors duration-150 focus:border-brand focus:outline-none sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-sm font-semibold text-foreground"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-light"
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-border bg-surface py-2.5 pl-10 pr-11 text-base text-foreground placeholder:text-muted-light transition-colors duration-150 focus:border-brand focus:outline-none sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted-light transition-colors duration-150 hover:bg-surface-muted hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-brand-foreground shadow-card transition-all duration-150 hover:bg-brand-hover active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Signing in...
                  </>
                ) : (
                  "Sign in to portal"
                )}
              </button>
            </form>
          </div>

          <div className="mt-6 flex items-center justify-between text-xs text-muted">
            <span>Need a car wash instead?</span>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 font-semibold text-brand transition-colors hover:text-brand-hover underline-offset-4 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Customer booking
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
