"use client";

import {
  ArrowRight,
  Briefcase,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { JobCard } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { QuickSetup } from "@/components/QuickSetup";
import { ResultsCard } from "@/components/ResultsCard";
import { RunPanel } from "@/components/RunPanel";
import { EmptyState, ErrorBox, JobCardSkeleton, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh, isNewToday } from "@/lib/freshness";
import type { AppConfig, Job, Stats } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

const DEFAULT_MIN_SCORE = 60;
const SHOW_MATCHES = 6;
const SHOW_TODAY = 8;
const BIG_CARDS = 3; // the best few of today's jobs as full cards; the rest as one-line rows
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
  const [minScore, setMinScore] = useState(DEFAULT_MIN_SCORE);
  const [name, setName] = useState("");
  const [scamHidden, setScamHidden] = useState(0); // scam-risk jobs kept off the dashboard (still listed under Jobs)
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState(0); // bumps the results card after a status change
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
      setScamHidden(all.filter((j) => (j.status === "new" || j.status === "shortlisted") && scam(j)).length);
      const monday = new Date();
      monday.setHours(0, 0, 0, 0);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      setAppliedThisWeek(all.filter((j) => j.applied_at && Date.parse(j.applied_at) >= monday.getTime()).length);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
      setMatches([]);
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
    api.stats().then(setStats).catch(() => { });
    setChanges((n) => n + 1);
  }

  const c = stats?.counts ?? {};
  const freshCount = (matches ?? []).filter(isFresh).length;
  const needsOnboarding = !!stats && (!stats.resume_found || !stats.search_reviewed);
  const hasApplications = (c.applied ?? 0) + (c.interview ?? 0) + (c.offer ?? 0) + (c.rejected ?? 0) > 0;
  const showInsights = !!stats && (stats.total_jobs > 0 || !needsOnboarding);
  // Found by today's search first (its own section), then the best of the rest.
  const today = useMemo(() => (matches ?? []).filter(isNewToday), [matches]);
  const shownToday = useMemo(() => today.slice(0, SHOW_TODAY), [today]);
  const shownMatches = useMemo(() => (matches ?? []).filter((j) => !isNewToday(j)).slice(0, SHOW_MATCHES), [matches]);
  const previewList = useMemo(() => [...shownToday, ...shownMatches], [shownToday, shownMatches]);
  const previewIdx = useMemo(() => (previewId === null ? -1 : previewList.findIndex((j) => j.id === previewId)), [previewId, previewList]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-accent">
          {greeting()}
          {name ? `, ${name}` : ""} 👋
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Let&apos;s find your <span className="text-gradient">next role</span>
        </h1>
        {stats && !needsOnboarding && (
          <p className="mt-1.5 text-sm text-muted">
            {[
              today.length ? `${today.length} new ${today.length === 1 ? "job" : "jobs"} today` : "No new jobs yet today",
              followUps ? `${followUps} follow-up${followUps > 1 ? "s" : ""} due` : "",
              (c.interview ?? 0) ? `${c.interview} interview${(c.interview ?? 0) > 1 ? "s" : ""} in progress` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>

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
                toReview={(c.new ?? 0) + (c.shortlisted ?? 0)}
                interviews={c.interview ?? 0}
                offers={c.offer ?? 0}
              />
            </div>
          )}

          <SafeSection name="Job search">
            <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} config={config} onConfigSaved={load} />
          </SafeSection>


          <div>
            <section className="min-w-0 space-y-8">
              {showInsights && shownToday.length > 0 && (
                <div>
                  <SectionTitle
                    icon={<Sparkles className="h-4 w-4" />}
                    aside={
                      today.length > SHOW_TODAY ? (
                        <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                          All {today.length} <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      ) : undefined
                    }
                  >
                    New today
                    <span className="hidden text-xs font-normal text-muted sm:inline">found by today&apos;s search, best first</span>
                  </SectionTitle>
                  <div className="space-y-4">
                    {shownToday.map((j, i) => (
                      <JobCard key={j.id} job={j} compact={i >= BIG_CARDS} onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                    ))}
                  </div>
                </div>
              )}

              {showInsights && (
                <div>
                  <SectionTitle
                    icon={<Briefcase className="h-4 w-4" />}
                    aside={
                      <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
                        All jobs <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    }
                  >
                    {shownToday.length ? "More good matches" : "Best matches for you"}
                    <span className="hidden text-xs font-normal text-muted sm:inline">AI score {minScore}+, then most skills matched</span>
                  </SectionTitle>
                  {(freshCount > 0 || scamHidden > 0) && (
                    <p className="-mt-2 mb-4 text-xs text-muted">
                      {freshCount > 0 && <>Jobs posted in the last 2 days come first: early applications get noticed more. </>}
                      {scamHidden > 0 && (
                        <>
                          {scamHidden} {scamHidden === 1 ? "job" : "jobs"} with scam signs hidden here (
                          <Link href="/jobs" className="font-medium text-foreground underline">
                            see under Jobs
                          </Link>
                          ).
                        </>
                      )}
                    </p>
                  )}
                  <div className="space-y-2.5">
                    {matches === null ? (
                      <>
                        <JobCardSkeleton />
                        <JobCardSkeleton />
                      </>
                    ) : shownMatches.length === 0 ? (
                      <EmptyState icon={<Briefcase className="h-6 w-6" />} title={shownToday.length ? "That's everything for now" : "No matches yet"}>
                        {(stats?.total_jobs ?? 0) === 0 ? (
                          <>Press <b>Find jobs now</b> to search job boards for your roles. It&apos;s free.</>
                        ) : shownToday.length ? (
                          <>Today&apos;s jobs are above. A new search runs every morning.</>
                        ) : (
                          <>
                            Nothing new to review. A new search runs every morning; for more jobs, add roles or cities in{" "}
                            <b>Job search</b>.
                          </>
                        )}
                      </EmptyState>
                    ) : (
                      shownMatches.map((j) => (
                        <JobCard key={j.id} job={j} compact onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                      ))
                    )}
                  </div>
                  {matches && matches.some((j) => j.score === null) && (
                    <p className="mt-3 text-xs text-muted">
                      Jobs without a score are ranked by the skills they ask for. Press <b>Get AI score</b> to check one against your resume.
                    </p>
                  )}
                </div>
              )}

              {showInsights && hasApplications && <SafeSection name="Results"><ResultsCard refreshKey={changes} /></SafeSection>}
            </section>

            {stats && stats.top_missing_skills.length > 0 && (
              <div className="mt-8">
                <SectionTitle icon={<TrendingUp className="h-4 w-4" />}>
                  Skills these jobs ask for
                  <span className="hidden text-xs font-normal text-muted sm:inline">missing from your resume</span>
                </SectionTitle>
                <div className="flex flex-wrap gap-2">
                  {stats.top_missing_skills.map((sk) => (
                    <span key={sk.skill} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm">
                      {sk.skill}
                      <span className="text-xs text-muted tabular-nums">
                        {sk.count} {sk.count === 1 ? "job" : "jobs"}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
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
      <Skeleton className="h-24 !rounded-2xl" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[96px] !rounded-2xl" />
        ))}
      </div>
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

/* This week's applications against the user's weekly goal (changeable here), and the pipeline in one line. */
function WeekCard({
  applied,
  goal,
  onGoal,
  toReview,
  interviews,
  offers,
}: {
  applied: number;
  goal: number;
  onGoal: (n: number) => Promise<void>;
  toReview: number;
  interviews: number;
  offers: number;
}) {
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
      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
        {[
          ["To review", toReview],
          ["Interviews", interviews],
          ["Offers", offers],
        ].map(([label, n]) => (
          <div key={label as string}>
            <dt className="text-[11px] text-muted">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
