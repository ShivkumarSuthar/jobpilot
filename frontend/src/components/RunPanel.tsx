"use client";

import { CheckCircle2, Circle, Globe, Loader2, MapPin, Pencil, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, MSG } from "@/lib/api";
import { todayKey } from "@/lib/freshness";
import { usePoll } from "@/lib/usePoll";
import type { AppConfig, RunState } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, ErrorBox } from "./ui";

const POLL_MS = 2000;

/* The run's own error is the raw exception text (the admin sees it in Admin -> Errors). Users get the calm words,
   except the one message the server writes for them (a restart stopped the search). */
const RESTART_MSG_START = "The search stopped because our server restarted";
function runFailedMessage(err: string): string {
  return err.startsWith(RESTART_MSG_START) ? err : MSG.busy;
}

type Step = { label: string; detail: string; state: "done" | "now" | "next" };

/** What the search has done, is doing and will do, in its own numbers. Only the first search scores with AI. */
function searchSteps(state: RunState): Step[] {
  const l = state.live ?? {};
  const order = ["search", "filter", "score", "done"];
  const at = Math.max(0, order.indexOf(l.phase ?? "search"));
  const as = (i: number): Step["state"] => (at > i ? "done" : at === i ? "now" : "next");
  const steps: Step[] = [
    {
      label: "Search job boards and company pages",
      detail: l.found != null ? `${l.found} recent jobs found` : l.searches ? `${l.searched ?? 0} of ${l.searches} searches done` : "Starting",
      state: as(0),
    },
    {
      label: "Keep the ones that fit you",
      detail: l.fit != null ? `${l.fit} fit your role, city and experience` : "Role, city and experience",
      state: as(1),
    },
  ];
  if (state.trigger === "first")
    steps.push({
      label: "AI scores your best matches",
      detail:
        at === 2 && l.now
          ? `${(l.scored ?? 0) + 1} of ${l.to_score}: ${l.now.title}, ${l.now.company}`
          : at > 2
            ? `${l.scored ?? 0} jobs scored`
            : "Your resume against each job",
      state: as(2),
    });
  return steps;
}

export function RunPanel({
  onFinished,
  aiReady,
  config,
  onConfigSaved,
  runStartedAt,
}: {
  /** After a search ends; `result` is set when it finished without an error. */
  onFinished?: (result: RunState["result"] | null) => void;
  aiReady: boolean;
  config?: AppConfig | null;
  onConfigSaved?: () => void;
  /** Set (to Date.now()) when the parent started a search itself: the panel then follows that run until it ends. */
  runStartedAt?: number | null;
}) {
  // Searches are free and run no AI, except the first one after setup, which scores the 10 best jobs.
  void aiReady;
  const [state, setState] = useState<RunState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingSearch, setEditingSearch] = useState(false);
  const [kwInput, setKwInput] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [remoteInput, setRemoteInput] = useState(true);
  const [savingSearch, setSavingSearch] = useState(false);
  const wasRunning = useRef(false);
  // Kept in a ref so a parent passing a new function each render doesn't re-fetch the run status every time.
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);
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
        onFinishedRef.current?.(s.error ? null : (s.result ?? null));
        if (s.error) toast(runFailedMessage(s.error), "error");
        else if (s.result)
          toast(
            s.trigger === "first" && s.result.scored
              ? `Your list is ready: ${s.result.new_jobs} jobs, the best ${s.result.scored} scored and sorted`
              : `Done: ${s.result.new_jobs} new ${s.result.new_jobs === 1 ? "job" : "jobs"} this run`,
          );
      }
      wasRunning.current = s.running;
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load run status");
      return false;
    }
  }, [toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The parent started a run (dashboard "Find jobs now"): follow it, so the steps show and onFinished fires when it ends.
  useEffect(() => {
    if (!runStartedAt) return;
    wasRunning.current = true;
    void refresh();
  }, [runStartedAt, refresh]);

  usePoll(refresh, !!state?.running, POLL_MS);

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
  const ranked = state?.live?.ranked ?? [];
  const r = state?.result;
  /* Board errors are raw exception text (the admin has them in Admin -> Errors). Users only hear that some boards
     didn't answer, and only when the run still found jobs; a failed run was already a popup when it ended. */
  const someBoardsFailed = !running && !state?.error && !!r && r.errors.length > 0 && r.fetched > 0;
  const lastRunFailed = !running && !!state?.error;
  const kw = config?.search.keywords ?? [];
  const cities = config?.search.locations ?? [];
  const lastRun = state?.finished_at || state?.started_at;

  // what is searched, as chips (click one to edit); at most a few, then "+N"
  const chips: string[] = [...kw.slice(0, 3), ...(kw.length > 3 ? [`+${kw.length - 3}`] : [])];
  const places: string[] = [
    ...(cities.length ? cities.slice(0, 2) : ["Anywhere"]),
    ...(cities.length > 2 ? [`+${cities.length - 2}`] : []),
    ...(config?.search.remote_ok ? ["Remote"] : []),
  ];

  return (
    <section className="card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight">{running ? "Finding your jobs" : "Daily search"}</h2>
          <p className="text-xs text-muted">
            {running ? "This usually takes 2 to 3 minutes. You can keep using the page." : "Runs every morning · free"}
          </p>
        </div>
        {!editingSearch &&
          (kw.length ? (
            <Button size="sm" variant="secondary" onClick={start} loading={running} className="shrink-0">
              {!running && <RefreshCw className="h-3.5 w-3.5" />}
              {running ? "Searching..." : "Run now"}
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={openSearchEditor} className="shrink-0">
              <Plus className="h-3.5 w-3.5" /> Add roles
            </Button>
          ))}
      </div>

      {!editingSearch && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {kw.length === 0 ? (
              <span className="text-sm text-muted">Tell us the roles you want and we&apos;ll search job boards for them every morning.</span>
            ) : (
              <>
                {chips.map((c) => (
                  <SearchChip key={`k${c}`} onClick={openSearchEditor} strong>
                    {c}
                  </SearchChip>
                ))}
                <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
                {places.map((c) => (
                  <SearchChip key={`p${c}`} onClick={openSearchEditor}>
                    {c === "Remote" ? <Globe className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
                    {c}
                  </SearchChip>
                ))}
                {config && (
                  <button
                    type="button"
                    onClick={openSearchEditor}
                    className="focus-ring ml-1 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted hover:text-foreground"
                  >
                    <Pencil className="h-3 w-3" /> Edit
                  </button>
                )}
              </>
            )}
          </div>

          {!running && kw.length > 0 && (
            <p className="mt-3 text-xs text-muted">
              {lastRun ? (
                <>
                  Last run {runWhen(lastRun)}
                  {r && (
                    <>
                      {" · "}
                      <b className="font-semibold text-foreground">{r.new_jobs} new</b>
                    </>
                  )}
                </>
              ) : (
                "Hasn't run yet"
              )}
            </p>
          )}
        </>
      )}

      {editingSearch ? (
        <div className="mt-4 grid gap-3">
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
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={remoteInput} onChange={(e) => setRemoteInput(e.target.checked)} className="accent-current" />
            Include remote jobs
          </label>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" loading={savingSearch} onClick={saveQuickSearch}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditingSearch(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {running && state && (
        <div className="mt-4">
          <ol className="grid gap-3" aria-live="polite">
            {searchSteps(state).map((st) => (
              <li key={st.label} className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center" aria-hidden="true">
                  {st.state === "done" ? (
                    <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />
                  ) : st.state === "now" ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                  ) : (
                    <Circle className="h-5 w-5 text-[var(--border-strong)]" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className={`block text-sm font-semibold ${st.state === "next" ? "text-muted" : ""}`}>{st.label}</span>
                  <span className="block break-words text-xs text-muted">{st.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          {ranked.length > 0 && (
            <ol className="mt-4 divide-y divide-border border-t border-border" aria-label="Scored so far, best first">
              {ranked.map((j) => (
                <li key={j.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{j.title}</span>
                    <span className="block truncate text-xs text-muted">{[j.company, j.location].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-sm font-bold tabular-nums">{j.score}%</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {someBoardsFailed && (
        <p className="mt-2 text-xs text-muted">
          Some job boards didn&apos;t answer this time; you&apos;ll get their jobs in the next search.
        </p>
      )}
      {lastRunFailed && !editingSearch && (
        <p className="mt-2 text-xs text-muted">The last search didn&apos;t finish. Press Run now to try again.</p>
      )}

      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}

    </section>
  );
}

function SearchChip({ children, onClick, strong = false }: { children: React.ReactNode; onClick: () => void; strong?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Edit your search"
      className={`focus-ring inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[13px] transition hover:border-foreground/40 ${
        strong ? "border-border bg-surface-2 font-medium text-foreground" : "border-border text-muted"
      }`}
    >
      {children}
    </button>
  );
}

/** "today, 2:59 pm" / "yesterday, 9:10 am" / "2 Dec, 2:59 pm" */
function runWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const day = iso.slice(0, 10);
  if (day === todayKey()) return `today, ${time}`;
  if (day === todayKey(new Date(Date.now() - 86_400_000))) return `yesterday, ${time}`;
  return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${time}`;
}
