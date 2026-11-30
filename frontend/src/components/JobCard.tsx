"use client";

import { ArrowUpRight, Bookmark, Check, Clock, Eye, MapPin, ThumbsDown, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useTask } from "@/lib/tasks";
import type { Job, JobStatus } from "@/lib/types";
import { useToast } from "./Toast";
import { TrustBadge } from "./Trust";
import { agoLabel, FRESH_HOURS, isNewToday, postedHoursAgo } from "@/lib/freshness";
import { buttonClass, Chip, CompanyAvatar, ScoreRing, StatusBadge } from "./ui";

/* A small square icon button with a tooltip (Quick view, Save, Not interested). */
function IconBtn({ label, onClick, active, busy, children }: { label: string; onClick: () => void; active?: boolean; busy?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`focus-ring flex h-8 w-8 items-center justify-center rounded-lg border transition disabled:opacity-50 ${
        active ? "border-foreground bg-foreground text-background" : "border-border text-muted hover:border-foreground/40 hover:text-foreground"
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
  function score() {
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
      title="Score this job against your resume (uses coins)"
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
  return <span className="rounded-md bg-foreground px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-background uppercase">New today</span>;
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
    return (
      <article
        className={`card fade-up flex flex-wrap items-center gap-3 px-4 py-3 transition hover:border-accent/40 ${selected ? "border-accent ring-1 ring-accent/30" : ""
          }`}
      >
        {onSelect && (
          <input
            type="checkbox"
            checked={!!selected}
            onChange={(e) => onSelect(e.target.checked)}
            aria-label={`Select ${job.title}`}
            className="h-4 w-4 shrink-0 cursor-pointer accent-current"
          />
        )}
        <CompanyAvatar name={job.company} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Link href={`/jobs/${job.id}`} className="truncate text-sm font-semibold hover:text-accent" title={job.title}>
              {job.title}
            </Link>
            <NewToday job={job} />
            {job.status !== "new" && <StatusBadge status={job.status} />}
            <TrustBadge job={job} />
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
            <span className="font-medium text-foreground/80">{job.company}</span>
            <span>{job.location || "Location n/a"}</span>
            {job.salary && <span>{job.salary}</span>}
            <PostedAgo job={job} />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {job.score === null ? <GetScore job={job} onChange={onChange} small /> : <ScoreRing score={job.score} size={40} />}
          <IconBtn
            label={isShortlisted ? "Saved (click to remove)" : "Save for later"}
            active={isShortlisted}
            busy={busy !== null}
            onClick={() => mark(isShortlisted ? "new" : "shortlisted")}
          >
            <Bookmark className={`h-4 w-4 ${isShortlisted ? "fill-current" : ""}`} />
          </IconBtn>
          {onPreview && (
            <IconBtn label="Quick view" onClick={() => onPreview(job)}>
              <Eye className="h-4 w-4" />
            </IconBtn>
          )}
          <Link href={`/jobs/${job.id}`} className={buttonClass("primary", "sm")}>
            Open
          </Link>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`card fade-up group p-5 transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-[var(--shadow-lg)] ${selected ? "border-accent ring-1 ring-accent/30" : ""
        }`}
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
        <CompanyAvatar name={job.company} size={48} />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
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
            {job.score === null ? <GetScore job={job} onChange={onChange} /> : <ScoreRing score={job.score} />}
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

          {job.reason && <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-foreground/85">{job.reason}</p>}

          {(job.matching.length > 0 || job.missing.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {job.matching.slice(0, 5).map((s) => (
                <Chip key={`m-${s}`} tone="good">
                  <Check className="h-3 w-3" /> {s}
                </Chip>
              ))}
              {job.missing.slice(0, 3).map((s) => (
                <Chip key={`x-${s}`} tone="bad">
                  <X className="h-3 w-3" /> {s}
                </Chip>
              ))}
            </div>
          )}
          {job.score === null && job.skill_matches.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {job.skill_matches.slice(0, 6).map((s) => (
                <Chip key={s}>{s}</Chip>
              ))}
            </div>
          )}

          <div className="mt-4 flex items-center gap-2 border-t border-border pt-4">
            <Link href={`/jobs/${job.id}`} className={buttonClass("primary", "sm")}>
              Open job
            </Link>
            {onPreview && (
              <IconBtn label="Quick view" onClick={() => onPreview(job)}>
                <Eye className="h-4 w-4" />
              </IconBtn>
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
              <a href={job.url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost", "sm", "ml-auto")}>
                Apply <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function PostedAgo({ job }: { job: Job }) {
  const h = postedHoursAgo(job);
  if (h === null) return null;
  const fresh = h <= FRESH_HOURS;
  return (
    <span className={`inline-flex items-center gap-1 ${fresh ? "font-semibold text-foreground" : ""}`}>
      <Clock className="h-3.5 w-3.5" />
      {agoLabel(h)}
    </span>
  );
}
