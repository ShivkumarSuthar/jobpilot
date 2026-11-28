"use client";

import { ArrowUpRight, Bookmark, Check, CheckCircle2, Clock, Eye, MapPin, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import type { Job, JobStatus } from "@/lib/types";
import { useToast } from "./Toast";
import { TrustBadge } from "./Trust";
import { agoLabel, FRESH_HOURS, postedHoursAgo } from "@/lib/freshness";
import { Button, buttonClass, Chip, CompanyAvatar, ScoreRing, StatusBadge } from "./ui";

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
              : "Job skipped";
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
            <StatusBadge status={job.status} />
            <TrustBadge job={job} />
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
            <span className="font-medium text-foreground/80">{job.company}</span>
            <span>{job.location || "Location n/a"}</span>
            {job.salary && <span>{job.salary}</span>}
            <PostedAgo job={job} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ScoreRing score={job.score} size={40} />
          <button
            type="button"
            onClick={() => mark(isShortlisted ? "new" : "shortlisted")}
            disabled={busy !== null}
            title={isShortlisted ? "Remove from shortlist" : "Shortlist"}
            aria-label={isShortlisted ? "Remove from shortlist" : "Shortlist"}
            className={`focus-ring rounded-lg p-2 transition ${isShortlisted ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
          >
            <Bookmark className={`h-4 w-4 ${isShortlisted ? "fill-current" : ""}`} />
          </button>
          {job.status !== "applied" && (
            <Button size="sm" loading={busy === "applied"} onClick={() => mark("applied")}>
              Applied
            </Button>
          )}
          {onPreview && (
            <Button size="sm" variant="secondary" onClick={() => onPreview(job)}>
              <Eye className="h-3.5 w-3.5" /> Quick view
            </Button>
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
              <p className="mt-0.5 text-sm text-muted">{job.company}</p>
            </div>
            <ScoreRing score={job.score} />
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
            <StatusBadge status={job.status} />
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

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Link href={`/jobs/${job.id}`} className={buttonClass("primary", "sm")}>
              Prepare to apply
            </Link>
            {onPreview && (
              <Button size="sm" variant="secondary" onClick={() => onPreview(job)}>
                <Eye className="h-3.5 w-3.5" /> Quick view
              </Button>
            )}
            <Button
              size="sm"
              variant={isShortlisted ? "soft" : "secondary"}
              loading={busy === "shortlisted" || busy === "new"}
              onClick={() => mark(isShortlisted ? "new" : "shortlisted")}
            >
              <Bookmark className={`h-3.5 w-3.5 ${isShortlisted ? "fill-current" : ""}`} />
              {isShortlisted ? "Shortlisted" : "Shortlist"}
            </Button>
            {job.status !== "applied" && (
              <Button size="sm" loading={busy === "applied"} onClick={() => mark("applied")}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Applied
              </Button>
            )}
            {job.status !== "skipped" && (
              <Button size="sm" variant="ghost" loading={busy === "skipped"} onClick={() => mark("skipped")}>
                Skip
              </Button>
            )}
            <a
              href={job.url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("ghost", "sm", "ml-auto")}
            >
              Apply link <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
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
