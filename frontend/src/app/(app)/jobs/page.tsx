"use client";

import { ShareTag } from "@/components/ShareTag";
import {
  Bookmark,
  Briefcase,
  Check,
  ChevronDown,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { JobDrawer } from "@/components/JobDrawer";
import { SafeSection } from "@/components/SafeSection";
import { ScoreButton } from "@/components/ScoreButton";
import { useToast } from "@/components/Toast";
import { Button, EmptyState, ErrorBox, JobCardSkeleton } from "@/components/ui";
import { useKept } from "@/lib/kept";
import { api } from "@/lib/api";
import { useFindJobs } from "@/lib/useFindJobs";
import { useStartJobs } from "@/lib/startJobs";
import { AsyncButton } from "@/components/AsyncButton";
import { isFresh, isNewToday, postedHoursAgo, postedShort, foundShort } from "@/lib/freshness";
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
  const [all, setAll] = useKept<Job[] | null>("jobs:all", null);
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
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [filtersReady, setFiltersReady] = useState(false);
  const listTop = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Every job the user has, asked for only when the list came back full (see JOBS_CAP).
  const [totalJobs, setTotalJobs] = useKept<number | null>("jobs:totalJobs", null);
  const toast = useToast();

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
  }, [setAll, setTotalJobs]);
  useEffect(() => loadJobs(), [loadJobs]);
  // Searching from this page too (before, the only button was on Today); the list reloads when the search ends.
  const findJobs = useFindJobs(loadJobs);
  const start = useStartJobs(loadJobs);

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
      // one the user said no to never stands above one still to look at
      const no = Number(a.status === "skipped") - Number(b.status === "skipped");
      if (no) return no;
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

  async function move(j: Job, status: JobStatus) {
    try {
      const u = await api.setStatus(j.id, status);
      setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)));
      toast(status === "skipped" ? "Skipped. It's at the end of the list now." : status === "shortlisted" ? "Saved" : "Back in your list");
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't work. Please try again.", "error");
    }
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

  // No job at all yet: filters, zeros and a search box would be about nothing, so there is only the way to get some.
  if (all !== null && all.length === 0 && !error)
    return (
      <div className="space-y-5">
        <h1 className="text-[28px] leading-[1.1] sm:text-[32px]">Jobs</h1>
        {findJobs.running ? (
          <EmptyState icon={<Loader2 className="h-6 w-6 animate-spin" />} title="Looking for your jobs">
            New jobs show up here in a few minutes. You can leave this page, the search goes on.
          </EmptyState>
        ) : (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title="Find your first jobs"
            action={
              <Button variant="primary" size="lg" onClick={() => findJobs.start()}>
                Find jobs now
              </Button>
            }
          >
            We look through job boards and company pages for your role and city, then put the best match first. It&apos;s
            free.
          </EmptyState>
        )}
        <p className="text-center text-[13px] text-[var(--muted)]">
          Get job alerts from LinkedIn, Naukri or Indeed by email?{" "}
          <Link href="/portals#alerts" className="focus-ring rounded font-semibold text-[var(--ink)] underline">
            Bring those jobs in
          </Link>
        </p>
      </div>
    );

  return (
    <div className="space-y-5">
      {/* Header (.hd) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[32px]">Jobs</h1>
          <p className="mt-1.5 text-[14px] text-[var(--muted)]">
            {all === null
              ? "Loading jobs…"
              : `${here.length.toLocaleString("en-IN")} ${here.length === 1 ? "job" : "jobs"}${sortBy === "match" ? ", best first" : ""}`}
            {trackedCount > 0 && (
              <>
                {" · "}
                <Link href="/tracker" className="focus-ring rounded font-semibold text-[var(--ink)] hover:underline">
                  {trackedCount} applied, in the Tracker
                </Link>
              </>
            )}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:flex-nowrap">
          <button
            type="button"
            onClick={() => void findJobs.start()}
            disabled={findJobs.running}
            className="btn-press focus-ring inline-flex flex-1 items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-[11px] text-[14px] font-bold whitespace-nowrap disabled:opacity-70 sm:flex-initial sm:shrink-0"
          >
            {findJobs.running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {findJobs.running ? "Searching…" : "Find new jobs"}
          </button>
          {/* The list as it stands here, with its filters and order; a skipped or fake one isn't gone through. */}
          {visible.length > 0 && (
            <AsyncButton
              type="button"
              onClick={() => start(visible.filter((j) => j.status !== "skipped" && j.trust?.level !== "scam").map((j) => j.id))}
              className="focus-ring hidden min-w-[92px] items-center justify-center gap-1.5 rounded-[12px] bg-[var(--green)] px-5 py-[11px] text-[14px] font-bold whitespace-nowrap text-white hover:opacity-95 lg:inline-flex"
            >
              Start applying
            </AsyncButton>
          )}
        </div>
      </div>


      {/* One line decides what the list shows; the numbers stand on the filters themselves. */}
      <div ref={listTop} className="scroll-mt-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] sm:flex-wrap">
          <FilterChip
            active={activeFilters === 0}
            count={counts.all}
            onClick={clearAll}
          >
            All
          </FilterChip>
          <FilterChip active={onlyToday} count={todayCount} onClick={() => setOnlyToday((v) => !v)}>
            New today
          </FilterChip>
          <FilterChip active={minScore === 80} count={highMatchCount} onClick={() => setMinScore((v) => (v === 80 ? 0 : 80))}>
            80+ match
          </FilterChip>
          <FilterChip
            active={filter === "shortlisted"}
            count={counts.shortlisted ?? 0}
            onClick={() => setFilter((f) => (f === "shortlisted" ? "all" : "shortlisted"))}
          >
            Saved
          </FilterChip>
          <FilterChip active={onlyRemote} onClick={() => setOnlyRemote((v) => !v)}>
            Remote
          </FilterChip>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold whitespace-nowrap text-[var(--ink)] hover:bg-[var(--surface-2)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {activeFilters > 0 ? `Filters · ${activeFilters}` : "More filters"}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:w-[220px] sm:flex-none">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search jobs"
              aria-label="Search title, company, location or skill"
              className="focus-ring h-9 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] pr-8 pl-9 text-[14px] text-[var(--ink)] placeholder:text-[var(--muted)]"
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
          <Select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            aria-label="Sort jobs"
            className="focus-ring h-9 shrink-0 rounded-[12px] px-2.5 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)]"
          >
            {SORT_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </div>
      </div>

        {/* Expanded Filter & Bulk Select Drawer */}
        {filtersOpen && (
          <div className="grid gap-4 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-[1fr_1fr_2fr]">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">Status</span>
              <Select
                value={filter}
                onChange={(e) => setFilter(e.target.value as Filter)}
                className="focus-ring h-9 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-sm"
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
                className="focus-ring h-9 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-sm"
              >
                {[0, 40, 60, 75, 80, 85].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "Any score" : `${n}+ match`}
                  </option>
                ))}
              </Select>
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <FilterChip active={onlyFresh} onClick={() => setOnlyFresh((v) => !v)}>
                Posted in the last 48 hours
              </FilterChip>
              {(agencyCount > 0 || onlyDirect) && (
                <FilterChip active={onlyDirect} onClick={() => setOnlyDirect((v) => !v)}>
                  Direct companies only
                </FilterChip>
              )}
              <FilterChip active={hideScam} onClick={() => setHideScam((v) => !v)}>
                Hide jobs that look fake{scamCount > 0 ? ` (${scamCount})` : ""}
              </FilterChip>
              <FilterChip
                active={selectMode}
                onClick={() => {
                  setSelectMode((v) => !v);
                  setSelectedIds(new Set());
                }}
              >
                {selectMode ? "Done selecting" : "Select several"}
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

        <ErrorBox message={error} />
        {all !== null && all.length >= JOBS_CAP && totalJobs !== null && totalJobs > all.length && (
          <p className="text-[13px] text-[var(--muted)]">
            Showing the newest {all.length.toLocaleString("en-IN")} of {totalJobs.toLocaleString("en-IN")} jobs. Use
            search or filters to find older ones.
          </p>
        )}

        {/* Body */}
        {all === null ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            bare
            icon={<Briefcase className="h-6 w-6" />}
            title="No jobs match these filters"
            action={
              <Button variant="secondary" onClick={clearAll}>
                Show all jobs
              </Button>
            }
          >
            You have {here.length.toLocaleString("en-IN")} {here.length === 1 ? "job" : "jobs"} without them.
          </EmptyState>
        ) : (
          <div className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)]">
            {selectMode && (
              <label className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-3 text-[13px] font-semibold sm:px-5">
                <input
                  type="checkbox"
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
                All on this page
              </label>
            )}
            <ul className="divide-y divide-[var(--line)]">
              {pageJobs.map((j) => (
                <JobRow
                  key={j.id}
                  job={j}
                  selected={selectMode ? selectedIds.has(j.id) : undefined}
                  onSelect={(c) => toggleOne(j.id, c)}
                  onOpen={() => setPreviewId(j.id)}
                  onMove={(st) => move(j, st)}
                  onScored={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
                />
              ))}
            </ul>
          </div>
        )}

        {all !== null && visible.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-[var(--muted)]">
              {(pageNow - 1) * PAGE + 1}–{Math.min(pageNow * PAGE, visible.length)} of {visible.length.toLocaleString("en-IN")} jobs
            </p>
            <Pager page={pageNow} pages={pages} onPage={goToPage} label="Pages of jobs" />
          </div>
        )}

      {/* Kept from the old Daily guide page: the safety rules belong where the jobs are. */}
      <details className="group rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:px-5">
        <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded text-[14px] font-semibold text-[var(--ink)] [&::-webkit-details-marker]:hidden">
          Stay safe from fake hiring
          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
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

/** One job: how well it fits, what it is, why it fits. The whole row opens it; what you can do with it shows on the row. */
function JobRow({
  job: j,
  selected,
  onSelect,
  onOpen,
  onMove,
  onScored,
}: {
  job: Job;
  selected?: boolean;
  onSelect: (checked: boolean) => void;
  onOpen: () => void;
  onMove: (status: JobStatus) => Promise<void>;
  onScored: (j: Job) => void;
}) {
  const have = (j.matching?.length ? j.matching : j.skill_matches).slice(0, 4);
  const missing = (j.missing ?? []).slice(0, 3);
  const fresh = isNewToday(j);
  const saved = j.status === "shortlisted";
  const skipped = j.status === "skipped";
  const posted = postedShort(j, "");
  const when = fresh ? "New today" : posted || foundShort(j);
  return (
    <li className={`group relative flex items-center gap-3 px-4 py-3.5 transition-colors first:rounded-t-[19px] last:rounded-b-[19px] hover:bg-[var(--surface-2)] sm:gap-5 sm:px-5 ${skipped ? "opacity-60" : ""}`}>
      {selected !== undefined && (
        <input
          type="checkbox"
          checked={selected}
          onChange={(e) => onSelect(e.target.checked)}
          aria-label={`Select ${j.title}`}
          className="relative z-10 h-4 w-4 shrink-0 accent-[var(--deep)]"
        />
      )}
      <div className="w-12 shrink-0">
        {j.score !== null ? (
          <span
            title={`${j.score} of 100 match`}
            className={`text-[24px] leading-none font-semibold tracking-[-0.03em] tabular-nums ${j.score >= 80 ? "text-[var(--success)]" : "text-[var(--ink)]"}`}
          >
            {j.score}
            <small className="text-[13px] font-semibold">%</small>
          </span>
        ) : (
          <span className="text-[12px] leading-tight text-[var(--muted)]">Not scored</span>
        )}
      </div>
      <div className="min-w-0 flex-1 lg:max-w-[440px] lg:flex-[1.2]">
        <button
          type="button"
          onClick={onOpen}
          className="focus-ring block max-w-full truncate rounded text-left text-[15px] font-semibold text-[var(--ink)] after:absolute after:inset-0 after:content-['']"
        >
          {j.title}
        </button>
        <p className="mt-0.5 truncate text-[13px] text-[var(--muted)]">{[j.company, j.location, j.salary].filter(Boolean).join(" · ")}</p>
        <ShareTag job={j} className="mt-1" />
      </div>
      <div className="hidden min-w-0 flex-1 text-[13px] lg:block">
        {have.length > 0 && (
          <p className="truncate text-[var(--ink)]">
            <Check className="mr-1.5 inline h-3.5 w-3.5 text-[var(--success)]" aria-hidden="true" />
            <span className="sr-only">You have: </span>
            {have.join(", ")}
          </p>
        )}
        {missing.length > 0 && <p className="mt-0.5 truncate text-[var(--muted)]">Missing: {missing.join(", ")}</p>}
      </div>
      {/* On a mouse the row's buttons take the place of the date; they stay reachable with Tab. */}
      <div className="flex shrink-0 items-center justify-end sm:w-[208px]">
        <span className="text-right text-[13px] text-[var(--muted)] group-focus-within:sm:hidden group-hover:sm:hidden">
          {saved && <b className="font-semibold text-[var(--ink)]">Saved</b>}
          {skipped && "Skipped"}
          {(saved || skipped) && when && <span className="hidden sm:inline"> · </span>}
          {when && (
            <span className={`${saved || skipped || (!fresh && !posted) ? "hidden sm:inline" : ""} ${fresh ? "font-semibold text-[var(--success)]" : ""}`}>{when}</span>
          )}
        </span>
        <span className="relative z-10 hidden items-center gap-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 sm:group-focus-within:flex sm:group-hover:flex">
          {j.score === null ? (
            <ScoreButton job={j} small onScored={onScored} />
          ) : (
            <AsyncButton type="button" onClick={() => onMove(skipped ? "new" : "skipped")} className={ROW_BUTTON}>
              {skipped ? "Put back" : "Skip"}
            </AsyncButton>
          )}
          {!skipped && (
            <AsyncButton type="button" onClick={() => onMove(saved ? "new" : "shortlisted")} className={`${ROW_BUTTON} border border-[var(--line)] bg-[var(--surface)]`}>
              {saved ? "Unsave" : "Save"}
            </AsyncButton>
          )}
          <Link href={`/jobs/${j.id}`} className={`${ROW_BUTTON} bg-[var(--deep)] text-white`}>
            Open
          </Link>
        </span>
      </div>
    </li>
  );
}

const ROW_BUTTON = "focus-ring inline-flex h-9 items-center justify-center rounded-[12px] px-3 text-[13px] font-semibold whitespace-nowrap";

function FilterChip({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`focus-ring inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap transition ${
        active
          ? "border-[var(--deep)] bg-[var(--deep)] text-white dark:border-[var(--green)] dark:bg-[var(--deep-hover)]"
          : "border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-2)]"
      }`}
    >
      {children}
      {count !== undefined && <span className={`font-medium tabular-nums ${active ? "opacity-70" : "text-[var(--muted)]"}`}>{count}</span>}
    </button>
  );
}
