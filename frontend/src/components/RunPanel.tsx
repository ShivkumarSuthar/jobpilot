"use client";

import { ArrowRight, Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, COINS_EVENT, MSG } from "@/lib/api";
import { fromJob, useStartJobs } from "@/lib/startJobs";
import { usePoll } from "@/lib/usePoll";
import type { AppConfig, Job, RunLive, RunState, StartList } from "@/lib/types";
import { AsyncButton } from "./AsyncButton";
import { useToast } from "./Toast";

const POLL_MS = 2000;
const EMPTY_ROWS = 7; // rows the list keeps free while the first search runs

/* The run's own error is the raw exception text (the admin sees it in Admin -> Errors). Users get the calm words,
   except the one message the server writes for them (a restart stopped the search). */
const RESTART_MSG_START = "The search stopped because our server restarted";
function runFailedMessage(err: string): string {
  return err.startsWith(RESTART_MSG_START) ? err : MSG.busy;
}

type Step = { label: string; detail: string; state: "done" | "now" | "next" };

const n = (x: number) => x.toLocaleString("en-IN");

/** What the search has done, is doing and will do, in its own numbers. Only the first search scores with AI. */
function searchSteps(live: RunLive, first: boolean): Step[] {
  const order = ["search", "filter", ...(first ? ["score"] : []), "done"];
  const at = Math.max(0, order.indexOf(live.phase ?? "search"));
  const as = (i: number): Step["state"] => (at > i ? "done" : at === i ? "now" : "next");
  const steps: Step[] = [
    {
      label: at > 0 ? "Searched" : "Searching",
      // Jobs found, never "150 of 151 searches": nobody knows what a search is (role x city x job board).
      detail: live.found != null ? `${n(live.found)} recent jobs` : live.seen ? `${n(live.seen)} jobs found so far` : "Asking job boards",
      state: as(0),
    },
    { label: at > 1 ? "Filtered" : "Filtering", detail: live.fit != null ? `${n(live.fit)} fit you` : live.fits ? `${n(live.fits)} fit you so far` : "Role, city, experience", state: as(1) },
  ];
  if (first)
    steps.push({
      label: "AI scoring",
      detail: live.to_score ? `${Math.min((live.scored ?? 0) + (live.now ? 1 : 0), live.to_score)} of ${live.to_score}` : "Your 10 best",
      state: as(2),
    });
  steps.push({ label: "Ready", detail: first ? "Best first" : "New jobs added", state: "next" });
  return steps;
}

/** How full the bar is: the search is most of the wait, then the scores. */
function searchPercent(live: RunLive, first: boolean): number {
  const searchShare = first ? 60 : 90;
  if (live.phase === "done") return 100;
  if (live.phase === "score") return 68 + Math.round((30 * (live.scored ?? 0)) / Math.max(1, live.to_score ?? 1));
  if (live.phase === "filter") return searchShare + 5;
  // Most searches answer in seconds and the last few take a minute, so the count alone would stand still near its end:
  // part of the bar moves with the time that has passed.
  const answered = (live.searched ?? 0) / Math.max(1, live.searches ?? 1);
  const waited = 1 - Math.exp(-(live.elapsed ?? 0) / 60);
  return Math.max(2, Math.round(searchShare * (0.55 * answered + 0.45 * waited)));
}

function timeLeft(live: RunLive): string {
  if (live.phase !== "score") return "Usually takes 2 to 4 minutes";
  const left = (live.to_score ?? 0) - (live.scored ?? 0);
  return left <= 2 ? "Almost done" : `${left} jobs left to score`;
}

/** What is being searched, as plain labels: at most two roles, then the places. */
function SearchLabels({ config }: { config?: AppConfig | null }) {
  const roles = config?.search.keywords ?? [];
  const cities = config?.search.locations ?? [];
  if (!roles.length) return null;
  const places = [...cities.slice(0, 2), ...(cities.length > 2 ? [`+${cities.length - 2}`] : []), ...(config?.search.remote_ok ? ["Remote"] : [])];
  const chip = "max-w-full truncate rounded-full px-3 py-1 text-[13px] font-semibold";
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {roles.slice(0, 2).map((r) => (
        <span key={r} className={`${chip} bg-[var(--accent-soft)] text-[var(--ink)] first-letter:uppercase`}>
          {r}
        </span>
      ))}
      {roles.length > 2 && <span className={`${chip} bg-[var(--accent-soft)] text-[var(--ink)]`}>+{roles.length - 2}</span>}
      <span className={`${chip} bg-[var(--surface-2)] text-[var(--muted)]`}>{places.join(", ") || "Anywhere"}</span>
    </div>
  );
}

export type Row = { id: number; title: string; company: string; location: string | null; score: number | null; skills?: string[]; fresh?: string; from?: string };

/** The button at the end of a row; phones open the job by its title. */
export const ROW_ACTION =
  "focus-ring hidden h-[38px] w-[88px] shrink-0 items-center justify-center rounded-[12px] text-[13px] font-bold sm:inline-flex";

/** One job in a list. `n`: its place, in a ranked list. */
export function JobRow({ n, job, children, onOpen }: { n?: number; job: Row; children?: React.ReactNode; onOpen?: () => void }) {
  const title = <span className="block truncate text-[15px] font-bold text-[var(--ink)]">{job.title}</span>;
  return (
    <li className="flex items-center gap-3 py-3 sm:gap-3.5">
      {n != null && <span className="w-5 shrink-0 text-[13px] font-bold text-[var(--muted)] tabular-nums">{n}</span>}
      <span
        aria-hidden="true"
        className="hidden h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[var(--surface-2)] text-[14px] font-bold text-[var(--ink)] sm:grid"
      >
        {(job.company || job.title).trim().charAt(0).toUpperCase() || "?"}
      </span>
      <span className="min-w-0 flex-1">
        {onOpen ? (
          <button type="button" onClick={onOpen} className="focus-ring block max-w-full rounded text-left hover:underline">
            {title}
          </button>
        ) : (
          title
        )}
        <span className="block truncate text-[13px] text-[var(--muted)]">
          {job.fresh && <span className="mr-1.5 font-semibold text-[var(--success)]">{job.fresh}</span>}
          {[job.company, job.location, job.from ? `from ${job.from}` : (job.skills ?? []).slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
        </span>
      </span>
      {job.score != null ? (
        <span className="shrink-0 text-[20px] leading-none font-semibold tracking-[-0.03em] text-[var(--gdark)] tabular-nums">
          {job.score}
          <span className="text-[13px]">%</span>
        </span>
      ) : (
        <span className="shrink-0 text-[12px] text-[var(--muted)]">{job.from ? "Not checked yet" : "Not scored"}</span>
      )}
      {children}
    </li>
  );
}

/** The running search: its steps, and for the first search the list filling up, best first. */
function SearchProgress({ state, config }: { state: RunState | null; config?: AppConfig | null }) {
  const live = state?.live ?? {};
  const first = state?.trigger === "first";
  const steps = searchSteps(live, first);
  const percent = searchPercent(live, first);
  const ranked = live.ranked ?? [];
  const now = live.phase === "score" ? live.now : null;
  const shown = ranked.length + (now ? 1 : 0);
  // Jobs already found show by name while the rest of the search goes on; empty rows only for what isn't known yet.
  const named = (live.waiting ?? []).slice(0, Math.max(0, EMPTY_ROWS - shown));
  const waiting = Math.max(0, Math.min(EMPTY_ROWS, live.to_score ?? EMPTY_ROWS) - shown - named.length);

  return (
    <section aria-label="Finding your jobs">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          {first ? (
            <h1 className="text-[24px] leading-[1.1] sm:text-[32px]">Finding your jobs</h1>
          ) : (
            <h2 className="text-[16px] font-bold">Finding your jobs</h2>
          )}
          <SearchLabels config={config} />
        </div>
        <p className="text-[13px] text-[var(--muted)]">{timeLeft(live)}</p>
      </div>

      <div className="mt-4 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:px-7 sm:py-5">
        <ol className={`grid grid-cols-2 gap-x-3 gap-y-4 ${steps.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
          {steps.map((st) => (
            <li key={st.label} className="flex items-center gap-2.5 sm:gap-3" aria-current={st.state === "now" ? "step" : undefined}>
              <span
                aria-hidden="true"
                className={`grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full ${
                  st.state === "done"
                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                    : st.state === "next"
                      ? "border-2 border-[var(--line)]"
                      : "text-[var(--green)]"
                }`}
              >
                {st.state === "done" ? (
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                ) : st.state === "now" ? (
                  <Loader2 className="h-[26px] w-[26px] animate-spin" />
                ) : null}
              </span>
              <span className="min-w-0">
                <span className={`block text-[14px] font-bold ${st.state === "next" ? "text-[var(--muted)]" : "text-[var(--ink)]"}`}>
                  {st.label}
                </span>
                <span className="block text-[13px] text-[var(--muted)] tabular-nums">{st.detail}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex items-center gap-3">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]"
            role="progressbar"
            aria-label="Search progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-[var(--green)] transition-[width] duration-700" style={{ width: `${percent}%` }} />
          </div>
          <b className="shrink-0 text-[14px] text-[var(--ink)] tabular-nums">{percent}% done</b>
        </div>
      </div>

      {first && (
        <>
          <ol
            aria-label="Jobs so far"
            className="mt-4 divide-y divide-[var(--line)] rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 sm:px-7"
          >
            {ranked.map((j, i) => (
              <JobRow key={j.id} n={i + 1} job={j} />
            ))}
            {now && (
              <li className="flex items-center gap-3 py-3 sm:gap-3.5">
                <span className="w-5 shrink-0 text-[13px] font-bold text-[var(--muted)] tabular-nums">{ranked.length + 1}</span>
                <span className="hidden h-10 w-10 shrink-0 animate-pulse rounded-[12px] bg-[var(--surface-2)] sm:block" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold text-[var(--ink)]">{now.title}</span>
                  <span className="block truncate text-[13px] text-[var(--green)]">AI is reading this job…</span>
                </span>
              </li>
            )}
            {named.map((j, i) => (
              <li key={`${j.title}-${j.company}`} className="flex items-center gap-3 py-3 sm:gap-3.5">
                <span className="w-5 shrink-0 text-[13px] font-bold text-[var(--muted)] tabular-nums">{shown + i + 1}</span>
                <span
                  aria-hidden="true"
                  className="hidden h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[var(--surface-2)] text-[14px] font-bold text-[var(--muted)] sm:grid"
                >
                  {(j.company || j.title).trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold text-[var(--ink)]">{j.title}</span>
                  <span className="block truncate text-[13px] text-[var(--muted)]">{[j.company, j.location].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 text-[12px] text-[var(--muted)]">{live.phase === "score" ? "Next" : "Found"}</span>
              </li>
            ))}
            {Array.from({ length: waiting }, (_, i) => (
              <li key={`wait-${i}`} aria-hidden="true" className="flex items-center gap-3 py-3 sm:gap-3.5">
                <span className="w-5 shrink-0 text-[13px] font-bold text-[var(--muted)] tabular-nums">
                  {shown + named.length + i + 1}
                </span>
                <span className="hidden h-10 w-10 shrink-0 rounded-[12px] bg-[var(--surface-2)] sm:block" />
                <span className="flex h-10 min-w-0 flex-1 flex-col justify-center gap-2">
                  <span className="block h-3 w-3/5 max-w-[210px] rounded-[8px] bg-[var(--surface-2)]" />
                  <span className="block h-2.5 w-2/5 max-w-[140px] rounded-[8px] bg-[var(--surface-2)]" />
                </span>
                <span className="h-3 w-11 shrink-0 rounded-[8px] bg-[var(--surface-2)]" />
              </li>
            ))}
          </ol>
          <p className="mt-3 text-center text-[13px] text-[var(--muted)]">You can leave this page. The search keeps going.</p>
        </>
      )}
    </section>
  );
}

/** Follows a search that is going until it ends, and shows it. The parent shows this only while one runs. */
export function RunPanel({
  onFinished,
  config,
  runStartedAt,
}: {
  /** After a search ends; null when it stopped with an error (the popup says so). */
  onFinished?: (run: RunState | null) => void;
  config?: AppConfig | null;
  /** Set (to Date.now()) once the search is known to be going: the panel then follows that run until it ends. */
  runStartedAt?: number | null;
}) {
  const [state, setState] = useState<RunState | null>(null);
  const wasRunning = useRef(false);
  // Kept in a ref so a parent passing a new function each render doesn't re-fetch the run status every time.
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);
  const toast = useToast();

  const refresh = useCallback(async () => {
    try {
      const s = await api.runStatus();
      if (wasRunning.current && !s.running) {
        wasRunning.current = false;
        if (s.error) toast(runFailedMessage(s.error), "error");
        // The first search ends on its own page, "24 jobs for you": a message would only cover its Start button.
        else if (s.result && !(s.trigger === "first" && s.result.new_jobs)) toast(`Done: ${s.result.new_jobs} new ${s.result.new_jobs === 1 ? "job" : "jobs"} this run`);
        // Scoring the first jobs was paid for: every balance on screen asks again.
        if (s.trigger === "first") window.dispatchEvent(new Event(COINS_EVENT));
        onFinishedRef.current?.(s.error ? null : s);
      } else {
        wasRunning.current = s.running;
        setState(s);
      }
      return true;
    } catch {
      return false; // one missed check: the last numbers stay on screen and usePoll tries again
    }
  }, [toast]);

  useEffect(() => {
    if (!runStartedAt) return;
    wasRunning.current = true;
    void refresh();
  }, [runStartedAt, refresh]);

  usePoll(refresh, !!runStartedAt, POLL_MS);

  return <SearchProgress state={state} config={config} />;
}

/** The end of the first search: every job in one list, best first, and "Start" goes through them (lib/startJobs.ts). Phones
 *  can't have the extension: there the jobs are looked through as before. */
export function SearchReady({
  jobs,
  starts,
  total,
  config,
  onReview,
  onOpen,
  onNone,
  onClose,
}: {
  /** Best to weakest (backend dashboard "ranked"): shown when `starts` didn't come. */
  jobs: Job[];
  starts: StartList | null;
  /** All jobs waiting to be reviewed, not only the ones shown here. */
  total: number;
  config?: AppConfig | null;
  onReview: () => void;
  onOpen: (id: number) => void;
  /** None of them can be applied to any more. */
  onNone: () => void;
  onClose: () => void;
}) {
  const start = useStartJobs(onNone);
  const [role, setRole] = useState("");
  const roles = starts?.roles ?? [];
  const every: Row[] = starts?.jobs.length ? starts.jobs : jobs.map((j) => ({ ...j, score: j.score ?? null, skills: j.matching?.length ? j.matching : j.skill_matches }));
  const shown = role ? (starts?.jobs ?? []).filter((j) => j.role === role) : every;
  const ids = shown.map((j) => j.id);
  const count = starts?.jobs.length || total;
  return (
    <section aria-label="Your jobs">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[24px] leading-[1.1] sm:text-[32px]">
            {count} {count === 1 ? "job" : "jobs"} for you
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--muted)]">Best match first</p>
        </div>
        <div className="flex w-full gap-2.5 sm:w-auto">
          <button
            type="button"
            onClick={onReview}
            className="focus-ring inline-flex h-[44px] w-full items-center justify-center gap-1.5 rounded-[12px] bg-[var(--green)] px-5 text-[14px] font-bold text-white hover:opacity-95 sm:w-auto lg:hidden"
          >
            Review one by one <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <AsyncButton
            type="button"
            onClick={() => start(ids)}
            className="focus-ring hidden h-[48px] min-w-[136px] items-center justify-center gap-2 rounded-[12px] bg-[var(--green)] px-7 text-[15px] font-bold text-white hover:opacity-95 lg:inline-flex"
          >
            Start
          </AsyncButton>
        </div>
      </div>

      {roles.length > 1 ? (
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Role">
          {[{ role: "", count: every.length }, ...roles].map((r) => (
            <button
              key={r.role || "all"}
              type="button"
              aria-pressed={role === r.role}
              onClick={() => setRole(r.role)}
              className={`focus-ring max-w-full truncate rounded-full border px-3.5 py-1.5 text-[13px] font-semibold first-letter:uppercase ${
                role === r.role ? "border-transparent bg-[var(--ink)] text-[var(--surface)]" : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
              }`}
            >
              {r.role || "All"} {r.count}
            </button>
          ))}
        </div>
      ) : (
        <SearchLabels config={config} />
      )}

      <ol className="mt-4 divide-y divide-[var(--line)] rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 sm:px-7">
        {shown.map((j, i) => (
          <JobRow key={j.id} n={i + 1} job={j} onOpen={() => onOpen(j.id)}>
            <button type="button" onClick={() => onOpen(j.id)} className={`${ROW_ACTION} btn-press lg:hidden`}>
              Review
            </button>
            <AsyncButton
              type="button"
              aria-label={`Start with ${j.title}`}
              onClick={() => start(fromJob(ids, j.id))}
              className="focus-ring btn-press hidden h-[38px] min-w-[88px] shrink-0 items-center justify-center gap-1.5 rounded-[12px] px-3 text-[13px] font-bold lg:inline-flex"
            >
              Start
            </AsyncButton>
          </JobRow>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[14px] font-bold">
        {total > every.length && (
          <Link href="/jobs" className="focus-ring rounded text-[var(--ink)] hover:underline">
            See all {total} jobs
          </Link>
        )}
        <button type="button" onClick={onClose} className="focus-ring rounded text-[var(--ink)] hover:underline">
          Go to dashboard
        </button>
      </div>
    </section>
  );
}
