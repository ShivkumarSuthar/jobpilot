"use client";

import { Brain, Check, ChevronDown, Download, Filter, Flag, Loader2, Pencil, Rocket } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { AppConfig, Limits, RunState } from "@/lib/types";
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
  config,
  onConfigSaved,
}: {
  onFinished?: () => void;
  aiReady: boolean;
  limits?: Limits;
  config?: AppConfig | null;
  onConfigSaved?: () => void;
}) {
  const limitHit = !!limits?.applies && limits.runs_today >= limits.run_limit;
  const aiOk = aiReady && !limitHit;
  const [state, setState] = useState<RunState | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [editingSearch, setEditingSearch] = useState(false);
  const [kwInput, setKwInput] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [remoteInput, setRemoteInput] = useState(true);
  const [savingSearch, setSavingSearch] = useState(false);
  const wasRunning = useRef(false);
  const toast = useToast();

  function openSearchEditor() {
    if (!config) return;
    setKwInput(config.search.keywords.join(", "));
    setCityInput(config.search.locations.join(", "));
    setRemoteInput(config.search.remote_ok);
    setEditingSearch(true);
  }

  async function saveQuickSearch() {
    const parse = (s: string) =>
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    const keywords = parse(kwInput);
    const locations = parse(cityInput);
    if (keywords.length === 0) {
      toast("Enter at least one keyword", "error");
      return;
    }
    setSavingSearch(true);
    try {
      const fresh = await api.config();
      await api.saveConfig({
        ...fresh,
        search: { ...fresh.search, keywords, locations, remote_ok: remoteInput },
      });
      setEditingSearch(false);
      toast("Search filters updated");
      onConfigSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save search", "error");
    } finally {
      setSavingSearch(false);
    }
  }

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
  const [expanded, setExpanded] = useState(false);
  const showDetails = running || expanded || !!error || !!state?.error || (!!r && r.errors.length > 0);

  return (
    <section className="card relative overflow-hidden">
      <div className="relative flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6">
        <div className="flex items-center gap-3.5">
          <div className="gradient-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow-md shadow-neutral-500/20">
            <Rocket className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight sm:text-lg">Find matching jobs</h2>
            <p className="text-xs text-muted sm:text-sm">
              {running
                ? "Searching boards, filtering, and ranking matches..."
                : r
                  ? `Last run: ${r.new_jobs} new · ${r.top_matches} good matches · ${r.cost_tracked === false
                    ? "cost n/a"
                    : r.scored === 0 && r.cost_usd === 0
                      ? "free (no AI)"
                      : `$${r.cost_usd.toFixed(3)}`
                  }`
                  : "Searches job boards, filters for free, then AI ranks the best fits."}
            </p>
            {(state?.trigger === "auto" && state.started_at) || limits?.applies ? (
              <p className="mt-0.5 text-xs text-muted">
                {state?.trigger === "auto" && state.started_at && (
                  <span className="mr-2 font-medium text-accent">
                    {state.running ? "Daily search running..." : `Auto-ran at ${state.started_at.slice(11, 16)}`}
                  </span>
                )}
                {limits?.applies && (
                  <span>
                    AI runs today: {limits.runs_today}/{limits.run_limit}
                    {limitHit && " (limit reached — free search still works)"}
                  </span>
                )}
              </p>
            ) : null}
            {config && !editingSearch && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span className="rounded-md bg-surface-2 px-2 py-0.5 text-foreground/80">
                  {config.search.keywords.slice(0, 3).join(", ") || "No keywords"}
                </span>
                {config.search.locations.length > 0 && (
                  <span className="rounded-md bg-surface-2 px-2 py-0.5 text-foreground/80">
                    {config.search.locations.slice(0, 3).join(", ")}
                  </span>
                )}
                {config.search.remote_ok && <span className="rounded-md bg-surface-2 px-2 py-0.5">Remote</span>}
                <button
                  type="button"
                  onClick={openSearchEditor}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-accent-soft"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <label
            className={`flex items-center gap-2 text-sm ${aiOk ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}
            title={aiOk ? "" : limitHit ? "Daily AI limit reached" : "Add your AI key in Settings to enable AI"}
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${useAi && aiOk ? "gradient-accent" : "bg-border"
                }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-surface shadow transition ${useAi && aiOk ? "translate-x-[18px]" : "translate-x-0.5"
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
          <Button variant="primary" size="md" onClick={start} loading={running}>
            {running ? "Running..." : "Find jobs now"}
          </Button>
          {!running && (r || (state && state.log.length > 0)) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              Details
              <ChevronDown className={`h-3.5 w-3.5 transition ${showDetails ? "rotate-180" : ""}`} />
            </button>
          )}
        </div>
      </div>

      {editingSearch && (
        <div className="grid gap-3 border-t border-border bg-surface-2/40 px-5 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:px-6">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Roles / keywords</span>
            <input
              value={kwInput}
              onChange={(e) => setKwInput(e.target.value)}
              placeholder="react developer, full stack"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Cities</span>
            <input
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="Bangalore, Pune"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-2 text-xs">
              <input
                type="checkbox"
                checked={remoteInput}
                onChange={(e) => setRemoteInput(e.target.checked)}
                className="accent-current"
              />
              Remote
            </label>
            <Button size="sm" variant="primary" loading={savingSearch} onClick={saveQuickSearch}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditingSearch(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {showDetails && (
        <>
          {/* stepper */}
          <ol className="relative grid grid-cols-2 gap-3 border-t border-border px-6 py-4 sm:grid-cols-4">
            {STEPS.map((s, i) => {
              const skipped = aiSkipped && s.key === "AI scoring";
              const done = step > i && !skipped;
              const active = running && step === i;
              const Icon = s.icon;
              return (
                <li key={s.key} className="flex items-center gap-3">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${done
                      ? "bg-neutral-500/15 text-neutral-600 dark:text-neutral-400"
                      : active
                        ? "bg-accent-soft text-accent ring-2 ring-accent/40"
                        : "bg-surface-2 text-muted"
                      }`}
                  >
                    {done ? <Check className="h-4 w-4" /> : active ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-xs font-medium sm:text-sm ${done || active ? "" : "text-muted"}`}>{s.label}</span>
                    <span className="block truncate text-[11px] text-muted">{skipped ? "Skipped" : s.hint}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          {(error || state?.error || r || (state && state.log.length > 0)) && (
            <div className="space-y-4 border-t border-border px-6 py-4">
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
        </>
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
