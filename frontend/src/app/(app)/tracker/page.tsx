"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { useUrlParam } from "@/lib/useUrlParam";
import {
  Bookmark,
  Download,
  MailCheck,
  Search,
  Send,
  Trophy,
  Users,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AddJob } from "@/components/AddJob";
import { FollowUps } from "@/components/FollowUps";
import { interviewTabHref } from "@/components/InterviewPrep";
import { useUser } from "@/components/Nav";
import { ResultsCard } from "@/components/ResultsCard";
import { swalConfirm, useToast } from "@/components/Toast";
import { useRouter } from "next/navigation";
import { Button, CompanyAvatar, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type { Funnel, Job, JobStatus } from "@/lib/types";
import { Select } from "@/components/Select";

type BoardColId = "shortlisted" | "applied" | "replied" | "interview" | "offer";

const COLUMNS: { status: JobStatus; label: string; icon: ReactNode }[] = [
  { status: "shortlisted", label: "Saved", icon: <Bookmark /> },
  { status: "applied", label: "Applied", icon: <Send /> },
  { status: "interview", label: "Interview", icon: <Users /> },
  { status: "offer", label: "Offer", icon: <Trophy /> },
  { status: "rejected", label: "Rejected", icon: <XCircle /> },
];

const BOARD_COLS: { id: BoardColId; label: string; emptyText: string }[] = [
  { id: "shortlisted", label: "Saved", emptyText: "Bookmark jobs to save them here" },
  { id: "applied", label: "Applied", emptyText: "Mark jobs applied when you submit" },
  { id: "replied", label: "Replied", emptyText: "Mark Applied jobs when they reply" },
  { id: "interview", label: "Interview", emptyText: "Interviews move here" },
  { id: "offer", label: "Offer", emptyText: "Your first offer lands here" },
];

const TRACKED_SET = new Set<JobStatus>(COLUMNS.map((c) => c.status));

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

const TRACKER_VIEWS = ["board", "list"] as const;
// Saved can hold hundreds of jobs: the first page loads with the board, the rest only when asked for.
const SAVED_PAGE = 100;
// Cards drawn per column before "Show more" (a column of 500 cards made every drag re-render slow).
const CARDS_SHOWN = 50;
const NO_JOBS: Job[] = [];

export default function TrackerPage() {
  // Tracked (applied and later) and Saved load on their own, so neither waits for the other.
  const [tracked, setTracked] = useState<Job[] | null>(null);
  const [saved, setSaved] = useState<Job[] | null>(null);
  const [savedTotal, setSavedTotal] = useState<number | null>(null);
  const [savedAll, setSavedAll] = useState(false);
  const [loadingAllSaved, setLoadingAllSaved] = useState(false);
  const [shown, setShown] = useState<Partial<Record<BoardColId, number>>>({});
  const [funnel, setFunnel] = useState<Funnel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<BoardColId | null>(null);
  const [due, setDue] = useState<Set<number>>(new Set());
  const [view, setView] = useUrlParam<"board" | "list">("view", "board", TRACKER_VIEWS);
  const [stage, setStage] = useState<BoardColId>("shortlisted");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const followupsRef = useRef<HTMLDivElement>(null);
  // Arriving from the dashboard's "Send follow-up": go straight to the list once the page has laid out.
  useEffect(() => {
    if (window.location.hash !== "#follow-ups") return;
    const t = window.setTimeout(() => followupsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
    return () => window.clearTimeout(t);
  }, []);
  const toast = useToast();
  const interviewPrepEnabled = Boolean(useUser()?.interview_prep_enabled);
  const router = useRouter();

  // One list for the board: the two calls can overlap right after a move, so a job is kept once.
  const jobs = useMemo(() => {
    if (tracked === null && saved === null) return null;
    const t = tracked ?? NO_JOBS;
    const seen = new Set(t.map((j) => j.id));
    return [...t, ...(saved ?? NO_JOBS).filter((j) => !seen.has(j.id))];
  }, [tracked, saved]);

  /* A change made on the board goes into whichever list holds the job (an optimistic move, a reply mark). */
  function patchJobs(fn: (js: Job[]) => Job[]) {
    setTracked((t) => (t ? fn(t) : t));
    setSaved((s) => (s ? fn(s) : s));
  }

  useEffect(() => {
    /* The Tracker asks for its own jobs: the plain job list stops at the newest 300, so an old applied job would
       drop off the board. `tracked` = every applied/interview/offer/rejected job; Saved comes in its own call.
       A failed reload keeps the board that is already on screen; empty only if nothing was loaded yet. */
    api.jobs({ tracked: true }).then(setTracked, (e) => (setError(e.message), setTracked((t) => t ?? [])));
    api
      .jobs({ status: "shortlisted", limit: savedAll ? 1000 : SAVED_PAGE })
      .then(setSaved, (e) => (setError(e.message), setSaved((s) => s ?? [])));
    // Only the number, for "Show all N saved jobs".
    api.jobCounts().then((c) => setSavedTotal(c.counts.shortlisted ?? 0), () => {});
    api.funnel(0).then(setFunnel).catch(() => {});
    // savedAll is read, not watched: showAllSaved loads the rest itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function showAllSaved() {
    setLoadingAllSaved(true);
    try {
      setSaved(await api.jobs({ status: "shortlisted", limit: 1000 }));
      setSavedAll(true);
      setShown((n) => ({ ...n, shortlisted: Number.MAX_SAFE_INTEGER }));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setLoadingAllSaved(false);
    }
  }

  // Every change on the board bumps `refresh`, so that alone says when the follow-ups may have changed.
  useEffect(() => {
    api
      .followups()
      .then((f) => setDue(new Set(f.map((x) => x.job.id))))
      .catch(() => {});
  }, [refresh]);

  async function move(id: number, status: JobStatus) {
    const job = jobs?.find((j) => j.id === id);
    if (!job || job.status === status) return;
    const prevTracked = tracked;
    const prevSaved = saved;
    patchJobs((js) => js.map((j) => (j.id === id ? { ...j, status, status_at: new Date().toISOString() } : j)));
    try {
      await api.setStatus(id, status);
      toast(`Moved to ${status}`);
      setRefresh((n) => n + 1);
      // An interview is the moment prep matters: offer it right away instead of leaving it inside the job page.
      if (status === "interview" && interviewPrepEnabled) {
        const go = await swalConfirm({
          title: `Prepare for ${job.company}?`,
          text: "Likely questions with answers from your resume, and a mock interview.",
          confirmText: "Start interview prep",
          cancelText: "Later",
          icon: "question",
        });
        if (go) router.push(interviewTabHref(id));
      }
    } catch (e) {
      setTracked(prevTracked);
      setSaved(prevSaved);
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  async function moveBoardCol(id: number, target: BoardColId) {
    const job = jobs?.find((j) => j.id === id);
    if (!job) return;
    if (target === "replied") {
      if (job.status !== "applied") await move(id, "applied");
      if (!job.replied_at) {
        const updated = await api.setReplied(id, true);
        patchJobs((js) => js.map((j) => (j.id === id ? { ...j, status: "applied", replied_at: updated.replied_at } : j)));
        toast("Moved to Replied");
        setRefresh((n) => n + 1);
      }
      return;
    }
    if (target === "applied" && job.status === "applied" && job.replied_at) {
      await toggleReplied(job);
      return;
    }
    await move(id, target);
  }

  async function toggleReplied(job: Job) {
    const on = !job.replied_at;
    try {
      const updated = await api.setReplied(job.id, on);
      patchJobs((js) => js.map((j) => (j.id === job.id ? { ...j, replied_at: updated.replied_at } : j)));
      toast(on ? "Marked: they replied" : "Reply mark removed");
      setRefresh((n) => n + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (jobs ?? []).filter((j) => !q || `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q));
  }, [jobs, query]);

  const listItems = useMemo(() => filtered.filter((j) => TRACKED_SET.has(j.status)), [filtered]);

  // Each column's jobs, worked out once per change instead of once per column per render.
  const byCol = useMemo(() => {
    const out: Record<BoardColId, Job[]> = { shortlisted: [], applied: [], replied: [], interview: [], offer: [] };
    for (const j of filtered) {
      if (j.status === "applied") out[j.replied_at ? "replied" : "applied"].push(j);
      else if (j.status === "shortlisted" || j.status === "interview" || j.status === "offer") out[j.status].push(j);
    }
    return out;
  }, [filtered]);
  const rejected = useMemo(() => filtered.filter((j) => j.status === "rejected"), [filtered]);
  // A column is still loading while the call that fills it hasn't answered.
  const colLoading = (col: BoardColId) => (col === "shortlisted" ? saved === null : tracked === null);
  const moreSaved = !savedAll && saved !== null && savedTotal !== null && savedTotal > saved.length;
  // A search must find every saved job, not only the first page: typing loads the rest once.
  const searching = query.trim() !== "";
  const showAllRef = useRef(showAllSaved);
  showAllRef.current = showAllSaved;
  const searchLoadedAll = useRef(false); // once: a failed load shows its popup, not one per keystroke
  useEffect(() => {
    if (searching && moreSaved && !searchLoadedAll.current) {
      searchLoadedAll.current = true;
      void showAllRef.current();
    }
  }, [searching, moreSaved]);

  const dueJobs = useMemo(() => filtered.filter((j) => due.has(j.id)), [filtered, due]);
  const replyRate = funnel ? Math.round(funnel.rates.reply) : 0;
  const avgReplyDays = funnel?.median_reply_days != null ? `${Math.round(funnel.median_reply_days)}d` : "—";

  return (
    <div className="space-y-5">
      {/* Header (.hd) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[14px] text-[var(--muted)] sm:text-[16px]">
            {listItems.length} tracked {listItems.length === 1 ? "application" : "applications"}
          </p>
          <h1 className="mt-0.5 text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[30px] lg:text-[32px] min-[1440px]:text-[36px]">
            Tracker
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-1.5 sm:flex" role="group" aria-label="View mode">
            <button
              type="button"
              onClick={() => setView("board")}
              aria-pressed={view === "board"}
              className={`focus-ring rounded-full border-[1.5px] px-3 py-[7px] text-[13px] font-semibold transition ${
                view === "board"
                  ? "border-[var(--deep)] bg-[var(--deep)] text-white dark:border-[var(--green)] dark:bg-[var(--deep-hover)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--mint)]"
              }`}
            >
              Board
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              aria-pressed={view === "list"}
              className={`focus-ring rounded-full border-[1.5px] px-3 py-[7px] text-[13px] font-semibold transition ${
                view === "list"
                  ? "border-[var(--deep)] bg-[var(--deep)] text-white dark:border-[var(--green)] dark:bg-[var(--deep-hover)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--mint)]"
              }`}
            >
              List
            </button>
          </div>

          {listItems.length > 0 && (
            <button
              type="button"
              title="Export CSV"
              aria-label="Export CSV"
              onClick={() =>
                downloadCsv(
                  "applyalter-applications.csv",
                  ["Title", "Company", "Location", "Stage", "AI Score", "Updated", "Notes", "URL"],
                  listItems.map((j) => [
                    j.title,
                    j.company,
                    j.location,
                    j.status,
                    j.score ?? "",
                    j.status_at ?? j.fetched_at ?? "",
                    j.notes ?? "",
                    j.url ?? "",
                  ]),
                )
              }
              className="btn-press focus-ring hidden items-center gap-1.5 rounded-[12px] px-3 py-[11px] text-[14px] font-bold sm:inline-flex"
            >
              <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
            </button>
          )}

          <button
            type="button"
            onClick={() => setAdding(true)}
            className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold whitespace-nowrap"
          >
            + Add application
          </button>
        </div>
      </div>

      {adding && (
        <AddJob
          onAdded={() => setStage("applied")}
          onClose={() => {
            setAdding(false);
            setRefresh((n) => n + 1);
          }}
        />
      )}
      <ErrorBox message={error} />

      {/* Top Bento Strip: s8 Follow-ups banner + s2 Reply rate + s2 Avg reply */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 sm:gap-[14px] lg:grid-cols-12">
        <div
          className={`col-span-2 flex flex-col items-stretch gap-4 rounded-[20px] p-4 sm:col-span-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-5 sm:rounded-[22px] lg:col-span-8 ${
            dueJobs.length > 0
              ? "bg-warning-soft text-warning"
              : "bg-[var(--mint)] text-[var(--foreground)]"
          }`}
        >
          <div>
            <h2 className="text-[17px] font-semibold">
              {dueJobs.length > 0
                ? `${dueJobs.length} ${dueJobs.length === 1 ? "follow-up is" : "follow-ups are"} due`
                : "Follow-ups caught up"}
            </h2>
            <p className="mt-1 text-[14px] opacity-90">
              {dueJobs.length > 0
                ? `${dueJobs
                    .slice(0, 3)
                    .map((j) => j.company)
                    .join(", ")} haven’t replied in a week. Drafts are ready.`
                : "When an application goes 7 days without a reply, a gentle nudge lands here."}
            </p>
          </div>
          {dueJobs.length > 0 && (
            <button
              type="button"
              onClick={() => followupsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="focus-ring self-start rounded-[12px] bg-[var(--deep)] px-4 py-[11px] text-[14px] font-bold text-white transition hover:bg-[var(--deep-hover)] dark:bg-[var(--deep-hover)] dark:hover:bg-[var(--deep-hover)] sm:self-auto"
            >
              Review drafts
            </button>
          )}
        </div>

        <div className="col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:col-span-3 sm:rounded-[22px] sm:p-4 lg:col-span-2 lg:p-5">
          <span className="text-[13px] text-[var(--muted)]">Reply rate</span>
          <p className="mt-2 text-[30px] leading-none font-light tracking-[-0.04em] tabular-nums sm:mt-2.5 sm:text-[34px] lg:text-[44px]">
            {replyRate}%
          </p>
        </div>

        <div className="col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:col-span-3 sm:rounded-[22px] sm:p-4 lg:col-span-2 lg:p-5">
          <span className="text-[13px] text-[var(--muted)]">Avg. reply</span>
          <p className="mt-2 text-[30px] leading-none font-light tracking-[-0.04em] tabular-nums sm:mt-2.5 sm:text-[34px] lg:text-[44px]">
            {avgReplyDays}
          </p>
        </div>
      </div>

      {/* Search bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search company or role"
            aria-label="Search tracked jobs"
            className="focus-ring w-full rounded-[12px] bg-[var(--surface-2)] py-2.5 pr-8 pl-9 text-[14px] text-[var(--ink)] placeholder:text-[var(--muted)] dark:bg-[var(--surface-2)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {view === "board" ? (
        <>
          {/* Mobile column selector */}
          <div
            className="flex gap-2 overflow-x-auto pb-1 sm:hidden"
            role="tablist"
            aria-label="Application stage"
          >
            {BOARD_COLS.map((col) => {
              const cnt = col.id === "shortlisted" && moreSaved ? savedTotal! : byCol[col.id].length;
              const on = stage === col.id;
              return (
                <button
                  key={col.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setStage(col.id)}
                  className={`focus-ring shrink-0 rounded-full border-[1.5px] px-3 py-2 text-[13px] font-semibold transition ${
                    on
                      ? "border-[var(--deep)] bg-[var(--deep)] text-white dark:border-[var(--green)] dark:bg-[var(--deep-hover)]"
                      : "border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)]"
                  }`}
                >
                  {col.label}{" "}
                  <b className={`ml-0.5 font-bold tabular-nums ${on ? "text-[var(--on-deep-muted)]" : "text-[var(--muted)]"}`}>{colLoading(col.id) ? "–" : cnt}</b>
                </button>
              );
            })}
          </div>

          {/* 5-Column Kanban Board (.kan) */}
          <div className="-mt-2 grid grid-cols-1 gap-3 sm:mt-0 sm:grid-cols-[repeat(5,212px)] sm:overflow-x-auto sm:pb-1.5 xl:grid-cols-5 xl:overflow-visible">
            {BOARD_COLS.map((col) => {
              const items = byCol[col.id];
              const limit = shown[col.id] ?? CARDS_SHOWN;
              const loading = colLoading(col.id);
              const isInterviewCol = col.id === "interview";
              return (
                <section
                  key={col.id}
                  onDragOver={(e) => (e.preventDefault(), setOver(col.id))}
                  onDragLeave={() => setOver(null)}
                  onDrop={() => {
                    if (dragId !== null) moveBoardCol(dragId, col.id);
                    setDragId(null);
                    setOver(null);
                  }}
                  className={`min-w-0 flex-col rounded-[20px] transition sm:flex sm:p-3 ${
                    stage === col.id ? "flex" : "hidden"
                  } ${over === col.id ? "sm:bg-[var(--mint)]" : "sm:bg-[var(--panel)]"}`}
                >
                  <div className="hidden items-center justify-between px-1.5 pt-1 pb-2.5 font-semibold sm:flex">
                    <span>{col.label}</span>
                    <span className="rounded-full bg-[var(--surface)] px-[9px] py-[1px] text-[13px] font-bold tabular-nums">
                      {loading ? "–" : col.id === "shortlisted" && moreSaved ? savedTotal : items.length}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col gap-2.5">
                    {loading &&
                      [0, 1].map((k) => (
                        <div
                          key={k}
                          className="space-y-2 rounded-[16px] bg-[var(--surface)] p-3.5 shadow-[0_0_0_1px_var(--line)]"
                        >
                          <Skeleton className="h-4 w-3/4" />
                          <Skeleton className="h-3 w-1/2" />
                        </div>
                      ))}
                    {items.slice(0, limit).map((job) => {
                      const days = daysSince(job.status_at);
                      const followUp = due.has(job.id);
                      const darkCard = isInterviewCol;
                      return (
                        <div
                          key={job.id}
                          draggable
                          onDragStart={() => setDragId(job.id)}
                          onDragEnd={() => setDragId(null)}
                          className={`cursor-grab rounded-[16px] px-4 py-3.5 transition active:cursor-grabbing sm:p-3.5 ${
                            darkCard
                              ? "bg-[var(--deep)] text-white dark:bg-[var(--deep-hover)] dark:shadow-[0_0_0_1px_rgba(196,85,58,0.35)]"
                              : "bg-[var(--surface)] shadow-[0_0_0_1px_var(--line)]"
                          } ${dragId === job.id ? "opacity-40" : ""}`}
                        >
                          <Link
                            href={`/jobs/${job.id}`}
                            className={`block text-[14px] leading-snug font-bold hover:underline ${
                              darkCard ? "text-white" : "text-[var(--ink)]"
                            }`}
                          >
                            {job.title}
                          </Link>
                          <span
                            className={`mt-0.5 block truncate text-[13px] ${
                              darkCard ? "text-[var(--on-deep-muted)]" : "text-[var(--muted)]"
                            }`}
                          >
                            {job.company}
                          </span>

                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                            <span className={darkCard ? "text-[var(--on-deep-muted)]" : "text-[var(--muted)]"}>
                              {(() => {
                                const verb = { shortlisted: "Saved", applied: "Applied", replied: "Replied", interview: "Moved", offer: "Offer" }[col.id];
                                return days === null ? verb : days === 0 ? `${verb} today` : col.id === "shortlisted" ? `${verb} ${days}d` : `${verb} ${days}d ago`;
                              })()}
                            </span>

                            {col.id === "shortlisted" && (
                              <Link
                                href={`/jobs/${job.id}?tab=resume`}
                                className="font-semibold text-[var(--foreground)] hover:underline"
                              >
                                {job.has_tailored_resume ? "Apply" : "Tailor"}
                              </Link>
                            )}
                            {col.id === "applied" && (
                              <AsyncButton
                                type="button"
                                onClick={() => toggleReplied(job)}
                                className={`rounded-full px-2.5 py-[3px] text-[12px] font-bold whitespace-nowrap ${
                                  followUp
                                    ? "bg-warning-soft text-warning"
                                    : "!px-0 font-normal text-[var(--muted)] hover:text-[var(--foreground)]"
                                }`}
                              >
                                {followUp ? "Follow up" : "Waiting"}
                              </AsyncButton>
                            )}
                            {col.id === "replied" && (
                              <AsyncButton
                                type="button"
                                onClick={() => move(job.id, "interview")}
                                className="font-semibold text-[var(--foreground)] hover:underline"
                              >
                                Interview →
                              </AsyncButton>
                            )}
                            {col.id === "interview" && (
                              <Link
                                href={interviewTabHref(job.id)}
                                className="font-bold text-[var(--on-deep-accent)] hover:underline"
                              >
                                {interviewPrepEnabled ? "Prepare" : "Open"}
                              </Link>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {items.length > limit && (
                      <button
                        type="button"
                        onClick={() => setShown((n) => ({ ...n, [col.id]: limit + CARDS_SHOWN }))}
                        className="focus-ring rounded-[12px] py-2 text-[13px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                      >
                        Show more ({items.length - limit})
                      </button>
                    )}
                    {col.id === "shortlisted" && moreSaved && items.length <= limit && (
                      <button
                        type="button"
                        onClick={() => void showAllSaved()}
                        disabled={loadingAllSaved}
                        className="focus-ring rounded-[12px] py-2 text-[13px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-50"
                      >
                        {loadingAllSaved ? "Loading…" : `Show all ${savedTotal} saved jobs`}
                      </button>
                    )}

                    {!loading && items.length === 0 && (
                      <div className="rounded-[16px] border-[1.5px] border-dashed border-[var(--border-strong)] px-2.5 py-[22px] text-center text-[13px] text-[var(--muted)]">
                        {col.emptyText}
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          {/* Rejected fold */}
          {(() => {
            if (!rejected.length) return null;
            return (
              <details className="card px-5 py-3.5">
                <summary className="cursor-pointer text-sm font-semibold">
                  Rejected ({rejected.length}){" "}
                  <span className="font-normal text-[var(--muted)]">· part of the process, keep going</span>
                </summary>
                <ul className="mt-3 divide-y divide-[var(--line)]">
                  {rejected.map((job) => (
                    <li key={job.id} className="flex items-center gap-3 py-2">
                      <CompanyAvatar name={job.company} size={28} />
                      <Link href={`/jobs/${job.id}`} className="min-w-0 flex-1 truncate text-sm hover:underline">
                        {job.title} <span className="text-[var(--muted)]">· {job.company}</span>
                      </Link>
                      <Select
                        value={job.status}
                        onChange={(e) => move(job.id, e.target.value as JobStatus)}
                        className="focus-ring h-8 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 text-xs"
                        aria-label="Move to stage"
                      >
                        {COLUMNS.map((c) => (
                          <option key={c.status} value={c.status}>
                            {c.label}
                          </option>
                        ))}
                      </Select>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })()}
        </>
      ) : (
        <div className="card divide-y divide-[var(--line)] overflow-hidden">
          {jobs === null ? (
            <div className="p-5">
              <Skeleton className="h-32" />
            </div>
          ) : listItems.length === 0 ? (
            <p className="p-8 text-center text-sm text-[var(--muted)]">No applications in your tracker yet.</p>
          ) : (
            listItems.map((job) => {
              const days = daysSince(job.status_at);
              return (
                <div key={job.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
                  <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                    <CompanyAvatar name={job.company} size={38} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/jobs/${job.id}`} className="line-clamp-1 text-sm font-bold hover:underline">
                        {job.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-[var(--muted)]">
                        {job.company}
                        {job.location ? ` · ${job.location}` : ""}
                        {days !== null ? ` · ${days === 0 ? "today" : `${days}d ago`}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:shrink-0">
                    {job.status === "applied" && (
                      <Button size="sm" variant={job.replied_at ? "primary" : "soft"} onClick={() => toggleReplied(job)}>
                        <MailCheck className="h-3.5 w-3.5" /> {job.replied_at ? "Replied" : "Got a reply?"}
                      </Button>
                    )}
                    <Select
                      value={job.status}
                      onChange={(e) => move(job.id, e.target.value as JobStatus)}
                      className="focus-ring h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-xs font-medium"
                      aria-label="Move to stage"
                    >
                      {COLUMNS.map((c) => (
                        <option key={c.status} value={c.status}>
                          {c.label}
                        </option>
                      ))}
                      <option value="skipped">Skipped</option>
                    </Select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <div ref={followupsRef} id="follow-ups" className="scroll-mt-20">
        <FollowUps refreshKey={refresh} onSent={() => setRefresh((n) => n + 1)} />
      </div>

      <ResultsCard refreshKey={refresh} />
    </div>
  );
}
