"use client";

import {
  AlarmClock,
  Bookmark,
  Columns3,
  List,
  MailCheck,
  MessagesSquare,
  Plus,
  Search,
  Send,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AddJob } from "@/components/AddJob";
import { FollowUps } from "@/components/FollowUps";
import { interviewTabHref } from "@/components/InterviewPrep";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, CompanyAvatar, ErrorBox, PageHeader, ScoreRing, Skeleton, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import type { Job, JobStatus } from "@/lib/types";

const COLUMNS: { status: JobStatus; label: string; icon: ReactNode; bar: string }[] = [
  { status: "shortlisted", label: "Shortlisted", icon: <Bookmark />, bar: "bg-neutral-500" },
  { status: "applied", label: "Applied", icon: <Send />, bar: "bg-neutral-500" },
  { status: "interview", label: "Interview", icon: <Users />, bar: "bg-neutral-500" },
  { status: "offer", label: "Offer", icon: <Trophy />, bar: "bg-foreground" },
  { status: "rejected", label: "Rejected", icon: <XCircle />, bar: "bg-neutral-400" },
];

const TRACKED_SET = new Set<JobStatus>(COLUMNS.map((c) => c.status));

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

export default function TrackerPage() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<JobStatus | null>(null);
  const [due, setDue] = useState<Set<number>>(new Set());
  const [view, setView] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const toast = useToast();

  useEffect(() => {
    api.jobs().then(setJobs).catch((e) => (setError(e.message), setJobs([])));
  }, [refresh]);
  useEffect(() => {
    api
      .followups()
      .then((f) => setDue(new Set(f.map((x) => x.job.id))))
      .catch(() => {});
  }, [refresh, jobs?.length]);

  async function move(id: number, status: JobStatus) {
    const job = jobs?.find((j) => j.id === id);
    if (!job || job.status === status) return;
    const prev = jobs;
    setJobs((js) => (js ?? []).map((j) => (j.id === id ? { ...j, status, status_at: new Date().toISOString() } : j)));
    try {
      await api.setStatus(id, status);
      toast(`Moved to ${status}`);
      setRefresh((n) => n + 1);
    } catch (e) {
      setJobs(prev);
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  async function toggleReplied(job: Job) {
    const on = !job.replied_at;
    try {
      const updated = await api.setReplied(job.id, on);
      setJobs((js) => (js ?? []).map((j) => (j.id === job.id ? { ...j, replied_at: updated.replied_at } : j)));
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

  const followUps = due.size;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Application tracker"
        subtitle="Drag cards, switch to list view, or move stages directly."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {followUps > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-500/10 px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                <AlarmClock className="h-3.5 w-3.5" /> {followUps} follow-up{followUps > 1 ? "s" : ""} due
              </span>
            )}
            <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add application
            </Button>
          </div>
        }
      />
      {adding && (
        <AddJob
          onClose={() => {
            setAdding(false);
            setRefresh((n) => n + 1);
          }}
        />
      )}
      <ErrorBox message={error} />
      <FollowUps refreshKey={refresh} onSent={() => setRefresh((n) => n + 1)} />

      {/* Pipeline summary strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {COLUMNS.map((col) => {
          const count = filtered.filter((j) => j.status === col.status).length;
          return (
            <div key={col.status} className="card flex items-center justify-between px-3.5 py-2.5">
              <span className="flex items-center gap-2 text-xs font-medium text-muted">
                <span className={`h-2 w-2 rounded-full ${col.bar}`} />
                {col.label}
              </span>
              <span className="text-base font-semibold tabular-nums">{jobs ? count : "–"}</span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter company or role..."
            className="focus-ring h-9 w-full rounded-xl border border-border bg-surface pr-3 pl-9 text-sm"
          />
        </div>
        <div className="flex items-center rounded-xl border border-border bg-surface p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setView("board")}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
              view === "board" ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            <Columns3 className="h-3.5 w-3.5" /> Board
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
              view === "list" ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            <List className="h-3.5 w-3.5" /> List
          </button>
        </div>
      </div>

      {jobs && !jobs.some((j) => j.status !== "new" && j.status !== "skipped") && (
        <div className="rounded-xl border border-border bg-surface-2/60 px-4 py-3 text-sm">
          <b>Your tracker is empty.</b> Jobs land here when you press <b>Shortlist</b> or <b>Mark applied</b> on a job
          (Dashboard or <Link href="/jobs" className="font-medium underline">Jobs</Link>), or when you add one with{" "}
          <b>Add application</b>. Then drag a card along as things move: Applied → Interview → Offer.
        </div>
      )}

      {view === "board" ? (
        <div className="flex snap-x gap-3 overflow-x-auto pb-4">
          {COLUMNS.map((col) => {
            const items = filtered.filter((j) => j.status === col.status);
            return (
              <section
                key={col.status}
                onDragOver={(e) => (e.preventDefault(), setOver(col.status))}
                onDragLeave={() => setOver(null)}
                onDrop={() => {
                  if (dragId !== null) move(dragId, col.status);
                  setDragId(null);
                  setOver(null);
                }}
                className={`flex min-w-[220px] flex-1 snap-start flex-col rounded-2xl border bg-surface-2/60 transition ${
                  over === col.status ? "border-accent bg-accent-soft/60" : "border-border"
                }`}
              >
                <header className="flex items-center gap-2 px-4 pt-4 pb-3">
                  <span className={`h-2.5 w-2.5 rounded-full ${col.bar}`} />
                  <span className="text-sm font-semibold">{col.label}</span>
                  <span className="ml-auto rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted tabular-nums">
                    {jobs ? items.length : "–"}
                  </span>
                </header>

                <div className="flex min-h-40 flex-1 flex-col gap-2.5 px-3 pb-3">
                  {jobs === null && <Skeleton className="h-24 !rounded-xl" />}
                  {items.map((job) => {
                    const days = daysSince(job.status_at);
                    const followUp = due.has(job.id);
                    return (
                      <div
                        key={job.id}
                        draggable
                        onDragStart={() => setDragId(job.id)}
                        onDragEnd={() => setDragId(null)}
                        className={`card cursor-grab p-3.5 transition active:cursor-grabbing hover:border-accent/40 ${
                          dragId === job.id ? "opacity-40" : ""
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <CompanyAvatar name={job.company} size={32} />
                          <div className="min-w-0 flex-1">
                            <Link href={`/jobs/${job.id}`} className="line-clamp-2 text-sm leading-snug font-medium hover:text-accent">
                              {job.title}
                            </Link>
                            <p className="mt-0.5 truncate text-xs text-muted">{job.company}</p>
                          </div>
                          <ScoreRing score={job.score} size={36} />
                        </div>
                        {job.notes && (
                          <p className="mt-2 line-clamp-2 rounded-lg bg-surface-2/80 px-2.5 py-1.5 text-xs text-muted">
                            {job.notes}
                          </p>
                        )}
                        {days !== null && (
                          <p
                            className={`mt-2.5 flex items-center gap-1.5 text-xs ${
                              followUp ? "font-medium text-foreground" : "text-muted"
                            }`}
                          >
                            {followUp && <AlarmClock className="h-3.5 w-3.5" />}
                            {followUp ? "Follow up due" : days === 0 ? "Moved today" : `${days}d in this stage`}
                          </p>
                        )}
                        {job.status === "applied" && (
                          <button
                            onClick={() => toggleReplied(job)}
                            aria-pressed={!!job.replied_at}
                            className={buttonClass(job.replied_at ? "primary" : "soft", "sm", "mt-2.5 w-full")}
                          >
                            <MailCheck className="h-3.5 w-3.5" /> {job.replied_at ? "They replied" : "Got a reply?"}
                          </button>
                        )}
                        {job.status === "interview" && (
                          <Link href={interviewTabHref(job.id)} className={buttonClass("soft", "sm", "mt-2.5 w-full")}>
                            <MessagesSquare className="h-3.5 w-3.5" /> Interview prep
                          </Link>
                        )}
                        <select
                          value={job.status}
                          onChange={(e) => move(job.id, e.target.value as JobStatus)}
                          className="focus-ring mt-2.5 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-muted hover:text-foreground"
                          aria-label="Move to stage"
                        >
                          {COLUMNS.map((c) => (
                            <option key={c.status} value={c.status}>
                              {c.label}
                            </option>
                          ))}
                          <option value="skipped">Skipped</option>
                        </select>
                      </div>
                    );
                  })}
                  {jobs && items.length === 0 && (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 text-xs text-muted [&_svg]:mb-2 [&_svg]:h-5 [&_svg]:w-5">
                      {col.icon}
                      Drop jobs here
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="card divide-y divide-border overflow-hidden">
          {jobs === null ? (
            <div className="p-5">
              <Skeleton className="h-32" />
            </div>
          ) : listItems.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted">No applications in your tracker yet.</p>
          ) : (
            listItems.map((job) => {
              const days = daysSince(job.status_at);
              return (
                <div key={job.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5">
                  <CompanyAvatar name={job.company} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/jobs/${job.id}`} className="truncate text-sm font-semibold hover:text-accent">
                        {job.title}
                      </Link>
                      <StatusBadge status={job.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                      {days !== null ? ` · ${days === 0 ? "today" : `${days}d ago`}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {job.status === "applied" && (
                      <Button size="sm" variant={job.replied_at ? "primary" : "soft"} onClick={() => toggleReplied(job)}>
                        <MailCheck className="h-3.5 w-3.5" /> {job.replied_at ? "Replied" : "Got a reply?"}
                      </Button>
                    )}
                    {job.status === "interview" && (
                      <Link href={interviewTabHref(job.id)} className={buttonClass("soft", "sm")}>
                        <MessagesSquare className="h-3.5 w-3.5" /> Prep
                      </Link>
                    )}
                    <select
                      value={job.status}
                      onChange={(e) => move(job.id, e.target.value as JobStatus)}
                      className="focus-ring h-8 rounded-lg border border-border bg-background px-2 text-xs"
                      aria-label="Move to stage"
                    >
                      {COLUMNS.map((c) => (
                        <option key={c.status} value={c.status}>
                          {c.label}
                        </option>
                      ))}
                      <option value="skipped">Skipped</option>
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
