"use client";

/* Tailoring step 2: "What you've done". The job's requirements (backend agent/requirements.py) against the
   resume; for each one the resume doesn't show, the user ticks what they have done (where, how well, what they
   built). Answers go to the skill bank, so the next job doesn't ask again, and the tailor uses them. */

import { AlertCircle, ArrowLeft, ArrowRight, Check, Copy, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useMemo, useState, type ReactNode } from "react";
import { useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { runTask } from "@/lib/tasks";
import type { Job, JdRequirement, JdRequirementsView, ResumeVersionMatch, SkillLevel, SkillSource } from "@/lib/types";

type Draft = { has: boolean | null; source: SkillSource; place: string; level: SkillLevel; detail: string };

const WEIGHT = { must: 3, nice: 1 } as const;
const SOURCES: { id: SkillSource; label: string }[] = [
  { id: "work", label: "At a job" },
  { id: "freelance", label: "Freelance" },
  { id: "project", label: "My own project" },
  { id: "course", label: "Course" },
];
const LEVELS: { id: SkillLevel; label: string; short: string }[] = [
  { id: "basic", label: "Used a little", short: "A little" },
  { id: "regular", label: "Use it regularly", short: "Regularly" },
  { id: "expert", label: "Expert", short: "Expert" },
];
const CARD = "rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-5";

export default function TailorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const jobId = Number(id);
  const router = useRouter();
  const toast = useToast();
  const [job, setJob] = useState<Job | null>(null);
  const [view, setView] = useState<JdRequirementsView | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function load(v: JdRequirementsView) {
    setView(v);
    setReady(true);
    const d: Record<string, Draft> = {};
    for (const r of v.requirements) {
      if (r.answer)
        d[r.id] = {
          has: Boolean(r.answer.has),
          source: r.answer.source,
          place: r.answer.place,
          level: r.answer.level,
          detail: r.answer.detail,
        };
    }
    setDrafts(d);
  }

  useEffect(() => {
    api.job(jobId).then(setJob).catch((e) => setError(e.message));
    api
      .jobRequirements(jobId)
      .then((v) => (v.ready ? load(v) : setReady(false)))
      .catch((e) => setError(e.message));
  }, [jobId]);

  async function check(refresh = false) {
    const ok = await confirmCoinAction({ kinds: ["score"], action: "job requirement check", isRedo: refresh });
    if (!ok) return;
    setChecking(true);
    setError(null);
    try {
      load(await api.checkJobRequirements(jobId, refresh));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the job");
    } finally {
      setChecking(false);
    }
  }

  const reqs = useMemo(() => view?.requirements ?? [], [view]);
  const found = reqs.filter((r) => r.state === "found");
  const open_ = reqs.filter((r) => r.state !== "found");
  const groups = [
    { title: "Skills the job must have", items: open_.filter((r) => r.weight === "must" && r.kind === "skill") },
    { title: "Work this job involves", items: open_.filter((r) => r.weight === "must" && r.kind !== "skill") },
    { title: "Good to have", items: open_.filter((r) => r.weight === "nice") },
  ].filter((g) => g.items.length);

  // the same sums as the server (agent/requirements.view), live as the user ticks
  const match = useMemo(() => {
    let total = 0, before = 0, now = 0, max = 0;
    for (const r of reqs) {
      const w = WEIGHT[r.weight] ?? 1;
      const d = drafts[r.id];
      const resume = r.status === "found" ? 1 : r.status === "related" ? 0.5 : 0;
      const yes = r.status === "found" || d?.has === true;
      const no = r.status !== "found" && d?.has === false;
      total += w;
      before += w * resume;
      now += w * (yes ? 1 : no ? 0 : resume);
      max += w * (no ? 0 : 1);
    }
    const pct = (v: number) => (total ? Math.round((100 * v) / total) : 0);
    return { before: pct(before), now: pct(now), max: pct(max) };
  }, [reqs, drafts]);
  const added = open_.filter((r) => drafts[r.id]?.has === true).length;
  const left = open_.filter((r) => drafts[r.id]?.has == null).length;

  const jobs = view?.places?.jobs ?? [];
  const projects = view?.places?.projects ?? [];

  function setDraft(rid: string, patch: Partial<Draft>) {
    setDrafts((d) => ({ ...d, [rid]: { ...(d[rid] ?? { has: null, source: "", place: "", level: "", detail: "" }), ...patch } }));
  }

  function tick(r: JdRequirement, on: boolean) {
    if (on) {
      const prev = drafts[r.id];
      const source: SkillSource = prev?.source || (jobs.length ? "work" : "project");
      setDraft(r.id, {
        has: true,
        source,
        place: prev?.place || (source === "work" ? jobs[0] ?? "" : source === "project" ? projects[0] ?? "" : ""),
        level: prev?.level || "regular",
      });
      setOpen(r.id);
    } else {
      setDraft(r.id, { has: null });
      if (open === r.id) setOpen(null);
    }
  }

  function noneOfTheRest() {
    setDrafts((d) => {
      const next = { ...d };
      for (const r of open_) if (next[r.id]?.has == null) next[r.id] = { has: false, source: "", place: "", level: "", detail: "" };
      return next;
    });
    setOpen(null);
  }

  /** Save the answers that changed (skill bank), then tailor in the background and go back to the job. */
  async function tailor(useAnswers: boolean) {
    const ok = await confirmCoinAction({ kinds: ["resume"], action: "tailored resume", isRedo: Boolean(job?.tailored_resume) });
    if (!ok) return;
    setError(null);
    try {
      if (useAnswers && view) {
        const answers = open_.flatMap((r) => {
          const d = drafts[r.id];
          const was = r.answer ? Boolean(r.answer.has) : null;
          if (d?.has === true) return [{ id: r.id, has: true, source: d.source, place: d.place, level: d.level, detail: d.detail }];
          if (d?.has === false && was !== false) return [{ id: r.id, has: false }];
          if (d?.has == null && was === true) return [{ id: r.id, has: false }]; // unticked an earlier "yes"
          return [];
        });
        if (answers.length) await api.answerJobRequirements(jobId, answers);
      }
      const title = job ? `${job.title} at ${job.company}` : "this job";
      runTask(`job:${jobId}:resume`, () => api.createJobResume(jobId), {
        label: "tailored resume",
        doneMessage: `Your tailored resume for ${title} is ready`,
        href: `/jobs/${jobId}?tab=resume`,
      }).catch(() => {}); // the job page shows the result or the error
      router.push(`/jobs/${jobId}?tab=resume`);
    } catch (e) {
      const msg = e instanceof ApiError || e instanceof Error ? e.message : "Could not save your answers";
      setError(msg);
      toast(msg, "error");
    }
  }

  const back = `/jobs/${jobId}`;

  return (
    <div className="space-y-4 pb-28 sm:space-y-5 sm:pb-0">
      <div className="flex min-w-0 items-center gap-2.5 text-[13px] text-[var(--muted)] sm:text-[14px]">
        <Link
          href={back}
          aria-label="Back to the job"
          className="focus-ring flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--mint)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link href={back} className="truncate font-semibold text-[var(--foreground)] hover:underline">
          {job?.title ?? "Job"}
        </Link>
        {job?.company && <span className="hidden truncate sm:inline">· {job.company}</span>}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[24px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[30px] lg:text-[32px]">
            Tailor your resume for this job
          </h1>
          <p className="mt-1.5 max-w-[620px] text-[14px] text-[var(--muted)] sm:text-[15px]">
            {ready
              ? "Tick the things you have done. We add them to your resume in this job’s words."
              : "One click. We rewrite your resume in this job’s words, using what is already in it."}
          </p>
        </div>
        {ready && <Steps step={2} />}
      </div>

      <ErrorBox message={error} />

      {job && !job.tailored_resume && <ReuseCard jobId={jobId} job={job} />}

      {ready === null ? (
        <Skeleton className="h-80 !rounded-[22px]" />
      ) : ready === false || !view ? (
        <div className="flex max-w-xl flex-col items-start gap-3">
          <Button variant="primary" className="min-h-[52px] w-full px-6 text-[16px] sm:w-auto" disabled={checking} onClick={() => tailor(false)}>
            Make my resume · 3 sparks
          </Button>
          <button
            type="button"
            onClick={() => check(false)}
            disabled={checking}
            className="focus-ring rounded-[8px] px-1 text-[14px] font-semibold text-[var(--foreground)] underline underline-offset-[3px] disabled:no-underline disabled:opacity-70"
          >
            {checking ? "Reading the job…" : "Want a closer match? Answer a few questions first (1 spark)"}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-[14px] xl:grid-cols-12">
          {/* match: top on phone and tablet, sticky on the right from laptop up */}
          <section
            aria-label="Your match"
            className="order-first rounded-[20px] bg-[var(--deep)] p-4 text-white sm:col-span-2 sm:rounded-[22px] sm:p-5 xl:order-none xl:col-span-4 xl:col-start-9 xl:row-start-1"
          >
            <div className="sm:grid sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] sm:gap-x-7 xl:block">
              <div>
                <div className="flex items-baseline justify-between gap-2 text-[13px] text-[var(--on-deep-muted)]">
                  <span>Match for this job</span>
                  <span>updates as you tick</span>
                </div>
                <div className="mt-2 flex items-end justify-between gap-3">
                  <span className="text-[24px] leading-none font-light text-[var(--on-deep-muted)] line-through decoration-[1.5px] sm:text-[28px]">{match.before}</span>
                  <ArrowRight className="mb-1.5 h-5 w-5 text-[var(--on-deep-accent)]" aria-hidden="true" />
                  <span className="text-[38px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[46px] xl:text-[48px]">{match.now}</span>
                </div>
                <div
                  className="relative mt-3.5 h-2.5 rounded-[6px] bg-[var(--on-deep-line)]"
                  role="img"
                  aria-label={`Now ${match.now} of 100, can reach ${match.max}`}
                >
                  <i className="absolute inset-y-0 left-0 rounded-[6px] bg-[var(--deep-hover)]" style={{ width: `${match.max}%` }} />
                  <i className="absolute inset-y-0 left-0 rounded-[6px] bg-[var(--green)] transition-[width]" style={{ width: `${match.now}%` }} />
                </div>
                <div className="mt-2 flex justify-between gap-2 text-[13px] text-[var(--on-deep-muted)]">
                  <span>Now <b className="font-semibold text-white">{match.now}</b></span>
                  <span>Can reach <b className="font-semibold text-white">{match.max}</b> if all are yes</span>
                </div>
              </div>
              <div className="hidden sm:block xl:mt-3.5">
                {[
                  ["Already in your resume", found.length, "text-[var(--on-deep-accent)]"],
                  ["You added", added, "text-[var(--on-deep-accent)]"],
                  ["Still to answer", left, "text-[var(--on-deep-chip)]"],
                ].map(([k, v, c]) => (
                  <div key={k as string} className="flex justify-between gap-3 border-t border-[var(--on-deep-line)] py-2.5 text-[14px] first:border-0 xl:first:border-t">
                    <span>{k}</span>
                    <b className={c as string}>{v}</b>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-4 hidden gap-2 sm:grid sm:grid-cols-2 xl:grid-cols-1">
              <Button variant="primary" className="w-full" onClick={() => tailor(true)}>
                Tailor my resume · 3 sparks
              </Button>
              <button
                type="button"
                onClick={() => tailor(false)}
                className="focus-ring min-h-[44px] rounded-[12px] text-[14px] font-bold text-[var(--border-strong)] shadow-[inset_0_0_0_1.5px_var(--deep-hover)] hover:bg-[var(--on-deep-line)]"
              >
                Skip, tailor with what’s there
              </button>
            </div>
          </section>

          <div className="flex flex-col gap-3 sm:col-span-2 sm:gap-[14px] xl:col-span-8 xl:col-start-1 xl:row-span-2 xl:row-start-1">
            {view.stale && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--panel)] px-4 py-3 text-[14px]">
                <span>The job post or your resume changed since we read it.</span>
                <Button size="sm" variant="secondary" loading={checking} onClick={() => check(true)}>
                  Read again · 1 spark
                </Button>
              </div>
            )}
            {view.checklist_mode && open_.length > 0 && (
              <div className="flex gap-3 rounded-[16px] bg-warning-soft p-3.5 text-[14px] text-warning sm:rounded-[18px] sm:p-4">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p>
                  {view.resume_role && view.role_title && view.role_shift !== "same" ? (
                    <b className="text-warning">
                      Your resume is written for {view.resume_role}. This job is {view.role_title}.{" "}
                    </b>
                  ) : null}
                  We didn’t find {open_.length} {open_.length === 1 ? "thing" : "things"} this job asks for. That doesn’t mean you
                  haven’t done them. Tick everything you have.
                </p>
              </div>
            )}

            <section className={CARD}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[16px] font-semibold">{open_.length ? "Have you done these?" : "Your resume covers this job"}</h2>
                {open_.length > 0 && (
                  <span className="text-[13px] text-[var(--muted)]">
                    {left} to answer · {added} done
                  </span>
                )}
              </div>
              {open_.length === 0 && (
                <p className="mt-2 text-[14px] text-[var(--muted)]">Everything this job asks for is already in your resume.</p>
              )}
              {groups.map((g) => (
                <div key={g.title}>
                  <p className="mt-4 mb-1 text-[12px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">{g.title}</p>
                  {g.items.map((r) => (
                    <Question
                      key={r.id}
                      req={r}
                      draft={drafts[r.id]}
                      expanded={open === r.id}
                      jobs={jobs}
                      projects={projects}
                      onTick={(on) => tick(r, on)}
                      onEdit={() => setOpen(r.id)}
                      onChange={(p) => setDraft(r.id, p)}
                      onUndoNo={() => setDraft(r.id, { has: null })}
                    />
                  ))}
                </div>
              ))}
              {left > 0 && (
                <div className="mt-1.5 flex flex-col items-start gap-2 border-t border-[var(--line)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-[13px] text-[var(--muted)]">Not sure about one? Leave it unticked. It stays out of your resume.</span>
                  <button
                    type="button"
                    onClick={noneOfTheRest}
                    className="focus-ring rounded-[8px] px-1 text-[13px] font-semibold text-[var(--muted)] underline underline-offset-[3px] hover:text-[var(--foreground)]"
                  >
                    None of the rest
                  </button>
                </div>
              )}
            </section>
          </div>

          <div className="flex flex-col gap-3 sm:col-span-2 sm:grid sm:grid-cols-2 sm:gap-[14px] xl:col-span-4 xl:col-start-9 xl:row-start-2 xl:flex xl:flex-col">
            {found.length > 0 && <FoundCard found={found} />}
            <section className="rounded-[20px] bg-[var(--mint)] p-4 text-[14px] leading-[1.55] text-[var(--deep-hover)] sm:rounded-[22px] sm:p-5 dark:text-[var(--muted)]">
              <h2 className="text-[15px] font-semibold text-[var(--deep)] dark:text-[var(--foreground)]">Only tick what’s true</h2>
              <p className="mt-1.5">
                Interviewers ask about every skill on your resume. We never add anything you didn’t tick. Your answers are saved, so
                the next job won’t ask again.
              </p>
            </section>
          </div>
        </div>
      )}

      {/* phone: the main action stays in reach */}
      {ready && view && (
        <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-20 border-t border-[var(--line)] bg-[var(--surface)] px-4 pt-3 pb-3 shadow-[0_-8px_24px_rgba(36,65,74,0.08)] sm:hidden">
          <div className="mb-2 flex justify-between text-[13px] text-[var(--muted)]">
            <b className="text-[var(--foreground)]">Match {match.now}</b>
            <span>can reach {match.max}</span>
          </div>
          <Button variant="primary" className="w-full" onClick={() => tailor(true)}>
            Tailor my resume · 3 sparks
          </Button>
          <button type="button" onClick={() => tailor(false)} className="mt-1 w-full py-1.5 text-[14px] font-semibold text-[var(--foreground)]">
            Skip, tailor with what’s there
          </button>
        </div>
      )}
    </div>
  );
}

/** An earlier tailored resume that fits this job too: reuse it as is (free) or adapt it (1 small AI pass). */
function ReuseCard({ jobId, job }: { jobId: number; job: Job }) {
  const router = useRouter();
  const toast = useToast();
  const [best, setBest] = useState<ResumeVersionMatch | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.similarResumes(jobId).then((r) => setBest(r.items[0] ?? null)).catch(() => {});
  }, [jobId]);

  if (!best) return null;
  const from = `${best.title}${best.company ? ` · ${best.company}` : ""}`;
  const same = best.tier === "same";

  async function useAsIs() {
    setBusy(true);
    try {
      await api.reuseResume(jobId, best!.job_id, false);
      toast(`Resume from ${best!.title} added to this job. 0 sparks.`);
      router.push(`/jobs/${jobId}?tab=resume`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not reuse that resume", "error");
      setBusy(false);
    }
  }

  async function adapt() {
    const ok = await confirmCoinAction({ kinds: ["resume_update"], action: "resume update from an earlier version" });
    if (!ok) return;
    runTask(`job:${jobId}:resume`, () => api.reuseResume(jobId, best!.job_id, true), {
      label: "resume update",
      doneMessage: `Your resume for ${job.title} at ${job.company} is ready`,
      href: `/jobs/${jobId}?tab=resume`,
    }).catch(() => {});
    router.push(`/jobs/${jobId}?tab=resume`);
  }

  return (
    <section className="rounded-[20px] bg-[var(--mint)] p-4 sm:rounded-[22px] sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-[var(--deep)] dark:text-[var(--ink)]">
            {same ? "You already have a resume for a job like this" : "You have a resume for a similar job"}
          </h2>
          <p className="mt-1 text-[14px] text-[var(--deep)]/80 dark:text-[var(--ink)]/80">
            <b className="font-semibold">{from}</b> · {best.match}% alike.{" "}
            {same
              ? "Use it as is for free, or let AI adjust it to this job's words."
              : "Let AI adjust it to this job instead of starting over. Cheaper than a fresh tailor."}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {same && (
            <Button variant="secondary" onClick={useAsIs} loading={busy}>
              <Copy className="h-3.5 w-3.5" /> Use as is · free
            </Button>
          )}
          <Button variant={same ? "secondary" : "primary"} onClick={adapt} disabled={busy}>
            <Sparkles className="h-3.5 w-3.5" /> Update it for this job
          </Button>
        </div>
      </div>
      <p className="mt-2 text-[12.5px] text-[var(--deep)]/70 dark:text-[var(--ink)]/70">Or tailor a fresh one below.</p>
    </section>
  );
}

function Steps({ step }: { step: 1 | 2 }) {
  const items = [
    { n: step > 1 ? "✓" : "1", label: "Read the job", state: step > 1 ? "done" : "cur" },
    { n: "2", label: "What you’ve done", state: step === 2 ? "cur" : "next" },
    { n: "3", label: "Your tailored resume", state: "next" },
  ];
  return (
    <>
      <p className="text-[13px] font-bold text-[var(--gdark)] sm:hidden">
        Step {step} of 3 · {items[step - 1].label}
      </p>
      <ol className="hidden items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap text-[var(--muted)] sm:flex" aria-label="Steps">
        {items.map((s) => (
          <li
            key={s.label}
            aria-current={s.state === "cur" ? "step" : undefined}
            className={`flex items-center gap-[7px] rounded-full py-[7px] pr-3 pl-2 ${
              s.state === "cur" ? "bg-[var(--deep)] text-white" : "bg-[var(--surface)] shadow-[inset_0_0_0_1.5px_var(--line)]"
            }`}
          >
            <i
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] not-italic ${
                s.state === "done" ? "bg-success text-[var(--background)]" : s.state === "cur" ? "bg-white text-[var(--deep)]" : "bg-[var(--surface-2)] dark:bg-[var(--surface-2)]"
              }`}
            >
              {s.n}
            </i>
            {s.label}
          </li>
        ))}
      </ol>
    </>
  );
}

function Question({
  req,
  draft,
  expanded,
  jobs,
  projects,
  onTick,
  onEdit,
  onChange,
  onUndoNo,
}: {
  req: JdRequirement;
  draft?: Draft;
  expanded: boolean;
  jobs: string[];
  projects: string[];
  onTick: (on: boolean) => void;
  onEdit: () => void;
  onChange: (p: Partial<Draft>) => void;
  onUndoNo: () => void;
}) {
  const yes = draft?.has === true;
  const no = draft?.has === false;
  const cid = `req-${req.id}`;
  const places = draft?.source === "work" ? jobs : draft?.source === "project" ? projects : [];
  const isSkill = req.kind === "skill";
  const sourceLabel = SOURCES.find((s) => s.id === draft?.source)?.label;
  const levelLabel = LEVELS.find((l) => l.id === draft?.level)?.label;
  return (
    <div className="border-t border-[var(--line)] py-3 first:border-0">
      <div className="grid grid-cols-[24px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 sm:grid-cols-[24px_minmax(0,1fr)_auto]">
        <input
          id={cid}
          type="checkbox"
          checked={yes}
          disabled={no}
          onChange={(e) => onTick(e.target.checked)}
          className="h-[22px] w-[22px] cursor-pointer rounded-[7px] accent-[var(--green)] disabled:cursor-default"
        />
        <label htmlFor={cid} className={`text-[15px] font-semibold ${no ? "text-[var(--muted)]" : ""}`}>
          {isSkill ? req.terms[0] || req.text : req.text}
          {no ? (
            <small className="block text-[13px] font-medium text-[var(--muted)]">You said no · it won’t be added</small>
          ) : req.status === "related" && req.related_to ? (
            <small className="block text-[13px] font-medium text-[var(--muted)]">Close match in your resume: {req.related_to}</small>
          ) : null}
        </label>
        <span className="col-start-2 flex items-center gap-2 sm:col-start-3">
          {no && (
            <button type="button" onClick={onUndoNo} className="text-[13px] font-semibold text-[var(--foreground)] underline underline-offset-[3px]">
              Change
            </button>
          )}
          <span
            className={`rounded-full px-[9px] py-[3px] text-[12px] font-bold whitespace-nowrap ${
              no
                ? "bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--muted)]"
                : req.weight === "must"
                  ? "bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--muted)]"
                  : "text-[var(--muted)] shadow-[inset_0_0_0_1px_var(--line)]"
            }`}
          >
            {no ? "No" : req.weight === "must" ? "Must have" : "Nice to have"}
          </span>
        </span>
      </div>

      {yes && !expanded && (
        <p className="mt-1.5 ml-9 text-[13px] font-semibold text-[var(--gdark)]">
          {[sourceLabel, draft?.place, levelLabel].filter(Boolean).join(" · ") || "Yes"}{" "}
          <button type="button" onClick={onEdit} className="ml-1 font-semibold text-[var(--foreground)] underline underline-offset-[3px]">
            Change
          </button>
        </p>
      )}

      {yes && expanded && draft && (
        <div className="mt-3 grid gap-3.5 rounded-[16px] bg-[var(--panel)] p-3.5 sm:ml-9 sm:p-4">
          <Field label="Where">
            <Chips items={SOURCES.map((s) => ({ id: s.id, label: s.label }))} value={draft.source} onPick={(v) => onChange({ source: v as SkillSource, place: "" })} />
          </Field>
          {draft.source !== "course" && (
            <Field label={draft.source === "project" ? "Which project" : draft.source === "freelance" ? "For whom" : "Which job"}>
              <div className="flex flex-wrap gap-1.5">
                {places.length > 0 && (
                  <Chips items={places.map((p) => ({ id: p, label: p }))} value={draft.place} onPick={(v) => onChange({ place: v })} />
                )}
                <input
                  type="text"
                  value={places.includes(draft.place) ? "" : draft.place}
                  onChange={(e) => onChange({ place: e.target.value })}
                  placeholder={places.length ? "Or type a name" : "Name (optional)"}
                  aria-label="Name of the job, client or project"
                  className="focus-ring h-9 min-w-[160px] flex-1 rounded-[10px] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[14px] dark:border-[var(--line)]"
                />
              </div>
            </Field>
          )}
          {isSkill && (
            <Field label="How well">
              <div className="flex gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px] sm:inline-flex dark:bg-[var(--surface-2)]">
                {LEVELS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={draft.level === l.id}
                    onClick={() => onChange({ level: l.id })}
                    className={`flex-1 rounded-[10px] px-3 py-1.5 text-[13px] sm:flex-none ${
                      draft.level === l.id ? "bg-[var(--surface)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[var(--muted)]"
                    }`}
                  >
                    <span className="sm:hidden">{l.short}</span>
                    <span className="hidden sm:inline">{l.label}</span>
                  </button>
                ))}
              </div>
            </Field>
          )}
          <Field label={isSkill ? "What you built" : "What you did"}>
            <input
              type="text"
              value={draft.detail}
              maxLength={400}
              onChange={(e) => onChange({ detail: e.target.value })}
              placeholder={isSkill ? "e.g. Admin dashboard with 12 screens" : "e.g. Cut page load from 4s to 1.6s"}
              aria-label={isSkill ? "What you built with it" : "What you did"}
              className="focus-ring h-10 w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[14px] dark:border-[var(--line)]"
            />
          </Field>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-center sm:gap-3">
      <span className="text-[13px] font-semibold sm:text-[14px] sm:font-normal sm:text-[var(--muted)]">{label}</span>
      {children}
    </div>
  );
}

function Chips({ items, value, onPick }: { items: { id: string; label: string }[]; value: string; onPick: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          aria-pressed={value === it.id}
          onClick={() => onPick(it.id)}
          className={`focus-ring rounded-full border-[1.5px] px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap ${
            value === it.id
              ? "border-[var(--deep)] bg-[var(--deep)] text-white"
              : "border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--mint)]"
          }`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

function FoundCard({ found }: { found: JdRequirement[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? found : found.slice(0, 3);
  return (
    <section className={CARD}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[16px] font-semibold">Already in your resume</h2>
        <span className="text-[13px] text-[var(--muted)]">{found.length}</span>
      </div>
      <ul className="mt-2">
        {shown.map((r) => (
          <li key={r.id} className="grid grid-cols-[20px_minmax(0,1fr)] gap-2.5 border-t border-[var(--line)] py-2.5 text-[14px] first:border-0">
            <span className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--mint)] text-[var(--gdark)]">
              <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <b className="block font-semibold">{r.kind === "skill" ? r.terms[0] || r.text : r.text}</b>
              {r.evidence && <q className="block text-[13px] break-words text-[var(--muted)]">{r.evidence}</q>}
            </div>
          </li>
        ))}
      </ul>
      {found.length > 3 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-[13px] font-semibold underline underline-offset-[3px]">
          {all ? "Show fewer" : `Show all ${found.length}`}
        </button>
      )}
    </section>
  );
}
