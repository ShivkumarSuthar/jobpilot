"use client";

import { Briefcase, Globe, Inbox, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { JobCard } from "@/components/JobCard";
import { buttonClass, EmptyState, ErrorBox, JobCardSkeleton, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { STATUSES, type Job, type JobStatus } from "@/lib/types";

type Filter = JobStatus | "all";

const PAGE = 25;

export default function JobsPage() {
  const [all, setAll] = useState<Job[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState("");
  const [hideScam, setHideScam] = useState(false);
  const [adding, setAdding] = useState(false);
  // Drawing hundreds of cards at once makes phones sluggish: show a page at a time.
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [filter, minScore, query, hideScam]);
  useEffect(() => {
    // /jobs?add=1 (from the Job portals page) opens the form straight away.
    if (new URLSearchParams(window.location.search).get("add")) setAdding(true);
  }, []);
  const [error, setError] = useState<string | null>(null);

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
    return (all ?? []).filter(
      (j) =>
        (filter === "all" || j.status === filter) &&
        (minScore === 0 || (j.score ?? 0) >= minScore) &&
        (!hideScam || j.trust?.level !== "scam") &&
        (!q || `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q)),
    );
  }, [all, filter, minScore, query, hideScam]);
  const scamCount = useMemo(() => (all ?? []).filter((j) => j.trust?.level === "scam").length, [all]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        subtitle="Every job your agent found, best match first."
        actions={
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
              <Plus className="h-4 w-4" /> Add a job
            </button>
            <Link href="/portals#alerts" className={buttonClass("secondary", "sm")}>
              <Inbox className="h-4 w-4" /> Import job alerts
            </Link>
            <Link href="/portals" className={buttonClass("secondary", "sm")}>
              <Globe className="h-4 w-4" /> Check other job sites
            </Link>
          </div>
        }
      />
      {adding && <AddJob onClose={() => setAdding(false)} />}

      <div className="card flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, company or location"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-background pr-3 pl-10 text-sm"
            />
          </div>
          <select
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            className="focus-ring h-10 rounded-xl border border-border bg-background px-3 text-sm"
            aria-label="Minimum score"
          >
            {[0, 40, 60, 75, 85].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Any match score" : `Score ${n}+`}
              </option>
            ))}
          </select>
          <label className="flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm">
            <input type="checkbox" checked={hideScam} onChange={(e) => setHideScam(e.target.checked)} className="accent-current" />
            Hide scam risk{scamCount > 0 ? ` (${scamCount})` : ""}
          </label>
        </div>

        <div className="-mx-1 flex gap-1 overflow-x-auto px-1">
          {(["all", ...STATUSES] as Filter[]).map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`focus-ring flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium capitalize transition ${
                filter === s ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {s}
              <span
                className={`rounded-md px-1.5 text-xs tabular-nums ${filter === s ? "bg-accent/15" : "bg-surface-2"}`}
              >
                {counts[s] ?? 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      <ErrorBox message={error} />

      <div className="space-y-4">
        {all === null ? (
          [0, 1, 2].map((i) => <JobCardSkeleton key={i} />)
        ) : visible.length === 0 ? (
          <EmptyState icon={<Briefcase className="h-6 w-6" />} title="No jobs match these filters">
            {all.length === 0 ? "Run the agent from the Dashboard to find jobs." : "Try a different status or score."}
          </EmptyState>
        ) : (
          <>
            {visible.slice(0, shown).map((j) => (
              <JobCard
                key={j.id}
                job={j}
                onChange={(u) => setAll((prev) => (prev ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))}
              />
            ))}
            {visible.length > shown && (
              <button onClick={() => setShown((n) => n + PAGE)} className={buttonClass("secondary", "md", "w-full")}>
                Show {Math.min(PAGE, visible.length - shown)} more ({visible.length - shown} left)
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
