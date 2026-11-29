"use client";

import { ChevronDown, Download, Filter, Flag, ListOrdered, Pencil, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { todayKey } from "@/lib/freshness";
import type { AppConfig, RunState } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

const POLL_MS = 1200;

const STEPS = [
  { key: "Fetching", label: "Search boards", hint: "Scanning job boards", icon: Download },
  { key: "Filtering", label: "Smart filter", hint: "Matching your filters", icon: Filter },
  { key: "passed the filter", label: "Rank by skills", hint: "Best matches first", icon: ListOrdered },
  { key: "Done", label: "Ready", hint: "Review results", icon: Flag },
];

function currentStep(state: RunState | null): number {
  if (!state || state.log.length === 0) return -1;
  let step = 0;
  for (const line of state.log) {
    STEPS.forEach((s, i) => {
      if (line.includes(s.key) && i > step) step = i;
    });
  }
  return step;
}

export function RunPanel({
  onFinished,
  aiReady,
  config,
  onConfigSaved,
}: {
  onFinished?: () => void;
  aiReady: boolean;
  config?: AppConfig | null;
  onConfigSaved?: () => void;
}) {
  // Searches are free and never run AI: a job gets its AI match score when the user asks for it on the job.
  void aiReady;
  const [state, setState] = useState<RunState | null>(null);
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
        if (s.error) toast(s.error || "Run failed", "error");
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
      const s = await api.startRun(false);
      wasRunning.current = true;
      setState(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start");
    }
  }

  const running = !!state?.running;
  const step = running ? Math.max(0, currentStep(state)) : -1;
  const r = state?.result;
  const [expanded, setExpanded] = useState(false);
  const problem = error || state?.error || (r && r.errors.length > 0 ? (r.errors.length === 1 ? r.errors[0] : `${r.errors.length} job boards had problems. First: ${r.errors[0]}`) : null);
  const kw = config?.search.keywords ?? [];
  const cities = config?.search.locations ?? [];
  const lastRun = state?.finished_at || state?.started_at;
  const when = lastRun
    ? `${lastRun.slice(0, 10) === todayKey() ? "Today" : new Date(lastRun).toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${lastRun.slice(11, 16)}`
    : null;

  return (
    <section className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
            <Search className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">
              Job search <span className="text-xs font-normal text-muted">· every morning · free</span>
            </p>
            {!editingSearch && (
              <p className="truncate text-sm text-muted">
                <span className="text-foreground">{kw.length ? kw.slice(0, 3).join(", ") : "No roles yet"}</span>
                {" · "}
                {[cities.slice(0, 3).join(", ") || "Anywhere", config?.search.remote_ok ? "Remote" : ""].filter(Boolean).join(", ")}
                {when && !running ? ` · last ${when}${state?.trigger === "auto" ? " (daily)" : ""}${r ? `: ${r.new_jobs} new` : ""}` : ""}
              </p>
            )}
          </div>
        </div>
        {!editingSearch && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {config && (
              <Button size="sm" variant="ghost" onClick={openSearchEditor}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            )}
            <Button variant="primary" className="flex-1 sm:flex-none" onClick={kw.length ? start : openSearchEditor} loading={running}>
              {running ? "Searching..." : kw.length ? "Find jobs now" : "Add roles"}
            </Button>
          </div>
        )}
      </div>

      {editingSearch ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Roles (comma separated)</span>
            <input
              value={kwInput}
              onChange={(e) => setKwInput(e.target.value)}
              placeholder="react developer, full stack"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Cities (empty = anywhere)</span>
            <input
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="Bangalore, Pune"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface px-3 text-sm"
            />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm sm:col-span-3">
            <input type="checkbox" checked={remoteInput} onChange={(e) => setRemoteInput(e.target.checked)} className="accent-current" />
            Include remote jobs
          </label>
          <div className="flex gap-2 sm:col-start-3 sm:row-start-1">
            <Button size="sm" variant="primary" loading={savingSearch} onClick={saveQuickSearch}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditingSearch(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {running && (
        <div className="mt-4" aria-live="polite">
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="font-medium">
              Step {step + 1} of {STEPS.length}: {STEPS[step].label}
            </span>
            <span className="text-muted">{STEPS[step].hint}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>
        </div>
      )}

      {problem && (
        <div className="mt-3">
          <ErrorBox message={problem} popup={!!error} />
        </div>
      )}

      {!running && (r || (state && state.log.length > 0)) && (
        <div className="mt-3 border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition ${expanded ? "rotate-180" : ""}`} />
            {expanded ? "Hide details" : "Details of the last search"}
          </button>
          {expanded && (
            <div className="mt-3 space-y-3">
              {r && (
                <div className="grid grid-cols-2 gap-2">
                  <Metric label="Found" value={r.fetched} />
                  <Metric label="Fit your filters" value={r.passed_filter} />
                  <Metric label="New for you" value={r.new_jobs} />
                  <Metric label="Good matches" value={r.top_matches} />
                </div>
              )}
              {state && state.log.length > 0 && (
                <div>
                  <button
                    onClick={() => setShowLog((v) => !v)}
                    className="text-xs font-medium text-muted underline hover:text-foreground"
                  >
                    {showLog ? "Hide" : "Show"} activity log
                  </button>
                  {showLog && (
                    <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[11px] leading-relaxed text-muted">
                      {state.log.join("\n")}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="mt-0.5 text-base font-semibold tabular-nums">{value}</div>
    </div>
  );
}
