"use client";

/* Full match report: every requirement of the job next to the candidate's real proof (backend agent/requirements.py).
   The proof is a line quoted from the resume (checked by code, not just the AI's word) or the user's own Skill Bank
   answer. Reading a saved check is free; a new check costs the "score" coin rate. */
import { RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Portal } from "@/components/Portal";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useDialogFocus } from "@/lib/useDialogFocus";
import type { JdRequirement, JdRequirementsView, Job } from "@/lib/types";

type Filter = "all" | "matched" | "gaps";

const VERDICT: Record<string, string> = { strong: "Strong fit", good: "Good fit", weak: "Weak fit", no: "Not a fit" };
const SHIFT: Record<string, string> = {
  same: "Your resume targets this same role",
  adjacent: "Your resume is for a close role",
  different: "Your resume is written for another field",
};

/* Errors are popups, never a red box in the dialog. A 402 (not enough sparks) or a verify step was already asked
   by api.ts, so a second popup would only repeat it. */
function showError(toast: ReturnType<typeof useToast>, e: unknown, fallback: string) {
  if (e instanceof ApiError && (e.status === 402 || e.nextStep)) return;
  toast(e instanceof Error ? e.message : fallback, "error");
}

const matched = (r: JdRequirement) => r.state === "found" || r.state === "confirmed";

function tier(r: JdRequirement) {
  const w = r.weight === "must" ? "Required" : "Preferred";
  return r.kind === "skill" ? w : `${w} · ${r.kind}`;
}

function Status({ r }: { r: JdRequirement }) {
  const [cls, label] =
    r.state === "found"
      ? ["bg-success-soft text-success", "✓ In resume"]
      : r.state === "confirmed"
        ? ["bg-success-soft text-success", "✓ You confirmed"]
        : r.state === "no"
          ? ["bg-danger-soft text-danger", "✕ Missing"]
          : r.status === "related"
            ? ["bg-warning-soft text-warning", "! Close match"]
            : ["bg-warning-soft text-warning", "? Not shown"];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11.5px] font-bold whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

function Proof({
  r,
  busy,
  onAnswer,
  onFix,
}: {
  r: JdRequirement;
  busy: boolean;
  onAnswer: (has: boolean) => void;
  onFix: () => void;
}) {
  const link = "text-[12px] font-semibold text-[var(--accent)] underline disabled:opacity-50";
  if (r.state === "found")
    return <p className="text-[var(--foreground)]">{r.evidence ? `“${r.evidence}”` : "Shown in your resume."}</p>;
  if (r.state === "confirmed") {
    const a = r.answer;
    const where = [a?.source && `at ${a.source}`, a?.place, a?.level && `${a.level} level`].filter(Boolean).join(" · ");
    return (
      <div>
        <p>You told us you have this{where ? ` (${where})` : ""}.{a?.detail ? ` ${a.detail}` : ""}</p>
        <p className="mt-1 text-[12px] text-[var(--muted)]">Not on your base resume yet.</p>
        <button type="button" onClick={onFix} className={`mt-1.5 ${link}`}>
          Add it in the Resume tab →
        </button>
      </div>
    );
  }
  if (r.state === "no")
    return (
      <div>
        <p>You said you haven&apos;t done this yet.</p>
        <button type="button" disabled={busy} onClick={() => onAnswer(true)} className={`mt-1.5 ${link}`}>
          Actually I have · update Skill Bank
        </button>
      </div>
    );
  return (
    <div>
      {r.status === "related" ? (
        <p>
          Close: your resume shows <b>{r.related_to || "something similar"}</b>
          {r.evidence ? ` (“${r.evidence}”)` : ""}.
        </p>
      ) : (
        <p>Not found in your resume or Skill Bank.</p>
      )}
      {r.question && <p className="mt-1 text-[12px] text-[var(--muted)]">{r.question}</p>}
      <span className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
        <button type="button" disabled={busy} onClick={() => onAnswer(true)} className={link}>
          I know this · add to Skill Bank
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onAnswer(false)}
          className="text-[12px] font-semibold text-[var(--muted)] underline disabled:opacity-50"
        >
          I don&apos;t
        </button>
      </span>
    </div>
  );
}

export function MatchReportDialog({ job, onClose, onFixResume }: { job: Job; onClose: () => void; onFixResume: () => void }) {
  const toast = useToast();
  const [view, setView] = useState<JdRequirementsView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [checking, setChecking] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel);

  useEffect(() => {
    api
      .jobRequirements(job.id)
      .then((v) => v.ready && setView(v))
      .catch((e) => showError(toast, e, "Could not load the report"))
      .finally(() => setLoaded(true));
  }, [job.id, toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  async function check(refresh: boolean) {
    const ok = await confirmCoinAction({ kinds: ["score"], action: "full match report", isRedo: refresh });
    if (!ok) return;
    setChecking(true);
    try {
      setView(await api.checkJobRequirements(job.id, refresh));
    } catch (e) {
      showError(toast, e, "Could not check the requirements");
    } finally {
      setChecking(false);
    }
  }

  async function answer(r: JdRequirement, has: boolean) {
    setAnswering(r.id);
    try {
      setView(await api.answerJobRequirements(job.id, [{ id: r.id, has }]));
      toast(has ? "Saved to your Skill Bank" : "Noted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    } finally {
      setAnswering(null);
    }
  }

  const reqs = view?.requirements ?? [];
  const nMatched = reqs.filter(matched).length;
  const rows = reqs.filter((r) => filter === "all" || (filter === "matched" ? matched(r) : !matched(r)));
  const skills = reqs.filter((r) => r.kind === "skill");
  const skillsHave = skills.filter(matched).length;
  const mustGaps = reqs.filter((r) => r.weight === "must" && !matched(r)).length;
  const fixResume = () => {
    onClose();
    onFixResume();
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-[18px]" role="dialog" aria-modal="true" aria-labelledby="match-report-title">
        <div className="absolute inset-0 bg-[rgba(14,27,31,0.68)] backdrop-blur-[4px]" onClick={onClose} />
        <div ref={panel} className="relative flex max-h-[min(88dvh,840px)] w-full max-w-[820px] flex-col overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] shadow-[var(--shadow-lg)]">
          <header
            className="flex items-start justify-between gap-3.5 border-b border-[var(--line)] px-4 pt-5 pb-4 sm:px-[22px]"
            style={{ background: "linear-gradient(140deg, var(--mint) 0%, var(--surface) 75%)" }}
          >
            <div className="min-w-0">
              {job.score !== null && (
                <span className="inline-flex items-center rounded-full bg-[var(--deep)] px-[11px] py-1 text-[12.5px] font-bold text-white">
                  {job.score} / 100{job.verdict ? ` · ${VERDICT[job.verdict]}` : ""}
                </span>
              )}
              <h2 id="match-report-title" className="mt-2 text-[20px] font-bold">
                Match report: Job asked vs What you have
              </h2>
              <p className="mt-0.5 truncate text-[13px] text-[var(--muted)]">
                {job.title}
                {job.company ? ` · ${job.company}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close match report"
              className="focus-ring grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)]"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex flex-col gap-4 overflow-y-auto px-4 pt-[18px] pb-5 sm:px-[22px]">
            {!loaded ? (
              <p className="py-8 text-center text-sm text-[var(--muted)]">Loading the report…</p>
            ) : !view ? (
              <div className="rounded-[16px] border border-[var(--line)] bg-[var(--panel)] p-4">
                <h3 className="text-[14.5px] font-semibold">Check every requirement against your resume</h3>
                <p className="mt-1 text-[12.5px] text-[var(--muted)]">
                  We split this job into its requirements and find the exact line in your resume that proves each one.
                  Anything not shown, you can confirm once and it&apos;s saved to your Skill Bank for every other job.
                </p>
                <Button variant="primary" size="sm" className="mt-3" loading={checking} onClick={() => check(false)}>
                  Build my match report
                </Button>
              </div>
            ) : (
              <>
                {view.stale && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[16px] bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
                    <span>The job description or your resume changed since this report.</span>
                    <Button size="sm" loading={checking} onClick={() => check(true)}>
                      <RefreshCw className="h-3.5 w-3.5" /> Re-check
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <Kpi
                    label="Skills & stack"
                    value={skills.length ? `${skillsHave} of ${skills.length} matched (${Math.round((100 * skillsHave) / skills.length)}%)` : "No skills listed"}
                    sub={mustGaps ? `${mustGaps} must-have ${mustGaps === 1 ? "gap" : "gaps"} to look at` : "Every must-have is covered"}
                  />
                  <Kpi
                    label="Experience"
                    value={view.required_years ? `Job asks ${view.required_years}` : "Years not stated"}
                    sub={view.resume_role ? `${SHIFT[view.role_shift]} (${view.resume_role})` : SHIFT[view.role_shift]}
                  />
                  <Kpi
                    label="Requirements met"
                    value={view.match.now !== null ? `${view.match.now}%` : "–"}
                    sub={
                      view.match.max !== null && view.match.now !== null && view.match.max > view.match.now
                        ? `Up to ${view.match.max}% once you answer the open ones`
                        : "Resume + your Skill Bank answers"
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <strong className="text-[14px]">Requirement-by-requirement proof</strong>
                  <div className="inline-flex gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px]" role="tablist" aria-label="Filter requirements">
                    {(
                      [
                        ["all", `All (${reqs.length})`],
                        ["matched", `Matched (${nMatched})`],
                        ["gaps", `Needs attention (${reqs.length - nMatched})`],
                      ] as [Filter, string][]
                    ).map(([f, label]) => (
                      <button
                        key={f}
                        type="button"
                        role="tab"
                        aria-selected={filter === f}
                        onClick={() => setFilter(f)}
                        className={`rounded-[10px] px-[11px] py-1.5 text-[12.5px] font-semibold ${
                          filter === f ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-[var(--muted)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--background)]">
                  <div className="hidden grid-cols-[minmax(0,1.05fr)_minmax(0,1.15fr)_118px] gap-3 border-b border-[var(--line)] bg-[var(--panel)] px-3.5 py-3 text-[11.5px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase sm:grid">
                    <span>What the job asked for</span>
                    <span>What you have (your proof)</span>
                    <span>Status</span>
                  </div>
                  {rows.length === 0 ? (
                    <p className="px-3.5 py-4 text-[13px] text-[var(--muted)]">Nothing here.</p>
                  ) : (
                    rows.map((r) => (
                      <div
                        key={r.id}
                        className="grid grid-cols-1 items-start gap-2 border-b border-[var(--line)] px-3.5 py-3 text-[13.5px] leading-[1.48] last:border-b-0 sm:grid-cols-[minmax(0,1.05fr)_minmax(0,1.15fr)_118px] sm:gap-3"
                      >
                        <div>
                          <div className="font-bold text-[var(--ink)]">{r.text}</div>
                          <span className="mt-1 inline-block rounded-full bg-[var(--surface-2)] px-[7px] py-px text-[11px] font-semibold text-[var(--muted)]">
                            {tier(r)}
                          </span>
                        </div>
                        <Proof r={r} busy={answering === r.id} onAnswer={(has) => answer(r, has)} onFix={fixResume} />
                        <div>
                          <Status r={r} />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {(job.reason || (job.ai_flags?.length ?? 0) > 0) && (
              <div className="rounded-[16px] border border-[var(--line)] bg-[var(--panel)] px-3.5 py-3 text-[13px] leading-normal">
                {job.reason && (
                  <p>
                    <strong>AI summary:</strong> {job.reason}
                  </p>
                )}
                {(job.ai_flags?.length ?? 0) > 0 && (
                  <p className={job.reason ? "mt-1.5 text-danger" : "text-danger"}>
                    <strong>Red flags:</strong> {job.ai_flags!.join("; ")}
                  </p>
                )}
              </div>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 sm:px-[22px]">
            {view ? (
              <Button size="sm" loading={checking} onClick={() => check(true)}>
                <RefreshCw className="h-3.5 w-3.5" /> Re-check after edits
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap gap-2.5">
              <Button size="sm" onClick={onClose}>
                Close
              </Button>
              <Button size="sm" variant="primary" onClick={fixResume}>
                Fix gaps in tailored resume →
              </Button>
            </div>
          </footer>
        </div>
      </div>
    </Portal>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-[16px] border border-[var(--line)] bg-[var(--panel)] px-3.5 py-3">
      <p className="text-[11.5px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">{label}</p>
      <p className="mt-1 text-[16px] font-bold text-[var(--ink)]">{value}</p>
      <p className="mt-0.5 text-[12px] text-[var(--muted)]">{sub}</p>
    </div>
  );
}
