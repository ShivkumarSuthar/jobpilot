"use client";

import { ShareTag } from "@/components/ShareTag";
import { ArrowUpRight, Bookmark, ChevronRight, Clock, Eye, MapPin, ThumbsDown, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { Job, JobStatus } from "@/lib/types";
import { useToast } from "./Toast";
import { TrustBadge } from "./Trust";
import { agoLabel, FRESH_HOURS, isNewToday, postedHoursAgo } from "@/lib/freshness";
import { buttonClass, CompanyAvatar, ScoreRing, StatusBadge } from "./ui";

/* A small square icon button with a tooltip (Quick view, Save, Not interested). */
function IconBtn({
  label,
  onClick,
  active,
  busy,
  quiet,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  busy?: boolean;
  /** borderless (rows in a list); the bordered look is for cards */
  quiet?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-50 sm:h-9 sm:w-9 ${
        quiet
          ? active
            ? "text-foreground hover:bg-surface-2"
            : "text-muted hover:bg-surface-2 hover:text-foreground"
          : `border ${active ? "border-foreground bg-foreground text-background" : "border-border text-muted hover:border-foreground/40 hover:text-foreground"}`
      }`}
    >
      {children}
    </button>
  );
}

/* The job has no AI score yet: offer to get one (an empty ring looked broken). Costs coins (shown on hover). */
function GetScore({ job, onChange, small = false }: { job: Job; onChange?: (job: Job) => void; small?: boolean }) {
  const toast = useToast();
  // A background task (lib/tasks.ts): keeps going if the user leaves the list, never charged twice.
  const task = useTask<Job>(`job:${job.id}:score`, {
    onDone: (j, late) => {
      onChange?.(j);
      if (!late) toast("Scored against your resume");
    },
    // not enough coins opens the coins popup (api.ts); other problems say why
    onError: (message, status) => {
      if (status !== 402) toast(message, "error");
    },
  });
  const busy = task.running;
  async function score() {
    const ok = await confirmCoinAction({ kinds: ["score"], action: `AI match score for ${job.title}` });
    if (!ok) return;
    task.run(() => api.scoreJob(job.id), {
      label: "AI match score",
      doneMessage: `AI match score for ${job.title} is ready`,
      href: `/jobs/${job.id}`,
    });
  }
  return (
    <button
      type="button"
      onClick={score}
      disabled={busy}
      title="Score this job against your resume (uses sparks)"
      className={`focus-ring shrink-0 rounded-full border border-dashed border-border font-medium text-muted transition hover:border-foreground hover:text-foreground disabled:opacity-60 ${
        small ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
      }`}
    >
      {busy ? "Scoring..." : "Get AI score"}
    </button>
  );
}

/** "New today": found by today's search. */
function NewToday({ job }: { job: Job }) {
  if (!isNewToday(job)) return null;
  return <span className="rounded-md bg-foreground px-1.5 py-px text-[10px] leading-4 font-semibold tracking-wide text-background uppercase">New</span>;
}

export function JobCard({
  job,
  onChange,
  onPreview,
  compact = false,
  selected,
  onSelect,
}: {
  job: Job;
  onChange?: (job: Job) => void;
  onPreview?: (job: Job) => void;
  compact?: boolean;
  selected?: boolean;
  onSelect?: (checked: boolean) => void;
}) {
  const [busy, setBusy] = useState<JobStatus | null>(null);
  const toast = useToast();

  async function mark(status: JobStatus) {
    setBusy(status);
    try {
      onChange?.(await api.setStatus(job.id, status));
      const msg =
        status === "applied"
          ? `Marked "${job.title}" as applied`
          : status === "shortlisted"
            ? `Saved "${job.title}" to shortlist`
            : status === "new"
              ? "Removed from shortlist"
              : "Hidden. You'll find it under Jobs → Skipped.";
      toast(msg, status === "applied" || status === "shortlisted" ? "success" : "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  const isShortlisted = job.status === "shortlisted";

  if (compact) {
    /* A row in a list (the parent draws the frame: <JobList>). The whole row opens the job; the small controls
       on the right sit above that link. Phones: details on top, the controls on a line underneath. */
    return (
      <article
        className={`group relative px-4 py-3.5 transition-colors hover:bg-surface-2/60 sm:px-5 ${selected ? "bg-accent-soft/60" : ""}`}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
            {onSelect && (
              <input
                type="checkbox"
                checked={!!selected}
                onChange={(e) => onSelect(e.target.checked)}
                aria-label={`Select ${job.title}`}
                className="relative z-10 mt-1 h-5 w-5 shrink-0 cursor-pointer accent-current sm:mt-0 sm:h-4 sm:w-4"
              />
            )}
            <CompanyAvatar name={job.company} size={40} />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <Link
                  href={`/jobs/${job.id}`}
                  className="line-clamp-2 text-[14.5px] font-semibold tracking-tight after:absolute after:inset-0 after:content-[''] sm:line-clamp-1"
                  title={job.title}
                >
                  {job.title}
                </Link>
                <span className="hidden shrink-0 sm:inline-flex">
                  <NewToday job={job} />
                </span>
                <ShareTag job={job} className="relative z-[1]" />
              </div>
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-muted">
                <span className="truncate font-medium text-foreground/80">{job.company}</span>
                <Dot />
                <span className="truncate">{job.location || "Location n/a"}</span>
                {job.salary && (
                  <>
                    <Dot />
                    <span>{job.salary}</span>
                  </>
                )}
                <PostedAgo job={job} dot />
              </div>
              <div className="relative z-10 mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
                {isNewToday(job) && (
                  <span className="sm:hidden">
                    <NewToday job={job} />
                  </span>
                )}
                {job.status !== "new" && <StatusBadge status={job.status} />}
                <TrustBadge job={job} />
              </div>
            </div>
            {job.score !== null && (
              <div className="shrink-0 sm:hidden">
                <ScoreRing score={job.score} size={40} />
              </div>
            )}
          </div>
          <div className="relative z-10 flex items-center gap-1.5 pl-[52px] sm:shrink-0 sm:pl-0">
            {job.score === null ? (
              <GetScore job={job} onChange={onChange} small />
            ) : (
              <span className="hidden sm:block">
                <ScoreRing score={job.score} size={40} />
              </span>
            )}
            <span className="ml-auto flex items-center gap-1 sm:ml-2">
              <IconBtn
                label={isShortlisted ? "Saved (click to remove)" : "Save for later"}
                active={isShortlisted}
                busy={busy !== null}
                quiet
                onClick={() => mark(isShortlisted ? "new" : "shortlisted")}
              >
                <Bookmark className={`h-4 w-4 ${isShortlisted ? "fill-current" : ""}`} />
              </IconBtn>
              {onPreview && (
                <span className="hidden md:inline-flex">
                  <IconBtn label="Quick view" quiet onClick={() => onPreview(job)}>
                    <Eye className="h-4 w-4" />
                  </IconBtn>
                </span>
              )}
              <ChevronRight
                className="ml-1 hidden h-4 w-4 text-muted/60 transition group-hover:translate-x-0.5 group-hover:text-foreground sm:block"
                aria-hidden
              />
            </span>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`card fade-up group p-4 transition-colors sm:p-5 hover:border-border-strong ${selected ? "border-accent ring-1 ring-accent/30" : ""}`}
    >
      <div className="flex gap-4">
        {onSelect && (
          <input
            type="checkbox"
            checked={!!selected}
            onChange={(e) => onSelect(e.target.checked)}
            aria-label={`Select ${job.title}`}
            className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-current"
          />
        )}
        <span className="hidden sm:block">
          <CompanyAvatar name={job.company} size={48} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="sm:hidden">
                <CompanyAvatar name={job.company} size={36} />
              </span>
              <div className="min-w-0">
              <Link
                href={`/jobs/${job.id}`}
                className="line-clamp-2 text-[15px] font-semibold tracking-tight hover:text-accent sm:line-clamp-1"
                title={job.title}
              >
                {job.title}
              </Link>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted">
                {job.company}
                <NewToday job={job} />
              </p>
              </div>
            </div>
            {job.score === null ? (
              <div className="hidden sm:block">
                <GetScore job={job} onChange={onChange} />
              </div>
            ) : (
              <ScoreRing score={job.score} />
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {job.location || "Location n/a"}
            </span>
            {job.salary && (
              <span className="inline-flex items-center gap-1">
                <Wallet className="h-3.5 w-3.5" />
                {job.salary}
              </span>
            )}
            <PostedAgo job={job} />
            {job.source === "curated" && <span className="font-semibold text-accent">From the ApplyAlter team</span>}
            {job.status !== "new" && <StatusBadge status={job.status} />}
            <TrustBadge job={job} />
          </div>

          {/* the AI's reason and the skill-by-skill match are on the job page; the list stays scannable */}

          {job.score === null && (
            <div className="mt-3 sm:hidden">
              <GetScore job={job} onChange={onChange} />
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Link href={`/jobs/${job.id}`} className={buttonClass("primary", "sm", "flex-1 sm:h-9 sm:flex-none sm:px-4")}>
              Open job
            </Link>
            {onPreview && (
              <span className="hidden md:inline-flex">
                <IconBtn label="Quick view" onClick={() => onPreview(job)}>
                  <Eye className="h-4 w-4" />
                </IconBtn>
              </span>
            )}
            <IconBtn
              label={isShortlisted ? "Saved (click to remove)" : "Save for later"}
              active={isShortlisted}
              busy={busy !== null}
              onClick={() => mark(isShortlisted ? "new" : "shortlisted")}
            >
              <Bookmark className={`h-4 w-4 ${isShortlisted ? "fill-current" : ""}`} />
            </IconBtn>
            {job.status !== "skipped" && (
              <IconBtn label="Not interested (hide)" busy={busy !== null} onClick={() => mark("skipped")}>
                <ThumbsDown className="h-4 w-4" />
              </IconBtn>
            )}
            {job.url && (
              <a href={job.url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost", "sm", "w-full border border-border sm:ml-auto sm:h-9 sm:w-auto sm:border-0")}>
                Apply <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function PostedAgo({ job, dot = false }: { job: Job; dot?: boolean }) {
  const h = postedHoursAgo(job);
  if (h === null) return null;
  const fresh = h <= FRESH_HOURS;
  if (dot)
    return (
      <>
        <Dot />
        <span className={fresh ? "font-medium text-success" : ""}>{agoLabel(h)}</span>
      </>
    );
  return (
    <span className={`inline-flex items-center gap-1 ${fresh ? "font-semibold text-foreground" : ""}`}>
      <Clock className="h-3.5 w-3.5" />
      {agoLabel(h)}
    </span>
  );
}

function Dot() {
  return (
    <span className="text-muted/50" aria-hidden>
      ·
    </span>
  );
}

/** The frame around compact job rows: one card, rows split by hairlines. */
export function JobList({ children }: { children: React.ReactNode }) {
  return <div className="card divide-y divide-border overflow-hidden">{children}</div>;
}
