"use client";

import { Bookmark, Briefcase, CheckCircle2, Inbox, LayoutGrid, List, Plus, Search, SlidersHorizontal, X, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { JobCard, JobList } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, EmptyState, ErrorBox, JobCardSkeleton, PageHeader, Tabs } from "@/components/ui";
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
const SORT_OPTIONS: [SortBy, string][] = [
  ["match", "Best match"],
  ["newest", "Newest first"],
  ["oldest", "Oldest first"],
  ["score", "Top AI score"],
  ["company", "Company A–Z"],
];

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
  const [filtersOpen, setFiltersOpen] = useState(false);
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

  const activeFilters: { label: string; clear: () => void }[] = [
    ...(query ? [{ label: `"${query}"`, clear: () => setQuery("") }] : []),
    ...(minScore > 0 ? [{ label: `Score ${minScore}+`, clear: () => setMinScore(0) }] : []),
    ...(onlyToday ? [{ label: "New today", clear: () => setOnlyToday(false) }] : []),
    ...(onlyFresh ? [{ label: "Posted in 48h", clear: () => setOnlyFresh(false) }] : []),
    ...(onlyRemote ? [{ label: "Remote", clear: () => setOnlyRemote(false) }] : []),
    ...(hideScam ? [{ label: "No scam risk", clear: () => setHideScam(false) }] : []),
  ];

  const rows =
    all === null ? null : visible.slice(0, shown).map((j) => (
      <JobCard
        key={j.id}
        job={j}
        compact={compact}
        onPreview={(item) => setPreviewId(item.id)}
        selected={selectMode ? selectedIds.has(j.id) : undefined}
        onSelect={selectMode ? (checked) => toggleOne(j.id, checked) : undefined}
        onChange={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
      />
    ));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        subtitle="Every job found for you. Open one to score it, tailor your resume and apply."
        actions={
          <div className="flex items-center gap-2">
            <Link href="/portals#alerts" className={buttonClass("ghost", "sm", "w-10 !px-0 sm:w-auto sm:!px-3")} title="Import job-alert emails">
              <Inbox className="h-4 w-4" />
              <span className="hidden sm:inline">Import alerts</span>
            </Link>
            <button onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
              <Plus className="h-4 w-4" /> Add job
            </button>
          </div>
        }
      />
      {adding && <AddJob onClose={() => setAdding(false)} />}

      {/* 1. the stage tabs: the main way to slice this page */}
      <Tabs
        label="Job status"
        value={filter}
        onChange={setFilter}
        tabs={TAB_ORDER.filter((t) => t === "all" || t === "new" || t === filter || (counts[t] ?? 0) > 0).map((t) => ({
          id: t,
          label: TAB_LABEL[t],
          badge: (
            <span
              className={`rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums ${
                filter === t ? "bg-foreground text-background" : "bg-surface-2 text-muted"
              }`}
            >
              {counts[t] ?? 0}
            </span>
          ),
        }))}
      />

      {/* 2. one toolbar line: search, Filters (score, sort, toggles live inside), view */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, company, city"
              aria-label="Search title, company or location"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-surface pr-8 pl-9 text-sm placeholder:text-muted/70 sm:h-9"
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
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            className="focus-ring hidden h-9 rounded-xl border border-border bg-surface px-3 text-sm sm:block"
            aria-label="Sort jobs"
          >
            {SORT_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className={`focus-ring inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition sm:h-9 ${
              filtersOpen || activeFilters.length ? "border-foreground/40 bg-surface-2 text-foreground" : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilters.length > 0 && (
              <span className="rounded-full bg-foreground px-1.5 text-[11px] font-semibold text-background tabular-nums">{activeFilters.length}</span>
            )}
          </button>
          <div className="flex h-10 shrink-0 items-center rounded-xl bg-surface-2 p-1 sm:h-9" role="group" aria-label="View">
            {(
              [
                [false, "Cards", LayoutGrid],
                [true, "List", List],
              ] as const
            ).map(([isList, label, Icon]) => (
              <button
                key={label}
                type="button"
                onClick={() => setCompact(isList)}
                title={`${label} view`}
                aria-label={`${label} view`}
                aria-pressed={compact === isList}
                className={`flex h-full items-center rounded-lg px-2 transition ${
                  compact === isList ? "bg-surface text-foreground shadow-[var(--shadow)]" : "text-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>

        {filtersOpen && (
          <div className="card grid gap-4 p-4 sm:grid-cols-[auto_auto_1fr] sm:items-end">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted">AI match score</span>
              <select
                value={minScore}
                onChange={(e) => setMinScore(Number(e.target.value))}
                className="focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm sm:h-9"
              >
                {[0, 40, 60, 75, 85].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "Any score" : `${n} and above`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:hidden">
              <span className="mb-1.5 block text-xs font-medium text-muted">Sort by</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
              >
                {SORT_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-muted">Show only</span>
              <div className="flex flex-wrap gap-2">
                {todayCount > 0 && (
                  <FilterPill active={onlyToday} onClick={() => setOnlyToday((v) => !v)}>
                    New today ({todayCount})
                  </FilterPill>
                )}
                <FilterPill active={onlyFresh} onClick={() => setOnlyFresh((v) => !v)}>
                  Posted in 48 hours
                </FilterPill>
                <FilterPill active={onlyRemote} onClick={() => setOnlyRemote((v) => !v)}>
                  Remote
                </FilterPill>
                <FilterPill active={hideScam} onClick={() => setHideScam((v) => !v)}>
                  Hide scam risk{scamCount > 0 ? ` (${scamCount})` : ""}
                </FilterPill>
              </div>
            </div>
          </div>
        )}

        {/* 3. what is filtered, removable one by one; then the count and Select */}
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <span className="tabular-nums">
            {all === null ? "Loading…" : `${visible.length.toLocaleString("en-IN")} ${visible.length === 1 ? "job" : "jobs"}`}
          </span>
          {activeFilters.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={f.clear}
              className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pr-1.5 pl-2.5 text-xs font-medium text-foreground hover:bg-border"
              aria-label={`Remove filter: ${f.label}`}
            >
              {f.label} <X className="h-3 w-3" />
            </button>
          ))}
          {activeFilters.length > 1 && (
            <button type="button" onClick={() => activeFilters.forEach((f) => f.clear())} className="text-xs font-medium underline hover:text-foreground">
              Clear all
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds(new Set());
            }}
            className={`ml-auto text-[13px] font-medium transition ${selectMode ? "text-foreground underline" : "hover:text-foreground"}`}
          >
            {selectMode ? "Done" : "Select"}
          </button>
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
      <div className={compact ? "space-y-3" : "grid gap-4 xl:grid-cols-2 xl:items-start"}>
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
            {compact ? <JobList>{rows}</JobList> : rows}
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
          position={previewIdx >= 0 ? previewIdx + 1 : undefined}
          total={visible.length}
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
          ? "border-foreground/50 bg-surface-2 text-foreground"
          : "border-border bg-background text-muted hover:border-foreground/30 hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
