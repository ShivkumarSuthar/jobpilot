"use client";

import { AlarmClock, Bookmark, MailCheck, MessagesSquare, Send, Trophy, Users, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { FollowUps } from "@/components/FollowUps";
import { interviewTabHref } from "@/components/InterviewPrep";
import { useToast } from "@/components/Toast";
import { buttonClass, CompanyAvatar, ErrorBox, PageHeader, ScoreRing, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { Job, JobStatus } from "@/lib/types";

const COLUMNS: { status: JobStatus; label: string; icon: ReactNode; bar: string }[] = [
  { status: "shortlisted", label: "Shortlisted", icon: <Bookmark />, bar: "bg-neutral-500" },
  { status: "applied", label: "Applied", icon: <Send />, bar: "bg-neutral-500" },
  { status: "interview", label: "Interview", icon: <Users />, bar: "bg-neutral-500" },
  { status: "offer", label: "Offer", icon: <Trophy />, bar: "bg-neutral-500" },
  { status: "rejected", label: "Rejected", icon: <XCircle />, bar: "bg-neutral-500" },
];

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

export default function TrackerPage() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<JobStatus | null>(null);
  const [due, setDue] = useState<Set<number>>(new Set()); // follow-up due (from the backend's rules)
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

  const followUps = due.size;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Application tracker"
        subtitle="Drag cards between columns to update their status."
        actions={
          followUps > 0 && (
            <span className="inline-flex items-center gap-2 rounded-full bg-neutral-500/10 px-3 py-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300">
              <AlarmClock className="h-4 w-4" /> {followUps} need a follow-up
            </span>
          )
        }
      />
      <ErrorBox message={error} />
      <FollowUps refreshKey={refresh} onSent={() => setRefresh((n) => n + 1)} />

      <div className="flex snap-x gap-3 overflow-x-auto pb-4">
        {COLUMNS.map((col) => {
          const items = (jobs ?? []).filter((j) => j.status === col.status);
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
              className={`flex min-w-[200px] flex-1 snap-start flex-col rounded-2xl border bg-surface-2/60 transition ${
                over === col.status ? "border-accent bg-accent-soft/60" : "border-border"
              }`}
            >
              <header className="flex items-center gap-2 px-4 pt-4 pb-3">
                <span className={`h-2 w-2 rounded-full ${col.bar}`} />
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
                      {days !== null && (
                        <p
                          className={`mt-3 flex items-center gap-1.5 text-xs ${
                            followUp ? "font-medium text-neutral-600 dark:text-neutral-400" : "text-muted"
                          }`}
                        >
                          {followUp && <AlarmClock className="h-3.5 w-3.5" />}
                          {followUp ? "No answer yet: follow up (see above)" : days === 0 ? "Moved today" : `${days}d in this stage`}
                        </p>
                      )}
                      {job.status === "applied" && (
                        <button
                          onClick={() => toggleReplied(job)}
                          aria-pressed={!!job.replied_at}
                          className={buttonClass(job.replied_at ? "primary" : "soft", "sm", "mt-3 w-full")}
                        >
                          <MailCheck className="h-3.5 w-3.5" /> {job.replied_at ? "They replied" : "Got a reply?"}
                        </button>
                      )}
                      {job.status === "interview" && (
                        <Link
                          href={interviewTabHref(job.id)}
                          className={buttonClass("soft", "sm", "mt-3 w-full")}
                        >
                          <MessagesSquare className="h-3.5 w-3.5" /> Interview prep
                        </Link>
                      )}
                      {/* keyboard / touch fallback for drag and drop */}
                      <select
                        value={job.status}
                        onChange={(e) => move(job.id, e.target.value as JobStatus)}
                        className="mt-2.5 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs lg:hidden"
                        aria-label="Move to"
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
    </div>
  );
}
