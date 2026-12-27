"use client";

import { ShareTag } from "@/components/ShareTag";
import {
  Bookmark,
  Briefcase,
  CheckCircle2,
  Inbox,
  Loader2,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { JobCard, JobList } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { SafeSection } from "@/components/SafeSection";
import { ScoreButton } from "@/components/ScoreButton";
import { useToast } from "@/components/Toast";
import { EmptyState, ErrorBox, JobCardSkeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { useFindJobs } from "@/lib/useFindJobs";
import { isFresh, isNewToday, postedHoursAgo, postedShort } from "@/lib/freshness";
import type { Job, JobStatus } from "@/lib/types";
import { Pager } from "@/components/Pager";
import { Select } from "@/components/Select";
import { BulkPill } from "@/components/admin/TableKit";

// Jobs is for finding and choosing jobs. Once applied, a job lives in the Tracker (applied, interview, offer,
// rejected), so this page leaves those out instead of showing the same jobs in two places.
type Filter = "all" | "new" | "shortlisted" | "skipped";
const TRACKED = new Set<JobStatus>(["applied", "interview", "offer", "rejected"]);
type SortBy = "match" | "newest" | "oldest" | "score" | "company";

const PAGE = 25;
// GET /api/jobs without `limit` stops at this many rows (db.search); keep in step with the backend.
const JOBS_CAP = 300;
const VIEW_KEY = "applyalter:jobs-view";
const FILTERS_KEY = "applyalter:jobs-filters"; // the user's filters stay as they left them

const TAB_LABEL: Record<Filter, string> = {
  all: "All",
  new: "To review",
  shortlisted: "Saved",
  skipped: "Not interested",
};

// Names for the bulk "moved to …" message, which can also move jobs into the Tracker.
const STATUS_LABEL: Record<JobStatus, string> = {
  new: "To review",
  shortlisted: "Saved",
  applied: "Applied (Tracker)",
  interview: "Interview (Tracker)",
  offer: "Offer (Tracker)",
  rejected: "Rejected (Tracker)",
  skipped: "Not interested",
};

const SORT_OPTIONS: [SortBy, string][] = [
  ["match", "Best match"],
  ["newest", "Newest first"],
  ["oldest", "Oldest first"],
  ["score", "Top AI score"],
  ["company", "Company A–Z"],
];

function statusPillStyle(status: JobStatus): { bg: string; color: string; label: string } {
  switch (status) {
    case "new":
      return { bg: "var(--mint)", color: "var(--gdark)", label: "New" };
    case "shortlisted":
      return { bg: "var(--surface-2)", color: "var(--anav-text)", label: "Saved" };
    case "applied":
      return { bg: "var(--deep)", color: "var(--on-deep-chip)", label: "Applied" };
    case "interview":
      return { bg: "var(--warning-soft)", color: "var(--warning)", label: "Interview" };
    case "offer":
      return { bg: "var(--success-soft)", color: "var(--success)", label: "Offer" };
    case "rejected":
      return { bg: "var(--danger-soft)", color: "var(--danger)", label: "Rejected" };
    case "skipped":
      return { bg: "var(--panel)", color: "var(--grey)", label: "Skipped" };
  }
}

// Moving 200 selected jobs sent 200 requests at once: the browser queued them anyway and the server took them
// all together. A few at a time is as fast for the user and gentle on the server.
const BULK_PARALLEL = 6;

/** Promise.allSettled, but at most `limit` calls running at a time; results keep the order of `items`. */
async function settleLimited<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { status: "fulfilled", value: await run(items[i]) };
      } catch (reason) {
        out[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export default function JobsPage() {
  const [all, setAll] = useState<Job[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState("");
  const [hideScam, setHideScam] = useState(true);
  const [onlyDirect, setOnlyDirect] = useState(false); // hide recruitment agencies / consultancies
  const [onlyRemote, setOnlyRemote] = useState(false);
  const [onlyFresh, setOnlyFresh] = useState(false);
  const [onlyToday, setOnlyToday] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>("match");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewModeState] = useState<"table" | "cards">("table");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [filtersReady, setFiltersReady] = useState(false);
  const listTop = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Every job the user has, asked for only when the list came back full (see JOBS_CAP).
  const [totalJobs, setTotalJobs] = useState<number | null>(null);
  const toast = useToast();

  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "cards") setViewModeState("cards");
    } catch {
      /* no storage */
    }
  }, []);

  function setViewMode(v: "table" | "cards") {
    setViewModeState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* no storage */
    }
  }

  // Another filter = page 1 again, but not when the filters of the last visit are put back: ?page=3 stays on 3.
  const settled = useRef(false);
  useEffect(() => {
    if (!filtersReady) return;
    if (settled.current) setPage(1);
    settled.current = true;
  }, [filtersReady, filter, minScore, query, hideScam, onlyDirect, onlyRemote, onlyFresh, onlyToday, sortBy]);

  // Remember filters between visits. Saving is declared first and waits for the restore, so the
  // defaults of the first render never overwrite what was stored.
  const restored = useRef(false);
  useEffect(() => {
    if (!restored.current) return;
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify({ filter, minScore, hideScam, onlyDirect, onlyRemote, onlyFresh, sortBy }));
    } catch {
      /* no storage */
    }
  }, [filter, minScore, hideScam, onlyDirect, onlyRemote, onlyFresh, sortBy]);
  useEffect(() => {
    try {
      const f = JSON.parse(localStorage.getItem(FILTERS_KEY) || "{}");
      if (typeof f.filter === "string" && f.filter in TAB_LABEL) setFilter(f.filter as Filter);
      if (typeof f.minScore === "number") setMinScore(f.minScore);
      if (typeof f.hideScam === "boolean") setHideScam(f.hideScam);
      if (typeof f.onlyDirect === "boolean") setOnlyDirect(f.onlyDirect);
      if (typeof f.onlyRemote === "boolean") setOnlyRemote(f.onlyRemote);
      if (typeof f.onlyFresh === "boolean") setOnlyFresh(f.onlyFresh);
      if (SORT_OPTIONS.some(([v]) => v === f.sortBy)) setSortBy(f.sortBy as SortBy);
    } catch {
      /* no storage or bad JSON: keep defaults */
    }
    // The address wins over what was remembered: a shared or refreshed /jobs?status=applied&sort=newest opens that
    const q = new URLSearchParams(window.location.search);
    if (q.get("today")) setOnlyToday(true);
    const st = q.get("status");
    if (st && TRACKED.has(st as JobStatus)) {
      window.location.replace("/tracker"); // old links like /jobs?status=applied: those jobs are in the Tracker now
      return;
    }
    if (st && st in TAB_LABEL) setFilter(st as Filter);
    const so = q.get("sort");
    if (so && SORT_OPTIONS.some(([v]) => v === so)) setSortBy(so as SortBy);
    if (q.get("q")) setQuery((q.get("q") || "").slice(0, 200));
    if (q.get("remote") === "1") setOnlyRemote(true);
    if (q.get("fresh") === "1") setOnlyFresh(true);
    if (q.get("direct") === "1") setOnlyDirect(true);
    const min = Number(q.get("min"));
    if (Number.isFinite(min) && min > 0 && min <= 100) setMinScore(min);
    const pg = Number(q.get("page"));
    if (Number.isInteger(pg) && pg > 1) setPage(pg);
    restored.current = true;
    setFiltersReady(true);
  }, []);

  // ...and the filters in use stay in the address, so the list can be refreshed, bookmarked or shared as it is
  useEffect(() => {
    if (!restored.current) return;
    const q = new URLSearchParams(window.location.search);
    const put = (k: string, v: string | null) => (v ? q.set(k, v) : q.delete(k));
    put("status", filter !== "all" ? filter : null);
    put("sort", sortBy !== "match" ? sortBy : null);
    put("q", query.trim() || null);
    put("today", onlyToday ? "1" : null);
    put("remote", onlyRemote ? "1" : null);
    put("fresh", onlyFresh ? "1" : null);
    put("direct", onlyDirect ? "1" : null);
    put("min", minScore > 0 ? String(minScore) : null);
    put("page", page > 1 ? String(page) : null);
    const next = `${window.location.pathname}${q.toString() ? `?${q}` : ""}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [filter, sortBy, query, onlyToday, onlyRemote, onlyFresh, onlyDirect, minScore, page]);

  const activeFilters =
    Number(filter !== "all") + Number(minScore > 0) + Number(!hideScam) + Number(onlyDirect) +
    Number(onlyRemote) + Number(onlyFresh) + Number(onlyToday);
  function clearAll() {
    setFilter("all");
    setMinScore(0);
    setHideScam(true);
    setOnlyDirect(false);
    setOnlyRemote(false);
    setOnlyFresh(false);
    setOnlyToday(false);
    setQuery("");
  }

  const loadJobs = useCallback(() => {
    api
      .jobs()
      .then((jobs) => {
        setAll(jobs);
        // The list stops at the newest JOBS_CAP; only then is the full count worth asking for (one small call).
        if (jobs.length >= JOBS_CAP)
          api
            .stats()
            .then((s) => setTotalJobs(s.total_jobs))
            .catch(() => setTotalJobs(null));
        else setTotalJobs(null);
      })
      .catch((e) => {
        setError(e.message);
        // A failed reload keeps the list already on screen; empty only if nothing was loaded yet.
        setAll((prev) => prev ?? []);
      });
  }, []);
  useEffect(() => loadJobs(), [loadJobs]);
  // Searching from this page too (before, the only button was on Today); the list reloads when the search ends.
  const findJobs = useFindJobs(loadJobs);

  const trackedCount = useMemo(() => (all ?? []).filter((j) => TRACKED.has(j.status)).length, [all]);
  // Everything below counts and lists only the jobs that belong here (not yet applied to).
  const here = useMemo(() => (all ?? []).filter((j) => !TRACKED.has(j.status)), [all]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: here.length };
    for (const j of here) c[j.status] = (c[j.status] ?? 0) + 1;
    return c;
  }, [here]);

  const todayCount = useMemo(() => here.filter((j) => isNewToday(j) && j.trust?.level !== "scam").length, [here]);
  const highMatchCount = useMemo(() => here.filter((j) => (j.score ?? 0) >= 80 && j.trust?.level !== "scam").length, [here]);
  const scamCount = useMemo(() => here.filter((j) => j.trust?.level === "scam").length, [here]);
  const agencyCount = useMemo(() => here.filter((j) => j.trust?.agency).length, [here]);
  const hiddenCount = useMemo(
    () => here.filter((j) => j.trust?.level === "scam" || j.status === "skipped").length,
    [here],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = here.filter(
      (j) =>
        (filter === "all" || j.status === filter) &&
        (minScore === 0 || (j.score ?? 0) >= minScore) &&
        (!hideScam || j.trust?.level !== "scam") &&
        (!onlyDirect || !j.trust?.agency) &&
        (!onlyRemote || /remote/i.test(`${j.location} ${j.title}`)) &&
        (!onlyFresh || isFresh(j)) &&
        (!onlyToday || isNewToday(j)) &&
        (!q || `${j.title} ${j.company} ${j.location} ${j.skill_matches.join(" ")}`.toLowerCase().includes(q)),
    );
    return [...list].sort((a, b) => {
      if (sortBy === "newest" || sortBy === "oldest") {
        const ha = postedHoursAgo(a) ?? Number.MAX_SAFE_INTEGER;
        const hb = postedHoursAgo(b) ?? Number.MAX_SAFE_INTEGER;
        if (ha === hb) return 0;
        if (ha === Number.MAX_SAFE_INTEGER || hb === Number.MAX_SAFE_INTEGER) return ha - hb;
        return sortBy === "newest" ? ha - hb : hb - ha;
      }
      if (sortBy === "company") return a.company.localeCompare(b.company);
      if (sortBy === "score") return (b.score ?? -1) - (a.score ?? -1);
      return (
        (b.score ?? -1) - (a.score ?? -1) ||
        Number(isNewToday(b)) - Number(isNewToday(a)) ||
        b.skill_matches.length - a.skill_matches.length
      );
    });
  }, [here, filter, minScore, query, hideScam, onlyDirect, onlyRemote, onlyFresh, onlyToday, sortBy]);

  const pages = Math.max(1, Math.ceil(visible.length / PAGE));
  const pageNow = Math.min(page, pages); // jobs can leave the list (skipped, applied) while its last page is open
  const pageJobs = visible.slice((pageNow - 1) * PAGE, pageNow * PAGE);
  function goToPage(n: number) {
    setPage(n);
    listTop.current?.scrollIntoView({ block: "start" });
  }

  const previewIdx = useMemo(() => (previewId === null ? -1 : visible.findIndex((j) => j.id === previewId)), [previewId, visible]);

  // The list behind the open job turns its page along, so closing it lands beside that job.
  function previewTo(i: number) {
    if (previewIdx < 0 || !visible[i]) return;
    setPreviewId(visible[i].id);
    setPage(Math.floor(i / PAGE) + 1);
  }

  function toggleOne(id: number, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function applyBulk(status: JobStatus) {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const ids = [...selectedIds];
      // Each job is its own request: show the ones that moved even when some others failed.
      const results = await settleLimited(ids, BULK_PARALLEL, (id) => api.setStatus(id, status));
      const updated = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      const failed = results.flatMap((r, i) => (r.status === "rejected" ? [{ id: ids[i], reason: r.reason }] : []));
      const map = new Map(updated.map((j) => [j.id, j]));
      setAll((prev) => (prev ?? []).map((j) => (map.has(j.id) ? { ...j, ...map.get(j.id)! } : j)));
      if (updated.length > 0)
        toast(`${updated.length} ${updated.length === 1 ? "job" : "jobs"} moved to ${STATUS_LABEL[status]}`);
      // Failed ones stay selected so trying again is one click.
      setSelectedIds(new Set(failed.map((f) => f.id)));
      if (failed.length === 0) setSelectMode(false);
      else {
        const first = failed[0].reason;
        const why = first instanceof Error ? first.message : "Please try again.";
        toast(updated.length > 0 ? `${failed.length} of ${ids.length} jobs didn't move. ${why}` : why, "error");
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bulk update failed", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header (.hd) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[14px] text-[var(--muted)] sm:text-[16px]">
            {all === null ? "Loading jobs…" : `${here.length.toLocaleString("en-IN")} ${here.length === 1 ? "job" : "jobs"} to look through`}
          </p>
          <h1 className="mt-0.5 text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[30px] lg:text-[32px] min-[1440px]:text-[36px]">
            Jobs
          </h1>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:flex-nowrap">
          <div className="relative w-full basis-full sm:w-[220px] sm:basis-auto lg:w-[200px] min-[1440px]:w-[240px]">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, company, skill"
              aria-label="Search title, company, location or skill"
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
          <Link
            href="/portals#alerts"
            title="Import job-alert emails"
            className="btn-press focus-ring hidden items-center gap-1.5 rounded-[12px] px-3.5 py-[11px] text-[14px] font-bold whitespace-nowrap md:inline-flex"
          >
            <Inbox className="h-4 w-4" aria-hidden="true" />
            Import alerts
          </Link>
          <button
            type="button"
            onClick={() => void findJobs.start()}
            disabled={findJobs.running}
            className="btn-press focus-ring inline-flex flex-1 items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-[11px] text-[14px] font-bold whitespace-nowrap disabled:opacity-70 sm:flex-initial sm:shrink-0"
          >
            {findJobs.running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {findJobs.running ? "Searching…" : "Find jobs now"}
          </button>
        </div>
      </div>


      {/* 4 Bento KPI Tiles */}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-12 sm:gap-[14px]">
        <button
          type="button"
          onClick={() => setOnlyToday((v) => !v)}
          className={`focus-ring col-span-1 rounded-[16px] border bg-[var(--surface)] px-2.5 py-2.5 text-left transition sm:col-span-3 sm:rounded-[22px] sm:p-4 lg:p-5 ${
            onlyToday ? "border-[var(--green)]" : "border-[var(--line)] hover:border-[var(--border-strong)]"
          }`}
        >
          <span className="block text-[11px] leading-tight text-[var(--muted)] sm:text-[13px]">New today</span>
          <p className="mt-1 text-[22px] leading-none font-light tracking-[-0.04em] tabular-nums sm:mt-2.5 sm:text-[36px] lg:text-[48px] min-[1440px]:text-[54px]">
            {all === null ? "—" : todayCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setMinScore((v) => (v === 80 ? 0 : 80))}
          className={`focus-ring col-span-1 rounded-[16px] border bg-[var(--surface)] px-2.5 py-2.5 text-left transition sm:col-span-3 sm:rounded-[22px] sm:p-4 lg:p-5 ${
            minScore === 80 ? "border-[var(--green)]" : "border-[var(--line)] hover:border-[var(--border-strong)]"
          }`}
        >
          <span className="block text-[11px] leading-tight text-[var(--muted)] sm:text-[13px]">80+ match</span>
          <p className="mt-1 text-[22px] leading-none font-light tracking-[-0.04em] tabular-nums sm:mt-2.5 sm:text-[36px] lg:text-[48px] min-[1440px]:text-[54px]">
            {all === null ? "—" : highMatchCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((f) => (f === "shortlisted" ? "all" : "shortlisted"))}
          className={`focus-ring col-span-1 rounded-[16px] border bg-[var(--surface)] px-2.5 py-2.5 text-left transition sm:col-span-3 sm:rounded-[22px] sm:p-4 lg:p-5 ${
            filter === "shortlisted" ? "border-[var(--green)]" : "border-[var(--line)] hover:border-[var(--border-strong)]"
          }`}
        >
          <span className="block text-[11px] leading-tight text-[var(--muted)] sm:text-[13px]">Saved</span>
          <p className="mt-1 text-[22px] leading-none font-light tracking-[-0.04em] tabular-nums sm:mt-2.5 sm:text-[36px] lg:text-[48px] min-[1440px]:text-[54px]">
            {all === null ? "—" : counts.shortlisted ?? 0}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setHideScam((v) => !v)}
          className="focus-ring col-span-1 rounded-[16px] bg-[var(--mint)] px-2.5 py-2.5 text-left transition hover:opacity-95 sm:col-span-3 sm:rounded-[22px] sm:p-4 lg:p-5"
        >
          <span className="block text-[11px] leading-tight text-[var(--deep-hover)] sm:text-[13px] dark:text-[var(--on-deep-muted)]">
            Hidden<span className="hidden sm:inline"> for you</span>
          </span>
          <p className="mt-1 text-[22px] leading-none font-light tracking-[-0.04em] text-[var(--foreground)] tabular-nums sm:mt-2.5 sm:text-[36px] lg:text-[48px] min-[1440px]:text-[54px]">
            {all === null ? "—" : hiddenCount}
          </p>
          <p className="mt-2 hidden text-[13px] text-[var(--deep-hover)] lg:block dark:text-[var(--on-deep-muted)]">
            {hideScam ? "Scams & skipped hidden" : "Showing flagged jobs too"}
          </p>
        </button>
      </div>

      {/* Main Jobs Card (.c.s12) */}
      <div ref={listTop} className="scroll-mt-4 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:rounded-[22px] sm:p-5">
        {/* Filter chips + Sort + View switcher */}
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          <FilterChip active={filter === "all" && minScore === 0 && !onlyRemote && !onlyFresh && !onlyToday} onClick={() => { setFilter("all"); setMinScore(0); setOnlyRemote(false); setOnlyFresh(false); setOnlyToday(false); }}>
            All {counts.all || ""}
          </FilterChip>
          <FilterChip active={minScore === 80} onClick={() => setMinScore((v) => (v === 80 ? 0 : 80))}>
            80+ match
          </FilterChip>
          <FilterChip active={onlyFresh} onClick={() => setOnlyFresh((v) => !v)}>
            Last 48h
          </FilterChip>
          <FilterChip active={onlyRemote} onClick={() => setOnlyRemote((v) => !v)}>
            Remote
          </FilterChip>
          <FilterChip active={filter === "new"} onClick={() => setFilter((f) => (f === "new" ? "all" : "new"))}>
            To review {counts.new ? `(${counts.new})` : ""}
          </FilterChip>
          <FilterChip active={filter === "shortlisted"} onClick={() => setFilter((f) => (f === "shortlisted" ? "all" : "shortlisted"))}>
            Saved {counts.shortlisted ? `(${counts.shortlisted})` : ""}
          </FilterChip>
          {trackedCount > 0 && (
            <Link
              href="/tracker"
              className="focus-ring inline-flex items-center rounded-full border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 py-[7px] text-[13px] font-semibold whitespace-nowrap text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              Applied ({trackedCount}) in Tracker →
            </Link>
          )}
          {(agencyCount > 0 || onlyDirect) && (
            <FilterChip active={onlyDirect} onClick={() => setOnlyDirect((v) => !v)}>
              Direct companies only
            </FilterChip>
          )}

          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="focus-ring inline-flex items-center gap-1 rounded-full border-[1.5px] border-dashed border-[var(--line)] bg-[var(--surface)] px-3 py-[7px] text-[13px] font-semibold whitespace-nowrap text-[var(--muted)] hover:text-[var(--foreground)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {activeFilters > 0 ? `Filters · ${activeFilters}` : "+ Filter"}
          </button>
          {(activeFilters > 0 || query) && (
            <button
              type="button"
              onClick={clearAll}
              className="focus-ring rounded-full px-2 py-[7px] text-[13px] font-semibold whitespace-nowrap text-[var(--muted)] underline-offset-2 hover:text-[var(--foreground)] hover:underline"
            >
              Clear all
            </button>
          )}

          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <Select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              aria-label="Sort jobs"
              className="focus-ring rounded-[8px] px-1.5 py-1 text-[13px] text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              {SORT_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  Sort: {l}
                </option>
              ))}
            </Select>

            <div className="flex items-center rounded-[10px] bg-[var(--surface-2)] p-0.5 dark:bg-[var(--surface-2)]" role="group" aria-label="View mode">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                aria-label="Table view"
                aria-pressed={viewMode === "table"}
                className={`rounded-[8px] p-1.5 transition ${
                  viewMode === "table" ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs" : "text-[var(--muted)]"
                }`}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                aria-label="Cards view"
                aria-pressed={viewMode === "cards"}
                className={`rounded-[8px] p-1.5 transition ${
                  viewMode === "cards" ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs" : "text-[var(--muted)]"
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Expanded Filter & Bulk Select Drawer */}
        {filtersOpen && (
          <div className="mt-3.5 grid gap-4 rounded-[16px] border border-[var(--line)] bg-[var(--off)] p-4 sm:grid-cols-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">Status</span>
              <Select
                value={filter}
                onChange={(e) => setFilter(e.target.value as Filter)}
                className="focus-ring h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-sm"
              >
                {(Object.keys(TAB_LABEL) as Filter[]).map((k) => (
                  <option key={k} value={k}>
                    {TAB_LABEL[k]} ({counts[k] ?? 0})
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">Minimum score</span>
              <Select
                value={minScore}
                onChange={(e) => setMinScore(Number(e.target.value))}
                className="focus-ring h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-sm"
              >
                {[0, 40, 60, 75, 80, 85].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "Any score" : `${n}+ match`}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">Sort by</span>
              <Select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="focus-ring h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-sm"
              >
                {SORT_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <FilterChip active={hideScam} onClick={() => setHideScam((v) => !v)}>
                Hide scams{scamCount > 0 ? ` (${scamCount})` : ""}
              </FilterChip>
              <FilterChip
                active={selectMode}
                onClick={() => {
                  setSelectMode((v) => !v);
                  setSelectedIds(new Set());
                }}
              >
                {selectMode ? "Done selecting" : "Bulk select"}
              </FilterChip>
            </div>
          </div>
        )}

        <BulkPill
          count={selectMode ? selectedIds.size : 0}
          busy={bulkBusy ? "any" : null}
          onClear={() => setSelectedIds(new Set())}
          actions={[
            { key: "save", label: "Save", icon: Bookmark, onClick: () => applyBulk("shortlisted") },
            { key: "applied", label: "Mark applied", icon: CheckCircle2, onClick: () => applyBulk("applied") },
            { key: "skip", label: "Not interested", icon: XCircle, onClick: () => applyBulk("skipped") },
          ]}
        />

        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
        {all !== null && all.length >= JOBS_CAP && totalJobs !== null && totalJobs > all.length && (
          <p className="mt-2 text-[13px] text-[var(--muted)]">
            Showing the newest {all.length.toLocaleString("en-IN")} of {totalJobs.toLocaleString("en-IN")} jobs. Use
            search or filters to find older ones.
          </p>
        )}

        {/* Body */}
        {all === null ? (
          <div className="mt-4 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<Briefcase className="h-6 w-6" />}
              title={all.length === 0 ? (findJobs.running ? "Searching job boards…" : "No jobs yet") : "No jobs match these filters"}
              action={
                all.length === 0 && !findJobs.running ? (
                  <button
                    type="button"
                    onClick={() => void findJobs.start()}
                    className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold"
                  >
                    Find jobs now
                  </button>
                ) : undefined
              }
            >
              {all.length === 0
                ? findJobs.running
                  ? "New jobs for your roles will show here in a minute or two."
                  : "Search job boards for your roles (free)."
                : "Try Clear all, or lower the minimum score."}
            </EmptyState>
          </div>
        ) : viewMode === "cards" ? (
          <div className="mt-4 space-y-3">
            <JobList>
              {pageJobs.map((j) => (
                <JobCard
                  key={j.id}
                  job={j}
                  compact
                  onPreview={(item) => setPreviewId(item.id)}
                  selected={selectMode ? selectedIds.has(j.id) : undefined}
                  onSelect={selectMode ? (checked) => toggleOne(j.id, checked) : undefined}
                  onChange={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
                />
              ))}
            </JobList>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-[14px]">
              <thead className="hidden sm:table-header-group">
                <tr className="border-b border-[var(--line)] text-left text-[13px] font-semibold text-[var(--muted)]">
                  {selectMode && (
                    <th scope="col" className="w-8 px-2 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Select all jobs on this page"
                        checked={pageJobs.length > 0 && pageJobs.every((j) => selectedIds.has(j.id))}
                        onChange={(e) =>
                          setSelectedIds((prev) => {
                            const next = new Set(prev); // jobs ticked on other pages stay ticked
                            for (const j of pageJobs) {
                              if (e.target.checked) next.add(j.id);
                              else next.delete(j.id);
                            }
                            return next;
                          })
                        }
                        className="h-4 w-4 accent-[var(--deep)]"
                      />
                    </th>
                  )}
                  <th scope="col" className="px-3 py-2.5">
                    Job
                  </th>
                  <th scope="col" className="hidden px-3 py-2.5 lg:table-cell">
                    Location
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Salary
                  </th>
                  <th scope="col" className="hidden px-3 py-2.5 lg:table-cell">
                    Posted
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Match
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageJobs.map((j) => {
                  const pill = statusPillStyle(j.status);
                  const mono = (j.company || "?").trim().charAt(0).toUpperCase();
                  return (
                    <tr
                      key={j.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-[var(--line)] py-3.5 sm:table-row sm:py-0"
                    >
                      {selectMode && (
                        <td className="px-2 py-3.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(j.id)}
                            onChange={(e) => toggleOne(j.id, e.target.checked)}
                            aria-label={`Select ${j.title}`}
                            className="h-4 w-4 accent-[var(--deep)]"
                          />
                        </td>
                      )}
                      <td className="order-1 sm:order-none sm:px-3 sm:py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-[var(--mint)] font-bold text-[var(--foreground)]">
                            {mono}
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setPreviewId(j.id)}
                              className="focus-ring block max-w-full truncate text-left font-bold hover:underline"
                            >
                              {j.title}
                            </button>
                            <div className="truncate text-[13px] text-[var(--muted)]">
                              {j.company}
                              <span className="lg:hidden">{j.location ? ` · ${j.location}` : ""}</span>
                            </div>
                            <ShareTag job={j} className="mt-1" />
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-3 py-3.5 text-body lg:table-cell">
                        {j.location || "—"}
                      </td>
                      <td className="order-3 pl-[50px] text-[14px] whitespace-nowrap text-[var(--muted)] sm:order-none sm:pl-3 sm:px-3 sm:py-3.5 sm:text-body">
                        {j.salary || <span className="text-[var(--muted)]">Not listed</span>}
                      </td>
                      <td className="hidden px-3 py-3.5 text-[13px] text-[var(--muted)] lg:table-cell">
                        {postedShort(j)}
                      </td>
                      <td className="order-2 justify-self-end self-center sm:order-none sm:justify-self-auto sm:px-3 sm:py-3.5">
                        {j.score !== null ? (
                          <span className="text-[22px] leading-none font-light tracking-[-0.03em] text-[var(--gdark)] tabular-nums">
                            {j.score}
                          </span>
                        ) : (
                          // scored right here (price question first), no detour through the drawer
                          <ScoreButton
                            job={j}
                            small
                            onScored={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
                          />
                        )}
                      </td>
                      <td className="order-4 justify-self-end sm:order-none sm:justify-self-auto sm:px-3 sm:py-3.5">
                        <span
                          className="inline-block rounded-full px-[9px] py-[3px] text-[12px] font-bold whitespace-nowrap"
                          style={{ background: pill.bg, color: pill.color }}
                        >
                          {pill.label}
                        </span>
                      </td>
                      <td className="hidden sm:table-cell sm:px-3 sm:py-3.5 sm:text-right">
                        <Link
                          href={`/jobs/${j.id}`}
                          className="focus-ring text-[13px] font-semibold text-[var(--foreground)] hover:underline"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {all !== null && visible.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-[var(--muted)]">
              {(pageNow - 1) * PAGE + 1}–{Math.min(pageNow * PAGE, visible.length)} of {visible.length.toLocaleString("en-IN")} jobs
            </p>
            <Pager page={pageNow} pages={pages} onPage={goToPage} label="Pages of jobs" />
          </div>
        )}
      </div>

      {/* Kept from the old Daily guide page: the safety rules belong where the jobs are. */}
      <details className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 sm:rounded-[22px] sm:px-5">
        <summary className="cursor-pointer text-[14px] font-semibold text-[var(--ink)]">Stay safe from fake hiring</summary>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-[13px] text-[var(--grey)]">
          <li>
            <b className="text-[var(--ink)]">A real employer never asks you to pay</b> for a job, training, a laptop or
            &quot;registration&quot;. Never share OTPs or bank details.
          </li>
          <li>
            Jobs marked <b className="text-[var(--ink)]">Scam risk</b> or <b className="text-[var(--ink)]">Check first</b> show
            why on their page. Read it before you apply.
          </li>
          <li>
            Seen a fake job? On its page, under <b className="text-[var(--ink)]">Is this hiring real?</b>, report it: it warns
            other users too.
          </li>
          <li>
            Application forms never need your Aadhaar, PAN or bank details. Share them only after an offer, with an employer
            you&apos;ve checked. ApplyAlter never fills them.
          </li>
        </ul>
      </details>

      <SafeSection name="Job details">
        <JobDrawer
          jobId={previewId}
          position={previewIdx >= 0 ? previewIdx + 1 : undefined}
          total={visible.length}
          hasPrev={previewIdx > 0}
          hasNext={previewIdx >= 0 && previewIdx < visible.length - 1}
          onPrev={() => previewTo(previewIdx - 1)}
          onNext={() => previewTo(previewIdx + 1)}
          onClose={() => setPreviewId(null)}
          onChange={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
        />
      </SafeSection>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`focus-ring rounded-full border-[1.5px] px-3 py-[7px] text-[13px] font-semibold whitespace-nowrap transition ${
        active
          ? "border-[var(--deep)] bg-[var(--deep)] text-white dark:border-[var(--green)] dark:bg-[var(--deep-hover)]"
          : "border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--mint)]"
      }`}
    >
      {children}
    </button>
  );
}
