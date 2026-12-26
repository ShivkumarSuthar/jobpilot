"use client";

import { ExpandableText } from "./ExpandableText";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCircle2,
  FilePenLine,
  Mail,
  MapPin,
  MessagesSquare,
  ScrollText,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { useUser } from "./Nav";
import { Portal } from "./Portal";
import { useEffect, useRef, useState } from "react";
import { useBackCloses } from "@/lib/useBackCloses";
import { api, openVerifyModal } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import { useDialogFocus } from "@/lib/useDialogFocus";
import type { Job, JobStatus } from "@/lib/types";
import { useToast } from "./Toast";
import { TrustBadge } from "./Trust";
import { LiveProgress } from "./LiveProgress";
import { Button, buttonClass, Chip, CompanyAvatar, ScoreRing, Skeleton, StatusBadge } from "./ui";

/**
 * Slide-over quick-review drawer for scanning jobs without losing scroll or filter state.
 * Supports keyboard navigation: Escape to close, Left/Right arrows for previous/next job.
 */
export function JobDrawer({
  jobId,
  position,
  total,
  hasPrev,
  hasNext,
  queueMode = false,
  onPrev,
  onNext,
  onClose,
  onChange,
}: {
  jobId: number | null;
  position?: number;
  total?: number;
  hasPrev: boolean;
  hasNext: boolean;
  queueMode?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onChange: (job: Job) => void;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<JobStatus | null>(null);
  // A background task (lib/tasks.ts): closing the preview doesn't stop it.
  const scoreTask = useTask<Job>(jobId === null ? null : `job:${jobId}:score`, {
    onDone: (scored, late) => {
      setJob((prev) => (prev && prev.id === scored.id ? scored : prev));
      onChange(scored);
      if (!late) toast("Match score updated");
    },
    onError: (message, status) => {
      if (status !== 402 && status !== 403) toast(message, "error");
    },
  });
  const scoring = scoreTask.running;
  const toast = useToast();
  const user = useUser();
  const interviewPrepEnabled = Boolean(user?.interview_prep_enabled);
  const panel = useRef<HTMLElement>(null);
  const leaving = useBackCloses(jobId !== null, onClose);
  // A link to the job page takes the sheet's place in the history (useBackCloses).
  const leave = () => {
    leaving();
    onClose();
  };
  // Stays open while Previous/Next swap the job, so focus is only moved in and back once.
  useDialogFocus(panel, jobId !== null);

  useEffect(() => {
    if (jobId === null) return;
    let active = true;
    setLoading(true);
    api
      .job(jobId)
      .then((j) => {
        if (active) setJob(j);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [jobId]);

  // The key handler reads this render's job/busy/callbacks through a ref, so the listener is added once per open
  // drawer instead of being removed and added again on every render.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKeyRef.current = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
      // A popup over the drawer (a confirm) owns the keys: Escape closes it, not the drawer too.
      if (document.querySelector(".swal2-container")) return;
      // S/X act only on the job on screen: right after Next the old job is still in state until the new one loads.
      const ready = !!job && job.id === jobId && !loading;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && hasPrev) onPrev();
      else if (e.key === "ArrowRight" && hasNext) onNext();
      else if ((e.key === "s" || e.key === "S") && ready && job && !busy) {
        e.preventDefault();
        void mark(job.status === "shortlisted" ? "new" : "shortlisted");
      } else if ((e.key === "x" || e.key === "X") && ready && !busy) {
        e.preventDefault();
        void mark("skipped");
      }
    };
  });
  useEffect(() => {
    if (jobId === null) return;
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jobId]);

  if (jobId === null) return null;

  async function mark(status: JobStatus) {
    if (!job || job.id !== jobId) return; // never the previous job while the next one loads
    setBusy(status);
    try {
      const updated = await api.setStatus(job.id, status);
      setJob((prev) => (prev ? { ...prev, status: updated.status, status_at: updated.status_at } : prev));
      onChange(updated);
      toast(
        status === "applied"
          ? `Marked "${job.title}" as applied`
          : status === "shortlisted"
            ? "Saved to shortlist"
            : status === "new"
              ? "Removed from shortlist"
              : "Skipped",
      );
      if (queueMode && (status === "skipped" || status === "shortlisted")) {
        if (hasNext) window.setTimeout(() => onNext(), 160);
        else {
          toast("All caught up for today!");
          onClose();
        }
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  }

  async function scoreNow() {
    if (!job) return;
    const j = job;
    const run = async () => {
      const ok = await confirmCoinAction({ kinds: ["score"], action: `AI match score for ${j.title}` });
      if (!ok) return;
      scoreTask.run(() => api.scoreJob(j.id), {
        label: "AI match score",
        doneMessage: `AI match score for ${j.title} is ready`,
        href: `/jobs/${j.id}`,
      });
    };
    if (user?.next_step) {
      openVerifyModal({
        step: user.next_step,
        title: j.title,
        company: j.company,
        actionLabel: "match score",
        onVerified: run,
      });
      return;
    }
    await run();
  }

  const isShortlisted = job?.status === "shortlisted";

  return (
    <Portal>
    <div
      className="modal-backdrop-in fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Quick job preview"
    >
      <aside ref={panel} className="drawer-in flex h-full w-full max-w-2xl flex-col border-l border-border bg-surface shadow-[var(--shadow-lg)]">
        {/* Top bar */}
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={onPrev}
              title="Previous job (←)"
              aria-label="Previous job"
              className="focus-ring rounded-lg border border-border p-1.5 text-muted transition hover:bg-surface-2 hover:text-foreground disabled:opacity-40"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onNext}
              title="Next job (→)"
              aria-label="Next job"
              className="focus-ring rounded-lg border border-border p-1.5 text-muted transition hover:bg-surface-2 hover:text-foreground disabled:opacity-40"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            {typeof position === "number" && typeof total === "number" && total > 0 && (
              <span className="ml-2 text-xs font-medium tabular-nums text-muted">
                Job {position} of {total}
              </span>
            )}
            <span className="ml-1 hidden text-xs text-muted [@media(hover:hover)_and_(pointer:fine)]:sm:inline">
              · Use ← / → keys
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="focus-ring rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
          {loading && (!job || job.id !== jobId) ? (
            <div className="space-y-4">
              <Skeleton className="h-16" />
              <Skeleton className="h-28" />
              <Skeleton className="h-64" />
            </div>
          ) : job ? (
            <>
              <div className="flex items-start gap-4">
                <CompanyAvatar name={job.company} size={52} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold tracking-tight sm:text-xl">{job.title}</h2>
                  <p className="mt-0.5 text-sm text-muted">{job.company}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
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
                    <StatusBadge status={job.status} />
                    <TrustBadge job={job} full />
                  </div>
                </div>
                <ScoreRing score={job.score} size={64} />
              </div>

              {/* Match summary */}
              <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold tracking-wide text-muted uppercase">Fit summary</p>
                  {job.score === null && (
                    <Button size="sm" variant="secondary" loading={scoring} onClick={scoreNow}>
                      <Sparkles className="h-3.5 w-3.5" /> Check AI match score
                    </Button>
                  )}
                </div>
                <LiveProgress
                  active={scoring}
                  compact
                  className="mt-3"
                  title="Calculating AI match score"
                  steps={[
                    "Reading job requirements",
                    "Matching your skills & experience",
                    "Scoring fit & writing gaps",
                  ]}
                  intervalMs={1800}
                />
                {job.reason ? (
                  <p className="mt-2 text-sm leading-relaxed text-body">{job.reason}</p>
                ) : (
                  <p className="mt-2 text-sm text-muted">
                    Not scored yet. Check how well your resume fits this job; the score stays saved.
                  </p>
                )}
                {(job.matching.length > 0 || job.missing.length > 0) && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {job.matching.map((s) => (
                      <Chip key={`m-${s}`} tone="good">
                        <Check className="h-3 w-3" /> {s}
                      </Chip>
                    ))}
                    {job.missing.map((s) => (
                      <Chip key={`x-${s}`} tone="bad">
                        <X className="h-3 w-3" /> {s}
                      </Chip>
                    ))}
                  </div>
                )}
              </div>

              {/* Direct AI tools (saves hunting for the bottom button) */}
              <div>
                <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">AI tools for this job</p>
                <div className={`grid gap-2 ${interviewPrepEnabled ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-3"}`}>
                  <Link
                    href={`/jobs/${job.id}?tab=resume`}
                    replace
                    onClick={leave}
                    className="focus-ring flex items-center gap-2.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-foreground/40 hover:bg-surface-2/60"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-foreground">
                      <FilePenLine className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        Tailor resume
                        {job.tailored_resume && <span className="h-1.5 w-1.5 rounded-full bg-success" title="Ready" />}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        {job.tailored_resume ? "Ready · Edit / PDF" : "Rewrite for role"}
                      </span>
                    </span>
                  </Link>

                  <Link
                    href={`/jobs/${job.id}?tab=email`}
                    replace
                    onClick={leave}
                    className="focus-ring flex items-center gap-2.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-foreground/40 hover:bg-surface-2/60"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-foreground">
                      <Mail className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        Recruiters &amp; mail
                        {job.hr_email && <span className="h-1.5 w-1.5 rounded-full bg-success" title="Ready" />}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        {job.hr_email ? "Draft ready · Contacts" : "Find & message"}
                      </span>
                    </span>
                  </Link>

                  <Link
                    href={`/jobs/${job.id}?tab=cover`}
                    replace
                    onClick={leave}
                    className="focus-ring flex items-center gap-2.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-foreground/40 hover:bg-surface-2/60"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-foreground">
                      <ScrollText className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        Cover letter
                        {job.cover_letter && <span className="h-1.5 w-1.5 rounded-full bg-success" title="Ready" />}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        {job.cover_letter ? "Ready · Copy / PDF" : "Draft tailored letter"}
                      </span>
                    </span>
                  </Link>

                  {interviewPrepEnabled && (
                    <Link
                      href={`/jobs/${job.id}?tab=interview`}
                      replace
                      onClick={leave}
                      className="focus-ring flex items-center gap-2.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-foreground/40 hover:bg-surface-2/60"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-foreground">
                        <MessagesSquare className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          Interview prep
                          {job.interview_prep && <span className="h-1.5 w-1.5 rounded-full bg-success" title="Ready" />}
                        </span>
                        <span className="block truncate text-[11px] text-muted">
                          {job.interview_prep ? "Saved · Review" : "Questions & STAR"}
                        </span>
                      </span>
                    </Link>
                  )}
                </div>
              </div>

              {/* Description */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-muted uppercase">Job description</h3>
                <ExpandableText text={job.description} empty="No description provided." collapsedHeight={240} />
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">Couldn&apos;t load job details.</p>
          )}
        </div>

        {/* Sticky footer actions */}
        {/* phones: the main action across the full width, the others as equal halves under it */}
        {job && (
          <footer className="grid grid-cols-2 gap-2 border-t border-border bg-surface px-5 py-3.5 sm:flex sm:flex-wrap sm:items-center">
            <Link href={`/jobs/${job.id}?tab=resume`} replace onClick={leave} className={buttonClass("primary", "sm", "col-span-2")}>
              Tailor resume &amp; outreach <ArrowRight className="h-3.5 w-3.5" />
            </Link>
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
            {job.url && (
              <a
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("ghost", "sm", "border border-border sm:ml-auto sm:border-0")}
              >
                Apply link <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </footer>
        )}
      </aside>
    </div>
    </Portal>
  );
}
