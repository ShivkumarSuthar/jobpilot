"use client";

import { ArrowRight, Check, Inbox, Send, Sparkles, Target } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { JobCard, JobList } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { QuickSetup } from "@/components/QuickSetup";
import { RunPanel } from "@/components/RunPanel";
import { ErrorBox, Skeleton, StatTile } from "@/components/ui";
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

  const goal = config?.profile.weekly_goal || DEFAULT_WEEKLY_GOAL;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[13px] font-medium text-muted">{todayLabel()}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">
          {greeting()}
          {name ? `, ${name}` : ""}
        </h1>
      </header>

      <ErrorBox message={error} />

      {!stats && !error ? (
        <DashboardSkeleton />
      ) : (
        <>
          {needsOnboarding && config && (
            <SafeSection name="Quick setup">
              <QuickSetup stats={stats} config={config} onDone={load} />
            </SafeSection>
          )}

          {/* new users: the search is the first thing to set up, so it leads; afterwards it lives in the side column */}
          {!showInsights && (
            <SafeSection name="Job search">
              <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} config={config} onConfigSaved={load} />
            </SafeSection>
          )}

          {showInsights && (
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border shadow-[var(--shadow)] lg:grid-cols-4">
              <TileLink href="/jobs?today=1">
                <StatTile
                  label="New today"
                  icon={<Sparkles className="h-4 w-4" />}
                  value={todayJobs?.length ?? 0}
                  hint={todayJobs?.length ? "Found by this morning's search" : "Nothing new yet"}
                />
              </TileLink>
              <TileLink href="/jobs">
                <StatTile
                  label="To review"
                  icon={<Inbox className="h-4 w-4" />}
                  value={matches?.length ?? 0}
                  hint="Good fits you haven't decided on"
                />
              </TileLink>
              <TileLink href="/tracker">
                <StatTile
                  label="Follow-ups due"
                  icon={<Send className="h-4 w-4" />}
                  value={followUps}
                  hint={followUps ? "No reply for a week" : "All caught up"}
                />
              </TileLink>
              <div className="bg-surface p-4 sm:p-5">
                <WeekTile
                  applied={appliedThisWeek}
                  goal={goal}
                  onGoal={async (n) => {
                    const fresh = await api.config();
                    setConfig(await api.saveConfig({ ...fresh, profile: { ...fresh.profile, weekly_goal: n } }));
                  }}
                />
              </div>
            </div>
          )}

          {showInsights && (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              {/* phones: what to do next comes before the lists */}
              <aside className="order-first space-y-4 lg:sticky lg:top-8 lg:order-none lg:col-start-2 lg:row-start-1">
                <SafeSection name="Next steps">
                  <NextSteps
                    today={today}
                    matches={matches ?? []}
                    minScore={minScore}
                    followUps={followUps}
                    rates={stats?.coins && !stats.coins.admin ? stats.coins.rates : null}
                  />
                </SafeSection>
                <SafeSection name="Job search">
                  <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} config={config} onConfigSaved={load} />
                </SafeSection>
              </aside>

              <div className="min-w-0 space-y-8 lg:col-start-1 lg:row-start-1">
                <section>
                  <ListHeader
                    title="Today's jobs"
                    count={todayJobs?.length || 0}
                    link={(todayJobs?.length ?? 0) > SHOW_TODAY ? { href: "/jobs?today=1", label: `See all ${todayJobs?.length}` } : undefined}
                  />
                  {todayJobs === null ? (
                    <RowsSkeleton rows={3} />
                  ) : todayJobs.length === 0 ? (
                    <EmptyLine>
                      No new jobs yet today. Your search runs every morning, or press{" "}
                      <b className="font-semibold text-foreground">Find jobs now</b>.
                    </EmptyLine>
                  ) : (
                    <JobList>
                      {todayShown.map((j) => (
                        <JobCard key={j.id} job={j} compact onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                      ))}
                    </JobList>
                  )}
                </section>

                <section>
                  <ListHeader title="Top matches" link={{ href: "/jobs", label: "All jobs" }} />
                  {matches === null ? (
                    <RowsSkeleton rows={3} />
                  ) : shown.length === 0 ? (
                    <EmptyLine>
                      {(stats?.total_jobs ?? 0) === 0 ? (
                        <>
                          Press <b className="font-semibold text-foreground">Find jobs now</b> to search job boards for your roles. It&apos;s free.
                        </>
                      ) : (
                        <>Nothing else waiting for review. Today&apos;s jobs are above.</>
                      )}
                    </EmptyLine>
                  ) : (
                    <JobList>
                      {shown.map((j) => (
                        <JobCard key={j.id} job={j} compact onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                      ))}
                    </JobList>
                  )}
                </section>
              </div>
            </div>
          )}
        </>
      )}

      <SafeSection name="Job details">
        <JobDrawer
          jobId={previewId}
          position={previewIdx >= 0 ? previewIdx + 1 : undefined}
          total={previewList.length}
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

function todayLabel() {
  return new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
}

function TileLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="focus-ring block bg-surface p-4 transition-colors hover:bg-surface-2/60 sm:p-5">
      {children}
    </Link>
  );
}

function ListHeader({ title, count, link }: { title: string; count?: number; link?: { href: string; label: string } }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
        {title}
        {!!count && (
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-muted tabular-nums">{count}</span>
        )}
      </h2>
      {link && (
        <Link href={link.href} className="inline-flex items-center gap-1 text-[13px] font-medium text-muted transition hover:text-foreground">
          {link.label} <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="card border-dashed px-5 py-6 text-center text-sm text-muted shadow-none">{children}</p>;
}

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="card divide-y divide-border overflow-hidden" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-5 py-4">
          <Skeleton className="h-10 w-10 shrink-0 !rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="hidden h-10 w-10 !rounded-full sm:block" />
        </div>
      ))}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-[76px] !rounded-2xl" />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 bg-surface p-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-12" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <RowsSkeleton rows={4} />
        <Skeleton className="h-56 !rounded-2xl" />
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
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <h2 className="text-[15px] font-semibold tracking-tight">Next steps</h2>
        {steps.length > 0 && <span className="text-xs font-medium text-muted tabular-nums">{Math.min(4, steps.length)} to do</span>}
      </div>
      {steps.length === 0 ? (
        <div className="flex flex-col items-center px-5 py-8 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-success-soft text-success">
            <Check className="h-5 w-5" />
          </span>
          <p className="mt-3 text-sm font-semibold">You&apos;re all caught up</p>
          <p className="mt-1 text-[13px] text-muted">New jobs arrive every morning.</p>
        </div>
      ) : (
        <ol className="divide-y divide-border">
          {steps.slice(0, 4).map((st, i) => (
            <li key={i}>
              <Link href={st.href} className="group flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-surface-2/60">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[11px] font-semibold text-muted tabular-nums group-hover:bg-foreground group-hover:text-background">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] leading-snug">{st.text}</span>
                  <span className="mt-1 block text-xs text-muted">{st.meta}</span>
                </span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted/60 transition group-hover:translate-x-0.5 group-hover:text-foreground" />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* This week's applications against the user's weekly goal (changeable here). */
function WeekTile({ applied, goal, onGoal }: { applied: number; goal: number; onGoal: (n: number) => Promise<void> }) {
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
  if (editing)
    return (
      <div>
        <p className="text-[13px] font-medium text-muted">Weekly goal</p>
        <div className="mt-2 flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={100}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => (e.key === "Enter" ? save() : e.key === "Escape" && setEditing(false))}
            className="focus-ring h-9 w-16 rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums"
            aria-label="Applications a week"
            autoFocus
          />
          <span className="text-xs text-muted">a week</span>
        </div>
        <div className="mt-2 flex gap-3 text-xs font-medium">
          <button type="button" onClick={save} disabled={saving} className="text-foreground underline">
            {saving ? "Saving..." : "Save"}
          </button>
          <button type="button" onClick={() => setEditing(false)} className="text-muted hover:text-foreground">
            Cancel
          </button>
        </div>
      </div>
    );
  return (
    <StatTile
      label="Applied this week"
      icon={
        <button
          type="button"
          onClick={() => (setValue(String(goal)), setEditing(true))}
          className="focus-ring -m-1 rounded p-1 text-muted/70 hover:text-foreground"
          title="Change weekly goal"
          aria-label="Change weekly goal"
        >
          <Target className="h-4 w-4" />
        </button>
      }
      value={
        <>
          {applied}
          <span className="text-base font-medium text-muted"> / {goal}</span>
        </>
      }
    >
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div
          className={`h-full rounded-full transition-all ${applied >= goal ? "bg-success" : "bg-foreground"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-muted">{applied >= goal ? "Goal reached" : `${goal - applied} more to reach your goal`}</p>
    </StatTile>
  );
}
