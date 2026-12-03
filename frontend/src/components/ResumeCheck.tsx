"use client";

import { Check, ChevronDown, ClipboardCheck, Copy, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type { ResumeAiReview, ResumeCheckResult } from "@/lib/types";
import { PromptBlock } from "./InterviewPrep";
import { LiveProgress } from "./LiveProgress";
import { useToast } from "./Toast";
import { Button, Card, ErrorBox, Skeleton } from "./ui";

/* Base resume check: instant free checks + built-in AI deep review (scores, fixes, bullet rewrites)
   and optional external prompt export. */
export function ResumeCheck({
  refreshKey = 0,
  onResumeUpdated,
  defaultOpen = false,
  onScorePage = false,
}: {
  refreshKey?: number;
  onResumeUpdated?: () => void;
  defaultOpen?: boolean;
  /** On the Resume score page: a plain title, no link back to the score. */
  onScorePage?: boolean;
}) {
  const [data, setData] = useState<ResumeCheckResult | null>(null);
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState(defaultOpen);
  const [review, setReview] = useState<ResumeAiReview | null>(null);
  const [applying, setApplying] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .resumeCheck()
      .then((d) => (setData(d), setMissing(false)))
      .catch(() => setMissing(true));
  }, [refreshKey]);

  // A background task (lib/tasks.ts): the review keeps going if the user leaves, and shows when they come back.
  const reviewTask = useTask<{ review: ResumeAiReview }>("resume:review", {
    onDone: (res, late) => {
      setReview(res.review);
      setOpen(true);
      if (!late) toast("AI resume review complete");
    },
    onError: (message, status) => {
      if (status !== 402) setReviewError(message);
    },
  });
  const reviewing = reviewTask.running;

  async function runReview() {
    const ok = await confirmCoinAction({
      kinds: ["resume_review"],
      action: "AI deep resume review",
      isRedo: !!review,
    });
    if (!ok) return;
    setReviewError(null);
    reviewTask.run(() => api.resumeReview(), {
      label: "AI resume review",
      doneMessage: "Your AI resume review is ready",
    });
    trackEvent("activation_resume_check", { source: "resume_review" });
  }

  function copyText(t: string, label: string) {
    navigator.clipboard.writeText(t).then(
      () => toast(`${label} copied`),
      () => toast("Couldn't copy", "error"),
    );
  }

  async function applyToResume(key: string, before: string, after: string) {
    setApplying(key);
    try {
      const kind = key === "summary" ? "summary" : "bullet";
      const res = await api.applyResumeFix(kind, before, after);
      if (!res.applied) {
        toast("Exact line not found in resume — copied instead so you can paste it.", "info");
        copyText(after, "Suggested wording");
        return;
      }
      toast(res.used_builder ? "Applied directly to your Resume Builder & synced!" : "Applied directly to your master resume");
      onResumeUpdated?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update resume", "error");
    } finally {
      setApplying(null);
    }
  }

  if (missing) return null;
  const c = data?.checks;

  return (
    <Card>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="focus-ring flex w-full items-center gap-3 rounded-xl text-left"
      >
        <span className="text-accent">
          <ClipboardCheck className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{onScorePage ? "Mistakes in your resume" : "Check & review your resume"}</span>
          <span className="block truncate text-sm text-muted">
            {c
              ? onScorePage
                ? `${c.passed} of ${c.total} quick checks passed. Below: the exact lines to fix, and a detailed AI review.`
                : `${c.passed} of ${c.total} quick checks passed. ${c.passed < c.total ? "See what to fix" : "Looks good"} + AI deep review.`
              : "Checking..."}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
      </button>

      {!open ? null : !c ? (
        <Skeleton className="mt-4 h-40" />
      ) : (
        <div className="mt-4 space-y-5 border-t border-border pt-4">
          {onScorePage && (
            <div className="space-y-3">
              {/* The fixes are listed above ("What to fix first"): here, only what failed, and the lines behind it */}
              <div className="flex flex-wrap gap-1.5">
                {c.items.filter((i) => !i.ok).map((i) => (
                  <span key={i.id} className="inline-flex items-center gap-1 rounded-full border border-dashed border-foreground px-2.5 py-1 text-xs">
                    <X className="h-3 w-3" /> {i.text}
                  </span>
                ))}
              </div>
              {c.examples.weak.length > 0 && (
                <div>
                  <p className="text-xs font-medium">Points that start weak (rewrite them with a strong verb):</p>
                  {c.examples.weak.map((line) => (
                    <span key={line} className="mt-1 block rounded-lg border-l-2 border-foreground bg-surface-2/70 px-2.5 py-1.5 text-xs">
                      &ldquo;{line.length > 180 ? `${line.slice(0, 180)}…` : line}&rdquo;
                    </span>
                  ))}
                </div>
              )}
              {c.examples.no_numbers.length > 0 && (
                <div>
                  <p className="text-xs font-medium">Points without a result or number (add one: users, %, time, money):</p>
                  {c.examples.no_numbers.map((line) => (
                    <span key={line} className="mt-1 block rounded-lg border-l-2 border-foreground bg-surface-2/70 px-2.5 py-1.5 text-xs">
                      &ldquo;{line.length > 180 ? `${line.slice(0, 180)}…` : line}&rdquo;
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          <ul className={onScorePage ? "hidden" : "space-y-2.5"}>
            {c.items.map((i) => (
              <li key={i.id} className="flex items-start gap-2.5 text-sm">
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    i.ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger"
                  }`}
                >
                  {i.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                </span>
                <span className="min-w-0">
                  <span className={i.ok ? "" : "font-medium"}>{i.text}</span>
                  {!i.ok && i.fix && <span className="block text-muted">{i.fix}</span>}
                  {/* The exact lines behind the problem, from the resume itself */}
                  {!i.ok && (i.id === "weak_starts" ? c.examples.weak : i.id === "numbers" ? c.examples.no_numbers : []).length > 0 && (
                    <span className="mt-1.5 block space-y-1">
                      {(i.id === "weak_starts" ? c.examples.weak : c.examples.no_numbers).map((line) => (
                        <span key={line} className="block rounded-lg border-l-2 border-foreground bg-surface-2/70 px-2.5 py-1.5 text-xs">
                          &ldquo;{line.length > 180 ? `${line.slice(0, 180)}…` : line}&rdquo;
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>

          {!onScorePage && (
            <p className="text-sm">
              <Link href="/score?tab=score" className="font-semibold underline">
                See your market score
              </Link>{" "}
              <span className="text-muted">— how your skills compare with recent jobs.</span>
            </p>
          )}

          {/* In-app AI Deep Review */}
          <div className="rounded-2xl border border-border bg-surface-2/40 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">AI deep resume review</h3>
                <p className="text-xs text-muted">
                  Scores ATS readability, impact, relevance, and clarity, then rewrites weak bullets without inventing facts.
                </p>
              </div>
              <Button variant="primary" size="sm" loading={reviewing} onClick={runReview}>
                <Sparkles className="h-3.5 w-3.5" /> {review ? "Run again" : "Run AI review"}
              </Button>
            </div>

            <ErrorBox message={reviewError} />

            <LiveProgress
              active={reviewing}
              title="Running AI deep resume review"
              steps={[
                "Checking ATS readability & structure",
                "Scoring impact & role relevance",
                "Finding weak bullets to strengthen",
                "Rewriting bullets from your real facts",
              ]}
              intervalMs={3500}
            />

            {review && (
              <div className="space-y-5 pt-2">
                {review.scores.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {review.scores.map((s) => (
                      <div key={s.area} className="rounded-xl border border-border bg-surface p-3.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-muted">{s.area}</span>
                          <span className="text-lg font-bold tabular-nums">{s.score}/10</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">{s.reason}</p>
                      </div>
                    ))}
                  </div>
                )}

                {review.suggested_summary && (
                  <div className="rounded-xl border border-border bg-surface p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase text-muted">Suggested top summary</span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={applying === "summary"}
                          onClick={() => applyToResume("summary", "", review.suggested_summary)}
                        >
                          <Check className="h-3.5 w-3.5" /> Add to resume
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => copyText(review.suggested_summary, "Summary")}>
                          <Copy className="h-3.5 w-3.5" /> Copy
                        </Button>
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed">{review.suggested_summary}</p>
                  </div>
                )}

                {review.top_fixes.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase text-muted">Top prioritized fixes</p>
                    <div className="divide-y divide-border rounded-xl border border-border bg-surface">
                      {review.top_fixes.map((f, i) => (
                        <div key={i} className="p-3.5 text-xs space-y-1.5">
                          <p className="text-sm font-semibold">{f.issue}</p>
                          {f.current_line && (
                            <p className="text-muted">
                              <b>Current:</b> {f.current_line}
                            </p>
                          )}
                          <p>
                            <b>Suggested:</b> {f.suggested_wording}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {review.bullet_rewrites.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase text-muted">Stronger bullet rewrites</p>
                    <div className="space-y-2.5">
                      {review.bullet_rewrites.map((b, i) => (
                        <div key={i} className="rounded-xl border border-border bg-surface p-3.5 text-xs space-y-2">
                          <p className="text-muted line-through">{b.before}</p>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="min-w-0 flex-1 text-sm font-medium leading-relaxed">{b.after}</p>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={applying === `b-${i}`}
                                onClick={() => applyToResume(`b-${i}`, b.before, b.after)}
                              >
                                Apply
                              </Button>
                              <button
                                type="button"
                                onClick={() => copyText(b.after, "Bullet")}
                                className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
                                aria-label="Copy bullet"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          {b.ask_metric && (
                            <p className="text-muted">
                              <b className="text-foreground">Add a metric if you know it:</b> {b.ask_metric}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <details className="rounded-xl border border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-medium text-muted hover:text-foreground">
              <span>Or copy deep-review prompt for ChatGPT / Gemini (optional)</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </summary>
            <div className="border-t border-border p-3">
              <PromptBlock
                step={1}
                icon={<Sparkles className="h-4 w-4" />}
                title="Deep review prompt"
                body="Paste into any external AI assistant if you prefer."
                prompt={data!.prompt}
              />
            </div>
          </details>
        </div>
      )}
    </Card>
  );
}
