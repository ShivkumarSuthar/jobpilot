"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

export interface LiveProgressProps {
  active: boolean;
  title: string;
  steps: readonly string[];
  /** Pass a 0-based index when caller tracks multi-step API calls; omit to auto-advance across steps. */
  currentStep?: number;
  /** Interval per step in milliseconds when currentStep is omitted. Defaults to 2500ms. */
  intervalMs?: number;
  compact?: boolean;
  className?: string;
}

export function LiveProgress(props: LiveProgressProps) {
  if (!props.active || props.steps.length === 0) return null;
  return <LiveProgressInner {...props} />;
}

function LiveProgressInner({
  title,
  steps,
  currentStep,
  intervalMs = 2500,
  compact = false,
  className = "",
}: LiveProgressProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setElapsedMs((ms) => ms + 250);
    }, 250);
    return () => clearInterval(id);
  }, []);

  const total = steps.length;
  const maxIdx = total - 1;
  const controlled = currentStep !== undefined;
  const activeIdx = controlled
    ? Math.min(Math.max(0, currentStep), maxIdx)
    : Math.min(Math.floor(elapsedMs / intervalMs), maxIdx);

  const stepProgress = controlled
    ? Math.min(0.85, (elapsedMs % Math.max(intervalMs, 1500)) / Math.max(intervalMs * 2, 3000))
    : Math.min(0.92, (elapsedMs - activeIdx * intervalMs) / Math.max(intervalMs * 1.6, 2400));

  const rawPct = Math.round(((activeIdx + Math.max(0.18, stepProgress)) / total) * 92);
  const pct = Math.min(94, Math.max(12, rawPct));
  const secs = Math.floor(elapsedMs / 1000);
  const currentLabel = steps[activeIdx] ?? title;

  if (compact) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`rounded-[12px] border border-accent/25 bg-accent-soft/25 px-3 py-2.5 text-xs ${className}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 font-medium text-foreground">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
            <span className="truncate">{currentLabel}</span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-muted">{secs}s</span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-accent transition-all duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted">
          <span className="truncate">{title}</span>
          <span className="shrink-0 font-mono">
            Step {activeIdx + 1}/{total}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-[12px] border border-accent/25 bg-accent-soft/25 p-3.5 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent">
            <Loader2 className="h-4 w-4 animate-spin" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">{title}</p>
            <p className="truncate text-xs text-muted">{currentLabel}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-muted">
          {secs}s
        </span>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-accent transition-all duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
        {steps.map((step, i) => {
          const done = i < activeIdx;
          const active = i === activeIdx;
          return (
            <li
              key={step}
              className={`inline-flex items-center gap-1.5 text-[11px] ${
                done
                  ? "text-foreground"
                  : active
                    ? "font-medium text-accent"
                    : "text-muted"
              }`}
            >
              {done ? (
                <CheckCircle2 className="h-3 w-3 shrink-0 text-accent" />
              ) : active ? (
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-accent" />
              ) : (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-border" />
              )}
              <span>{step}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
