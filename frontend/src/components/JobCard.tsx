"use client";

import { ArrowUpRight, Check, CheckCircle2, Clock, MapPin, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import type { Job, JobStatus } from "@/lib/types";
import { useToast } from "./Toast";
import { TrustBadge } from "./Trust";
import { agoLabel, FRESH_HOURS, postedHoursAgo } from "@/lib/freshness";
import { Button, buttonClass, Chip, CompanyAvatar, ScoreRing, StatusBadge } from "./ui";

export function JobCard({ job, onChange }: { job: Job; onChange?: (job: Job) => void }) {
  const [busy, setBusy] = useState<JobStatus | null>(null);
  const toast = useToast();

  async function mark(status: JobStatus) {
    setBusy(status);
    try {
      onChange?.(await api.setStatus(job.id, status));
      toast(status === "applied" ? `Marked "${job.title}" as applied` : "Job skipped", status === "applied" ? "success" : "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="card fade-up group p-5 transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-[var(--shadow-lg)]">
      <div className="flex gap-4">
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
            {job.source === "curated" && <span className="font-semibold text-foreground">From the JobPilot team</span>}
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
              Open <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </article>
  );
}

function PostedAgo({ job }: { job: Job }) {
  const h = postedHoursAgo(job);
  if (h === null || h > 7 * 24) return null;
  const fresh = h <= FRESH_HOURS;
  return (
    <span className={`inline-flex items-center gap-1 ${fresh ? "font-semibold text-foreground" : ""}`}>
      <Clock className="h-3.5 w-3.5" />
      {agoLabel(h)}
    </span>
  );
}
