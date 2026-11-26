"use client";

import { Brain, Check, ChevronDown, Download, Filter, Flag, Loader2, Rocket } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Limits, RunState } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

const POLL_MS = 1200;

const STEPS = [
  { key: "Fetching", label: "Fetch jobs", hint: "Free job APIs", icon: Download },
  { key: "Filtering", label: "Smart filter", hint: "Free, no AI", icon: Filter },
  { key: "AI scoring", label: "AI scoring", hint: "Top matches only", icon: Brain },
  { key: "Done", label: "Ready", hint: "Review results", icon: Flag },
];

function currentStep(state: RunState | null): number {
  if (!state || state.log.length === 0) return -1;
  let step = 0;
  for (const line of state.log) {
    STEPS.forEach((s, i) => {
      if (line.includes(s.key) && i > step) step = i;
    });
    if (line.includes("Nothing new to score")) step = Math.max(step, 2);
  }
  return step;
}

export function RunPanel({
  onFinished,
  aiReady,
  limits,
}: {
  onFinished?: () => void;
  aiReady: boolean;
  limits?: Limits;
}) {
  const limitHit = !!limits?.applies && limits.runs_today >= limits.run_limit;
  const aiOk = aiReady && !limitHit;
  const [state, setState] = useState<RunState | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const wasRunning = useRef(false);
  const toast = useToast();

  const refresh = useCallback(async () => {
    try {
      const s = await api.runStatus();
      setState(s);
      if (wasRunning.current && !s.running) {
        onFinished?.();
        if (s.error) toast("Run failed", "error");
        else if (s.result)
          toast(
            `Done: ${s.result.new_jobs} new jobs this run, ${s.result.top_matches} good matches waiting for review`,
          );
      }
      wasRunning.current = s.running;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load run status");
    }
  }, [onFinished, toast]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!state?.running) return;
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [state?.running, refresh]);

  async function start() {
    setError(null);
    try {
      const s = await api.startRun(useAi && aiOk);
      wasRunning.current = true;
      setState(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start");
    }
  }

  const running = !!state?.running;
  const step = running ? currentStep(state) : state?.result ? STEPS.length : -1;
  const r = state?.result;
  // After a run without AI, the AI step was skipped, not done.
  const aiSkipped = !running && !!r && r.scored === 0 && r.billing === "none";

  return (
    <section className="card relative overflow-hidden">
      <div className="gradient-accent pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full opacity-[0.12] blur-3xl" />

      <div className="relative flex flex-wrap items-center justify-between gap-5 p-6">
        <div className="flex items-center gap-4">
          <div className="gradient-accent flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg shadow-indigo-500/30">
            <Rocket className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Run your job agent</h2>
            <p className="text-sm text-muted">Searches job boards, filters for free, then AI ranks the best fits.</p>
            {state?.trigger === "auto" && state.started_at && (
              <p className="mt-1 text-xs font-medium text-accent">
                {state.running ? "Your daily search is running now..." : `Searched automatically at ${state.started_at.slice(11, 16)}`}
              </p>
            )}
            {limits?.applies && (
              <p className={`mt-1 text-xs font-medium ${limits.runs_today >= limits.run_limit ? "text-amber-600 dark:text-amber-400" : "text-muted"}`}>
                AI runs today: {limits.runs_today} / {limits.run_limit}
                {limits.runs_today >= limits.run_limit && " — limit reached, runs without AI still work"}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label
            className={`flex items-center gap-2.5 text-sm ${aiOk ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}
            title={aiOk ? "" : limitHit ? "Daily AI limit reached" : "Add your AI key in Settings to enable AI"}
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                useAi && aiOk ? "gradient-accent" : "bg-border"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                  useAi && aiOk ? "translate-x-[18px]" : "translate-x-0.5"
                }`}
              />
            </span>
            <input
              type="checkbox"
              className="sr-only"
              checked={useAi && aiOk}
              disabled={running || !aiOk}
              onChange={(e) => setUseAi(e.target.checked)}
            />
            AI scoring
          </label>
          <Button variant="primary" size="lg" onClick={start} loading={running}>
            {running ? "Agent running..." : "Find jobs now"}
          </Button>
        </div>
      </div>

      {/* stepper */}
      <ol className="relative grid grid-cols-2 gap-3 border-t border-border px-6 py-5 sm:grid-cols-4">
        {STEPS.map((s, i) => {
          const skipped = aiSkipped && s.key === "AI scoring";
          const done = step > i && !skipped;
          const active = running && step === i;
          const Icon = s.icon;
          return (
            <li key={s.key} className="flex items-center gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  done
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : active
                      ? "bg-accent-soft text-accent ring-2 ring-accent/40"
                      : "bg-surface-2 text-muted"
                }`}
              >
                {done ? <Check className="h-4 w-4" /> : active ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
              </span>
              <span className="min-w-0">
                <span className={`block text-sm font-medium ${done || active ? "" : "text-muted"}`}>{s.label}</span>
                <span className="block truncate text-xs text-muted">{skipped ? "Skipped this run" : s.hint}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {(error || state?.error || r || (state && state.log.length > 0)) && (
        <div className="space-y-4 border-t border-border px-6 py-5">
          <ErrorBox message={error || state?.error || null} />

          {r && !running && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Metric label="Jobs found" value={r.fetched} />
              <Metric label="Passed filter" value={r.passed_filter} />
              <Metric label="New jobs" value={r.new_jobs} />
              <Metric label="AI scored" value={r.scored} />
              <Metric
                label="Run cost"
                value={
                  r.cost_tracked === false
                    ? "Not tracked"
                    : r.scored === 0 && r.cost_usd === 0
                      ? "$0 (no AI)"
                      : `$${r.cost_usd.toFixed(3)}`
                }
                accent
              />
            </div>
          )}
          {r && !running && r.filtered_out && Object.keys(r.filtered_out).length > 0 && (
            <p className="text-xs leading-relaxed text-muted">
              <span className="font-medium text-foreground">Filtered out for free: </span>
              {Object.entries(r.filtered_out)
                .sort((a, b) => b[1] - a[1])
                .map(([why, n]) => `${n.toLocaleString()} ${why}`)
                .join(" · ")}
            </p>
          )}
          {r && r.errors.length > 0 && (
            <ErrorBox
              message={
                r.errors.length === 1 ? r.errors[0] : `${r.errors.length} problems. First one: ${r.errors[0]}`
              }
            />
          )}

          {state && state.log.length > 0 && (
            <div>
              <button
                onClick={() => setShowLog((v) => !v)}
                className="flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition ${showLog || running ? "rotate-180" : ""}`} />
                {showLog || running ? "Hide" : "Show"} activity log
              </button>
              {(showLog || running) && (
                <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[11px] leading-relaxed text-muted">
                  {state.log.join("\n")}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Metric({ label, value, accent }: { label: string; value: string | number; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
      <div className="text-[11px] font-medium text-muted uppercase">{label}</div>
      <div className={`mt-0.5 text-lg font-semibold tabular-nums ${accent ? "text-gradient" : ""}`}>{value}</div>
    </div>
  );
}
