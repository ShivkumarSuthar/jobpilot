"use client";

import { Bookmark, Briefcase, CheckCircle2, Inbox, LayoutGrid, List, Plus, Search, X, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { JobCard } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, EmptyState, ErrorBox, JobCardSkeleton, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh, isNewToday, postedHoursAgo } from "@/lib/freshness";
import type { Job, JobStatus } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

type Filter = JobStatus | "all";
type SortBy = "match" | "newest" | "oldest" | "score" | "company";

const PAGE = 25;
const VIEW_KEY = "applyalter:jobs-view";

/** Plain names for the job states (the tabs). */
const TAB_LABEL: Record<Filter, string> = {
  all: "All",
  new: "To review",
  shortlisted: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  skipped: "Not interested",
};
const TAB_ORDER: Filter[] = ["all", "new", "shortlisted", "applied", "interview", "offer", "rejected", "skipped"];

export default function JobsPage() {
  const [all, setAll] = useState<Job[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState("");
  const [hideScam, setHideScam] = useState(false);
  const [onlyRemote, setOnlyRemote] = useState(false);
  const [onlyFresh, setOnlyFresh] = useState(false);
  const [onlyToday, setOnlyToday] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>("match");
  // One-line rows by default (many jobs at a glance); cards on request. The choice is remembered.
  const [compact, setCompactState] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "cards") setCompactState(false);
    } catch {
      /* no storage */
    }
  }, []);
  function setCompact(v: boolean) {
    setCompactState(v);
    try {
      localStorage.setItem(VIEW_KEY, v ? "rows" : "cards");
    } catch {
      /* no storage */
    }
  }
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => setShown(PAGE), [filter, minScore, query, hideScam, onlyRemote, onlyFresh, onlyToday, sortBy]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("add")) setAdding(true);
    if (q.get("today")) setOnlyToday(true); // "See all" from the dashboard's Today's jobs
  }, []);

  useEffect(() => {
    api.jobs().then(setAll).catch((e) => (setError(e.message), setAll([])));
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all?.length ?? 0 };
    for (const j of all ?? []) c[j.status] = (c[j.status] ?? 0) + 1;
    return c;
  }, [all]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (all ?? []).filter(
      (j) =>
        (filter === "all" || j.status === filter) &&
        (minScore === 0 || (j.score ?? 0) >= minScore) &&
        (!hideScam || j.trust?.level !== "scam") &&
        (!onlyRemote || /remote/i.test(`${j.location} ${j.title}`)) &&
        (!onlyFresh || isFresh(j)) &&
        (!onlyToday || isNewToday(j)) &&
        (!q || `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q)),
    );
    return [...list].sort((a, b) => {
      if (sortBy === "newest" || sortBy === "oldest") {
        // jobs without a posted date go last either way
        const ha = postedHoursAgo(a) ?? Number.MAX_SAFE_INTEGER;
        const hb = postedHoursAgo(b) ?? Number.MAX_SAFE_INTEGER;
        if (ha === hb) return 0;
        if (ha === Number.MAX_SAFE_INTEGER || hb === Number.MAX_SAFE_INTEGER) return ha - hb;
        return sortBy === "newest" ? ha - hb : hb - ha;
      }
      if (sortBy === "company") return a.company.localeCompare(b.company);
      if (sortBy === "score") return (b.score ?? -1) - (a.score ?? -1);
      // best match: today's jobs first, then how many of the user's skills the job asks for, then the AI score
      return (
        Number(isNewToday(b)) - Number(isNewToday(a)) ||
        b.skill_matches.length - a.skill_matches.length ||
        (b.score ?? -1) - (a.score ?? -1)
      );
    });
  }, [all, filter, minScore, query, hideScam, onlyRemote, onlyFresh, onlyToday, sortBy]);

  const todayCount = useMemo(() => (all ?? []).filter(isNewToday).length, [all]);
  const scamCount = useMemo(() => (all ?? []).filter((j) => j.trust?.level === "scam").length, [all]);
  const previewIdx = useMemo(() => (previewId === null ? -1 : visible.findIndex((j) => j.id === previewId)), [previewId, visible]);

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
      const updated = await Promise.all(ids.map((id) => api.setStatus(id, status)));
      const map = new Map(updated.map((j) => [j.id, j]));
      setAll((prev) => (prev ?? []).map((j) => (map.has(j.id) ? { ...j, ...map.get(j.id)! } : j)));
      toast(`${ids.length} ${ids.length === 1 ? "job" : "jobs"} moved to ${TAB_LABEL[status]}`);
      setSelectedIds(new Set());
      setSelectMode(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bulk update failed", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        subtitle="Every job found for you. Open one to score it, tailor your resume and apply."
        actions={
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
              <Plus className="h-4 w-4" /> Add a job
            </button>
            <Link href="/portals#alerts" className={buttonClass("secondary", "sm")}>
              <Inbox className="h-4 w-4" /> Import alerts
            </Link>
          </div>
        }
      />
      {adding && <AddJob onClose={() => setAdding(false)} />}

      <div className="card flex flex-col gap-4 p-4 sm:p-5">
        {/* phones: search and the view switch on one row, score and sort side by side (equal width) below */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:gap-3">
          <div className="col-span-2 flex min-w-0 flex-1 gap-2 sm:gap-3">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search jobs"
                title="Search title, company or location"
                aria-label="Search title, company or location"
                className="focus-ring h-10 w-full rounded-xl border border-border bg-background pr-8 pl-10 text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex h-10 shrink-0 items-center rounded-xl border border-border bg-background p-1">
              <button
                type="button"
                onClick={() => setCompact(false)}
                title="Card view"
                aria-label="Card view"
                className={`rounded-lg p-1.5 transition ${!compact ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setCompact(true)}
                title="Compact list view"
                aria-label="Compact list view"
                className={`rounded-lg p-1.5 transition ${compact ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
          <select
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            className="focus-ring h-10 min-w-0 rounded-xl border border-border bg-background px-2 text-sm sm:px-3"
            aria-label="Minimum AI match score"
          >
            {[0, 40, 60, 75, 85].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Any AI score" : `Score ${n}+`}
              </option>
            ))}
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            className="focus-ring h-10 min-w-0 rounded-xl border border-border bg-background px-2 text-sm sm:px-3"
            aria-label="Sort jobs"
          >
            <option value="match">Best match</option>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="score">Top AI score</option>
            <option value="company">Company A–Z</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {todayCount > 0 && (
              <FilterPill active={onlyToday} onClick={() => setOnlyToday((v) => !v)}>
                New today ({todayCount})
              </FilterPill>
            )}
            <FilterPill active={onlyFresh} onClick={() => setOnlyFresh((v) => !v)}>
              Posted in 48 hours
            </FilterPill>
            <FilterPill active={onlyRemote} onClick={() => setOnlyRemote((v) => !v)}>
              Remote only
            </FilterPill>
            <FilterPill active={hideScam} onClick={() => setHideScam((v) => !v)}>
              Hide scam risk{scamCount > 0 ? ` (${scamCount})` : ""}
            </FilterPill>
            {(filter !== "all" || minScore > 0 || query || hideScam || onlyRemote || onlyFresh || onlyToday) && (
              <button
                type="button"
                onClick={() => {
                  setFilter("all");
                  setMinScore(0);
                  setQuery("");
                  setHideScam(false);
                  setOnlyRemote(false);
                  setOnlyFresh(false);
                  setOnlyToday(false);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted hover:border-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" /> Reset filters
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds(new Set());
            }}
            className={`text-xs font-medium transition ${
              selectMode ? "text-accent" : "text-muted hover:text-foreground"
            }`}
          >
            {selectMode ? "Done selecting" : "Select multiple"}
          </button>
        </div>

        <div className="flex flex-wrap gap-1 border-t border-border pt-3">
          {TAB_ORDER.filter((s) => s === "all" || s === "new" || s === filter || (counts[s] ?? 0) > 0).map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`focus-ring flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition sm:min-h-0 ${
                filter === s ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {TAB_LABEL[s]}
              <span
                className={`rounded-md px-1.5 text-xs tabular-nums ${filter === s ? "bg-accent/15" : "bg-surface-2"}`}
              >
                {counts[s] ?? 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      {selectMode && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-foreground/30 bg-surface-2/60 px-4 py-3">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-semibold tabular-nums">{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(visible.slice(0, shown).map((j) => j.id)))}
              className="text-xs font-medium text-accent hover:underline"
            >
              Select visible ({Math.min(shown, visible.length)})
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-xs text-muted hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <Button size="sm" disabled={selectedIds.size === 0 || bulkBusy} onClick={() => applyBulk("shortlisted")}>
              <Bookmark className="h-3.5 w-3.5" /> Save
            </Button>
            <Button size="sm" disabled={selectedIds.size === 0 || bulkBusy} onClick={() => applyBulk("applied")}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark applied
            </Button>
            <Button size="sm" variant="ghost" className="col-span-2 border border-border sm:border-0" disabled={selectedIds.size === 0 || bulkBusy} onClick={() => applyBulk("skipped")}>
              <XCircle className="h-3.5 w-3.5" /> Not interested
            </Button>
          </div>
        </div>
      )}

      <ErrorBox message={error} />

      {/* card view: two columns from xl, where one card per row stretched each card across ~1100px */}
      <div className={compact ? "space-y-2.5" : "grid gap-4 xl:grid-cols-2 xl:items-start"}>
        {all === null ? (
          [0, 1, 2].map((i) => <JobCardSkeleton key={i} />)
        ) : visible.length === 0 ? (
          <div className="xl:col-span-2">
            <EmptyState icon={<Briefcase className="h-6 w-6" />} title="No jobs match these filters">
              {all.length === 0 ? "Run the agent from the Dashboard to find jobs." : "Try clearing a filter or lowering the minimum score."}
            </EmptyState>
          </div>
        ) : (
          <>
            {visible.slice(0, shown).map((j) => (
              <JobCard
                key={j.id}
                job={j}
                compact={compact}
                onPreview={(item) => setPreviewId(item.id)}
                selected={selectMode ? selectedIds.has(j.id) : undefined}
                onSelect={selectMode ? (checked) => toggleOne(j.id, checked) : undefined}
                onChange={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
              />
            ))}
            {visible.length > shown && (
              <button onClick={() => setShown((n) => n + PAGE)} className={buttonClass("secondary", "md", "w-full xl:col-span-2")}>
                Show {Math.min(PAGE, visible.length - shown)} more ({visible.length - shown} left)
              </button>
            )}
          </>
        )}
      </div>

      <SafeSection name="Job details">
        <JobDrawer
          jobId={previewId}
          hasPrev={previewIdx > 0}
          hasNext={previewIdx >= 0 && previewIdx < visible.length - 1}
          onPrev={() => previewIdx > 0 && setPreviewId(visible[previewIdx - 1].id)}
          onNext={() => previewIdx >= 0 && previewIdx < visible.length - 1 && setPreviewId(visible[previewIdx + 1].id)}
          onClose={() => setPreviewId(null)}
          onChange={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
        />
      </SafeSection>
    </div>
  );
}

function FilterPill({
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
      className={`focus-ring rounded-full border px-3.5 py-2 text-sm font-medium transition sm:px-3 sm:py-1 sm:text-xs ${
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-background text-muted hover:border-foreground/30 hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
