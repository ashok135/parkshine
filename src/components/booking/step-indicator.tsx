"use client";

import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { BOOKING_STEPS } from "./types";

interface StepIndicatorProps {
  currentStep: number;
  onSelectStep?: (stepId: number) => void;
}

export function StepIndicator({
  currentStep,
  onSelectStep,
}: StepIndicatorProps) {
  const clampedStep = Math.min(currentStep, BOOKING_STEPS.length);
  const activeStep = BOOKING_STEPS.find((s) => s.id === clampedStep);
  const progressPercent = Math.min(
    100,
    Math.round((clampedStep / BOOKING_STEPS.length) * 100)
  );
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [currentStep]);

  const canNavigateBack = currentStep <= BOOKING_STEPS.length;

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center rounded-lg bg-brand-soft px-2.5 py-1 text-xs font-bold text-brand tabular-nums">
            Step {clampedStep} of {BOOKING_STEPS.length}
          </span>
          <h1 className="text-base font-bold tracking-tight text-foreground sm:text-lg">
            {activeStep?.label}
          </h1>
        </div>
        <span className="rounded-full border border-border bg-surface-muted px-2.5 py-1 font-mono text-xs font-bold text-foreground tabular-nums">
          {progressPercent}%
        </span>
      </div>

      {/* Progress bar */}
      <div
        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-muted"
        role="progressbar"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Booking progress: ${progressPercent}%`}
      >
        <div
          className="h-full rounded-full bg-brand transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Responsive step pills (scrollable on mobile with active step centered) */}
      <div className="mt-3.5 flex items-center gap-1.5 overflow-x-auto pb-1 sm:justify-between">
        {BOOKING_STEPS.map((step) => {
          const isCompleted = step.id < currentStep;
          const isCurrent = step.id === currentStep;
          const isClickable = Boolean(
            onSelectStep && canNavigateBack && isCompleted
          );

          const pillContent = (
            <>
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums transition-colors ${
                  isCompleted
                    ? "bg-success text-white"
                    : isCurrent
                      ? "bg-brand text-brand-foreground"
                      : "bg-surface-muted text-muted-light"
                }`}
              >
                {isCompleted ? (
                  <Check className="h-3 w-3" aria-hidden="true" />
                ) : (
                  step.id
                )}
              </span>
              <span
                className={`text-[11px] whitespace-nowrap ${
                  isCurrent
                    ? "font-bold text-brand"
                    : isCompleted
                      ? "font-semibold text-foreground"
                      : "font-medium text-muted-light"
                }`}
              >
                {step.label}
              </span>
            </>
          );

          return (
            <div
              key={step.id}
              ref={isCurrent ? activeItemRef : null}
              className="shrink-0"
            >
              {isClickable ? (
                <button
                  type="button"
                  onClick={() => onSelectStep?.(step.id)}
                  title={`Go back to ${step.label}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 transition-all duration-150 hover:border-brand/40 hover:bg-brand-soft/40 active:scale-[0.985]"
                >
                  {pillContent}
                </button>
              ) : (
                <div
                  aria-current={isCurrent ? "step" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                    isCurrent
                      ? "border-brand/30 bg-brand-soft/60"
                      : "border-transparent bg-transparent"
                  }`}
                >
                  {pillContent}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
