"use client";

import { ArrowRight, Briefcase, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { JobCard } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { QuickSetup } from "@/components/QuickSetup";
import { RunPanel } from "@/components/RunPanel";
import { ErrorBox, JobCardSkeleton, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh, isNewToday } from "@/lib/freshness";
import type { AppConfig, Job, Stats } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

const DEFAULT_MIN_SCORE = 60;
const SHOW_MATCHES = 5;
const SHOW_TODAY = 8;
const DEFAULT_WEEKLY_GOAL = 10; // applications a week for an active search; each user can change it

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  // Jobs to look at first: AI-scored at or above the threshold, then not-yet-scored jobs by how many of the
  // user's skills they ask for (AI scores are checked one job at a time, so most jobs have none).
  const [matches, setMatches] = useState<Job[] | null>(null);
  // everything today's search brought in (not only the ones above the score bar), best first
  const [todayJobs, setTodayJobs] = useState<Job[] | null>(null);
  const [minScore, setMinScore] = useState(DEFAULT_MIN_SCORE);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState(0); // re-checks follow-ups after a status change
  const [followUps, setFollowUps] = useState(0);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [appliedThisWeek, setAppliedThisWeek] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, cfg, all] = await Promise.all([api.stats(), api.config(), api.jobs()]);
      const threshold = cfg.ai.show_min_score ?? DEFAULT_MIN_SCORE;
      const scam = (j: Job) => j.trust?.level === "scam";
      const toReview = (j: Job) => (j.status === "new" || j.status === "shortlisted") && !scam(j);
      setStats(s);
      setConfig(cfg);
      setMinScore(threshold);
      setName(cfg.profile.name?.split(" ")[0] ?? "");
      // AI-checked good fits first, then unchecked jobs by skill match; fresh ones first within each group
      // (applying in the first day or two gets noticed more). Jobs the AI scored low are left out.
      const good = all.filter((j) => toReview(j) && j.score !== null && j.score >= threshold);
      good.sort((a, b) => Number(isFresh(b)) - Number(isFresh(a)) || (b.score ?? 0) - (a.score ?? 0));
      const unchecked = all.filter((j) => toReview(j) && j.score === null);
      unchecked.sort(
        (a, b) => b.skill_matches.length - a.skill_matches.length || Number(isFresh(b)) - Number(isFresh(a)) || b.id - a.id,
      );
      setMatches([...good, ...unchecked]);
      const fromToday = all.filter((j) => isNewToday(j) && j.status !== "skipped" && !scam(j));
      fromToday.sort(
        (a, b) => (b.score ?? -1) - (a.score ?? -1) || b.skill_matches.length - a.skill_matches.length || b.id - a.id,
      );
      setTodayJobs(fromToday);
      const monday = new Date();
      monday.setHours(0, 0, 0, 0);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      setAppliedThisWeek(all.filter((j) => j.applied_at && Date.parse(j.applied_at) >= monday.getTime()).length);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
      setMatches([]);
      setTodayJobs([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    api
      .followups()
      .then((f) => setFollowUps(f.length))
      .catch(() => { });
  }, [changes]);

  // A card changed status: keep it only while it still needs review.
  function onJobChange(u: Job) {
    const keep = (list: Job[]) =>
      list.flatMap((x) => (x.id !== u.id ? [x] : ["new", "shortlisted"].includes(u.status) ? [u] : []));
    setMatches((m) => keep(m ?? []));
    setTodayJobs((t) => (t ?? []).flatMap((x) => (x.id !== u.id ? [x] : u.status === "skipped" ? [] : [u])));
    api.stats().then(setStats).catch(() => { });
    setChanges((n) => n + 1);
  }

  const needsOnboarding = !!stats && (!stats.resume_found || !stats.search_reviewed);
  const showInsights = !!stats && (stats.total_jobs > 0 || !needsOnboarding);
  const today = useMemo(() => (matches ?? []).filter(isNewToday), [matches]); // for Next steps
  const todayShown = useMemo(() => (todayJobs ?? []).slice(0, SHOW_TODAY), [todayJobs]);
  // Top matches: the best of the earlier days (today's jobs have their own section above)
  const shown = useMemo(() => (matches ?? []).filter((j) => !isNewToday(j)).slice(0, SHOW_MATCHES), [matches]);
  const previewList = useMemo(() => [...todayShown, ...shown], [todayShown, shown]);
  const previewIdx = useMemo(
    () => (previewId === null ? -1 : previewList.findIndex((j) => j.id === previewId)),
    [previewId, previewList],
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
        {greeting()}
        {name ? `, ${name}` : ""}
      </h1>

      <ErrorBox message={error} />

      {!stats && !error ? (
        <DashboardSkeleton />
      ) : (
        <>
          {needsOnboarding && config && <SafeSection name="Quick setup"><QuickSetup stats={stats} config={config} onDone={load} /></SafeSection>}

          {showInsights && (
            <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
              <SafeSection name="Next steps">
                <NextSteps
                  today={today}
                  matches={matches ?? []}
                  minScore={minScore}
                  followUps={followUps}
                  rates={stats?.coins && !stats.coins.admin ? stats.coins.rates : null}
                />
              </SafeSection>
              <WeekCard
                applied={appliedThisWeek}
                goal={config?.profile.weekly_goal || DEFAULT_WEEKLY_GOAL}
                onGoal={async (n) => {
                  const fresh = await api.config();
                  setConfig(await api.saveConfig({ ...fresh, profile: { ...fresh.profile, weekly_goal: n } }));
                }}
              />
            </div>
          )}

          <SafeSection name="Job search">
            <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} config={config} onConfigSaved={load} />
          </SafeSection>

          {showInsights && (
            <section>
              <SectionTitle
                icon={<Sparkles className="h-4 w-4" />}
                aside={
                  (todayJobs?.length ?? 0) > SHOW_TODAY ? (
                    <Link href="/jobs?today=1" className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                      See all {todayJobs?.length} <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : undefined
                }
              >
                Today&apos;s jobs
                {todayJobs && todayJobs.length > 0 && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums">{todayJobs.length} new</span>
                )}
              </SectionTitle>
              {todayJobs === null ? (
                <JobCardSkeleton />
              ) : todayJobs.length === 0 ? (
                <p className="card px-5 py-4 text-sm text-muted">
                  No new jobs yet today. Your search runs every morning, or press <b className="text-foreground">Find jobs now</b> above.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {todayShown.map((j) => (
                    <JobCard key={j.id} job={j} compact onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                  ))}
                </div>
              )}
            </section>
          )}

          {showInsights && (
            <section>
              <SectionTitle
                icon={<Briefcase className="h-4 w-4" />}
                aside={
                  <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                    All jobs <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              >
                Top matches
              </SectionTitle>
              <div className="space-y-2.5">
                {matches === null ? (
                  <>
                    <JobCardSkeleton />
                    <JobCardSkeleton />
                  </>
                ) : shown.length === 0 ? (
                  <p className="card px-5 py-4 text-sm text-muted">
                    {(stats?.total_jobs ?? 0) === 0 ? (
                      <>Press <b className="text-foreground">Find jobs now</b> to search job boards for your roles. It&apos;s free.</>
                    ) : (
                      <>Nothing else waiting for review. Today&apos;s jobs are above.</>
                    )}
                  </p>
                ) : (
                  shown.map((j) => (
                    <JobCard key={j.id} job={j} compact onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                  ))
                )}
              </div>
            </section>
          )}
        </>
      )}

      <SafeSection name="Job details">
        <JobDrawer
          jobId={previewId}
          hasPrev={previewIdx > 0}
          hasNext={previewIdx >= 0 && previewIdx < previewList.length - 1}
          onPrev={() => previewIdx > 0 && setPreviewId(previewList[previewIdx - 1].id)}
          onNext={() => previewIdx >= 0 && previewIdx < previewList.length - 1 && setPreviewId(previewList[previewIdx + 1].id)}
          onClose={() => setPreviewId(null)}
          onChange={onJobChange}
        />
      </SafeSection>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Skeleton className="h-40 !rounded-2xl" />
        <Skeleton className="h-40 !rounded-2xl" />
      </div>
      <Skeleton className="h-20 !rounded-2xl" />
      <div className="space-y-4">
        <JobCardSkeleton />
        <JobCardSkeleton />
      </div>
    </div>
  );
}

/* What to do next, in order of payoff: the best match without a tailored resume, today's jobs without a score,
   follow-ups due, a ready application not sent yet. At most four, each one click away. */
function NextSteps({
  today,
  matches,
  minScore,
  followUps,
  rates,
}: {
  today: Job[];
  matches: Job[];
  minScore: number;
  followUps: number;
  rates: Record<string, number> | null;
}) {
  const coins = (kind: string, each = false) =>
    rates && rates[kind] ? ` · ${rates[kind]} coin${rates[kind] === 1 ? "" : "s"}${each ? " each" : ""}` : "";
  const steps: { text: ReactNode; href: string; meta: string }[] = [];
  const best = matches.find((j) => j.score !== null && j.score >= minScore && !j.has_tailored_resume);
  if (best)
    steps.push({
      text: (
        <>
          Tailor your resume for <b>{best.title}</b> at {best.company} ({best.score} match)
        </>
      ),
      href: `/jobs/${best.id}?tab=resume`,
      meta: `Best match${coins("resume")}`,
    });
  const unscored = today.filter((j) => j.score === null);
  if (unscored.length)
    steps.push({
      text: (
        <>
          Get AI scores for <b>{unscored.length}</b> new {unscored.length === 1 ? "job" : "jobs"} from today
        </>
      ),
      href: `/jobs/${unscored[0].id}`,
      meta: `Know which to apply to${coins("score", true)}`,
    });
  if (followUps)
    steps.push({
      text: (
        <>
          Send <b>{followUps}</b> follow-up{followUps > 1 ? "s" : ""}: no reply for a week
        </>
      ),
      href: "/tracker",
      meta: "Messages are written. Free",
    });
  const ready = matches.find((j) => j.has_tailored_resume && j.status !== "applied");
  if (ready && ready.id !== best?.id)
    steps.push({
      text: (
        <>
          Apply to <b>{ready.title}</b> at {ready.company}: your resume is ready
        </>
      ),
      href: `/jobs/${ready.id}`,
      meta: "Then mark it Applied",
    });

  return (
    <section className="card p-5">
      <h2 className="text-[15px] font-semibold">Your next steps</h2>
      {steps.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          You&apos;re up to date. New jobs arrive every morning; open one below to tailor your resume and apply.
        </p>
      ) : (
        <ol className="mt-3 space-y-2">
          {steps.slice(0, 4).map((st, i) => (
            <li key={i}>
              <Link
                href={st.href}
                className="group flex items-center gap-3 rounded-xl border border-border px-3 py-2.5 transition hover:border-foreground/50"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{st.text}</span>
                  <span className="block text-xs text-muted">{st.meta}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground" />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* This week's applications against the user's weekly goal (changeable here). */
function WeekCard({ applied, goal, onGoal }: { applied: number; goal: number; onGoal: (n: number) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(goal));
  const [saving, setSaving] = useState(false);
  const pct = Math.min(100, Math.round((applied / goal) * 100));
  async function save() {
    const n = Math.round(Number(value));
    if (!(n >= 1 && n <= 100)) return;
    setSaving(true);
    try {
      await onGoal(n);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">This week</h2>
        {!editing && (
          <button type="button" onClick={() => (setValue(String(goal)), setEditing(true))} className="text-xs text-muted underline hover:text-foreground">
            Change goal
          </button>
        )}
      </div>
      {editing ? (
        <div className="mt-3 flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={100}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className="focus-ring h-9 w-20 rounded-xl border border-border bg-background px-3 text-sm tabular-nums"
            aria-label="Applications a week"
            autoFocus
          />
          <span className="text-sm text-muted">applications a week</span>
          <button type="button" onClick={save} disabled={saving} className="ml-auto text-sm font-medium underline">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      ) : (
        <p className="mt-3 flex items-baseline gap-1.5">
          <span className="text-3xl font-semibold tabular-nums">{applied}</span>
          <span className="text-sm text-muted">of {goal} applications</span>
        </p>
      )}
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">
        {applied >= goal ? "Goal reached. Keep the follow-ups going." : `${goal - applied} more to reach your goal.`}
      </p>
    </div>
  );
}
