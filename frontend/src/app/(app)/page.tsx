"use client";

import {
  AlarmClock,
  BookOpen,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Circle,
  Hourglass,
  Gauge,
  Inbox,
  Megaphone,
  Send,
  Sparkles,
  Trophy,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { JobCard } from "@/components/JobCard";
import { ResultsCard } from "@/components/ResultsCard";
import { RunPanel } from "@/components/RunPanel";
import { Card, EmptyState, ErrorBox, JobCardSkeleton, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh } from "@/lib/freshness";
import type { Job, Stats } from "@/lib/types";

const DEFAULT_MIN_SCORE = 60;
const SHOW_MATCHES = 8;
const SHOW_PENDING = 5;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [matches, setMatches] = useState<Job[] | null>(null); // AI-scored, at or above the user's threshold
  const [pending, setPending] = useState<Job[]>([]); // found, not scored yet
  const [minScore, setMinScore] = useState(DEFAULT_MIN_SCORE);
  const [name, setName] = useState("");
  const [scamHidden, setScamHidden] = useState(0); // scam-risk jobs kept off the dashboard (still listed under Jobs)
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState(0); // bumps the results card after a status change
  const [followUps, setFollowUps] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, cfg, all] = await Promise.all([api.stats(), api.config(), api.jobs()]);
      const threshold = cfg.ai.show_min_score ?? DEFAULT_MIN_SCORE;
      const scam = (j: Job) => j.trust?.level === "scam";
      const toReview = (j: Job) => (j.status === "new" || j.status === "shortlisted") && !scam(j);
      setStats(s);
      setMinScore(threshold);
      setName(cfg.profile.name?.split(" ")[0] ?? "");
      // Fresh good matches first (applying in the first day or two gets noticed more), then by score.
      const good = all.filter((j) => toReview(j) && j.score !== null && j.score >= threshold);
      good.sort((a, b) => Number(isFresh(b)) - Number(isFresh(a)) || (b.score ?? 0) - (a.score ?? 0));
      setMatches(good);
      setPending(all.filter((j) => j.status === "new" && j.score === null && !scam(j)));
      setScamHidden(all.filter((j) => (j.status === "new" || j.status === "shortlisted") && scam(j)).length);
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
      .catch(() => {});
  }, [changes]);

  // A card changed status: keep it only while it still needs review.
  function onJobChange(u: Job) {
    const keep = (list: Job[]) =>
      list.flatMap((x) => (x.id !== u.id ? [x] : ["new", "shortlisted"].includes(u.status) ? [u] : []));
    setMatches((m) => keep(m ?? []));
    setPending((p) => keep(p).filter((x) => x.status === "new"));
    api.stats().then(setStats).catch(() => {});
    setChanges((n) => n + 1);
  }

  const c = stats?.counts ?? {};
  const freshCount = (matches ?? []).filter(isFresh).length;
  const setupDone = stats && stats.resume_found && stats.search_reviewed && stats.ai_key_set && stats.referrals_set;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium text-accent">{greeting()}{name ? `, ${name}` : ""} 👋</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Let&apos;s find your <span className="text-gradient">next role</span>
        </h1>
      </div>

      <ErrorBox message={error} />

      {/* Until the first data arrives, one placeholder for everything: parts appearing one by one (the setup
          checklist above the stats, then the matches) made the page jump while loading. */}
      {!stats && !error ? (
        <DashboardSkeleton />
      ) : (
        <>
          {stats && !setupDone && <SetupChecklist stats={stats} />}

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard loading={!stats} icon={<Inbox />} tone="indigo" label="To review" value={(c.new ?? 0) + (c.shortlisted ?? 0)} />
            <StatCard loading={!stats} icon={<Send />} tone="sky" label="Applied" value={c.applied ?? 0} />
            <StatCard loading={!stats} icon={<Users />} tone="emerald" label="Interviews" value={c.interview ?? 0} />
            <StatCard loading={!stats} icon={<Trophy />} tone="amber" label="Offers" value={c.offer ?? 0} />
          </div>

          <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} limits={stats?.limits} />

          <ResultsCard refreshKey={changes} />

          <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
            <section className="min-w-0 space-y-8">
              <div>
                <SectionTitle
                  icon={<Sparkles className="h-4 w-4" />}
                  aside={
                    <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                      {matches && matches.length > SHOW_MATCHES ? `All ${matches.length} matches` : "All jobs"}{" "}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  }
                >
                  Top matches for you
                  <span className="text-xs font-normal text-muted">score {minScore}+</span>
                </SectionTitle>
                {freshCount > 0 && (
                  <p className="-mt-2 mb-4 text-xs text-muted">
                    <b className="text-foreground">{freshCount} posted in the last 2 days</b>, shown first. Apply to these
                    today: early applications get noticed more.
                  </p>
                )}
                {scamHidden > 0 && (
                  <p className="-mt-2 mb-4 text-xs text-muted">
                    {scamHidden} {scamHidden === 1 ? "job" : "jobs"} with scam signs {scamHidden === 1 ? "is" : "are"} not shown here.{" "}
                    <Link href="/jobs" className="font-medium text-foreground underline">
                      See them under Jobs
                    </Link>
                    .
                  </p>
                )}
                <div className="space-y-4">
                  {matches === null ? (
                    <>
                      <JobCardSkeleton />
                      <JobCardSkeleton />
                    </>
                  ) : matches.length === 0 ? (
                    <EmptyState icon={<Briefcase className="h-6 w-6" />} title="No top matches yet">
                      {pending.length === 0 ? (
                        <>
                          Click <b>Find jobs now</b> and the agent will search, filter and rank jobs for you.
                        </>
                      ) : stats?.ai_key_set ? (
                        <>
                          {pending.length} new jobs are waiting below. Run the agent with <b>AI scoring</b> on to rank them by
                          how well they fit your resume.
                        </>
                      ) : (
                        <>
                          {pending.length} new jobs are waiting below.{" "}
                          {stats?.ai_blocked_reason ?? "Add an AI key in Settings to rank them by fit."}
                        </>
                      )}
                    </EmptyState>
                  ) : (
                    matches.slice(0, SHOW_MATCHES).map((j) => <JobCard key={j.id} job={j} onChange={onJobChange} />)
                  )}
                </div>
              </div>

              {pending.length > 0 && (
                <div>
                  <SectionTitle
                    icon={<Hourglass className="h-4 w-4" />}
                    aside={
                      <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                        {pending.length > SHOW_PENDING ? `All ${pending.length}` : "All jobs"} <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    }
                  >
                    New, not scored yet
                    <span className="text-xs font-normal text-muted">{pending.length} jobs</span>
                  </SectionTitle>
                  <div className="space-y-4">
                    {pending.slice(0, SHOW_PENDING).map((j) => (
                      <JobCard key={j.id} job={j} onChange={onJobChange} />
                    ))}
                  </div>
                </div>
              )}
            </section>

            <aside className="space-y-6">
              {followUps > 0 && (
                <Link href="/tracker" className="card group flex items-center gap-3 border-foreground p-4 transition hover:border-foreground">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                    <AlarmClock className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {followUps} follow-up{followUps > 1 ? "s" : ""} due
                    </span>
                    <span className="block text-xs text-muted">No answer for a week. Messages are ready.</span>
                  </span>
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </Link>
              )}
              <Link href="/score" className="card group flex items-center gap-3 p-4 transition hover:border-foreground">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
              <Gauge className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Your resume score</span>
              <span className="block text-xs text-muted">How you compare with what jobs like yours ask for</span>
            </span>
            <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </Link>
          <Link href="/share" className="card group flex items-center gap-3 p-4 transition hover:border-foreground">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                  <Megaphone className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Let recruiters find you</span>
                  <span className="block text-xs text-muted">A ready &quot;open to work&quot; post for LinkedIn and X</span>
                </span>
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </Link>
              <Link href="/guide" className="card group flex items-center gap-3 p-4 transition hover:border-foreground">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                  <BookOpen className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">How to get shortlisted</span>
                  <span className="block text-xs text-muted">The 30-minute daily routine</span>
                </span>
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </Link>
              <Card>
                <SectionTitle icon={<TrendingUp className="h-4 w-4" />}>Skills in demand</SectionTitle>
                {!stats ? (
                  <div className="space-y-3">
                    {[0, 1, 2].map((i) => <Skeleton key={i} className="h-6" />)}
                  </div>
                ) : stats.top_missing_skills.length === 0 ? (
                  <p className="text-sm text-muted">
                    After AI scores some jobs, the skills employers ask for that your resume lacks show up here.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {stats.top_missing_skills.map((s) => {
                      const max = stats.top_missing_skills[0].count;
                      return (
                        <li key={s.skill}>
                          <div className="mb-1 flex justify-between text-sm">
                            <span>{s.skill}</span>
                            <span className="text-muted tabular-nums">
                              {s.count} {s.count === 1 ? "job" : "jobs"}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-surface-2">
                            <div className="gradient-accent h-1.5 rounded-full" style={{ width: `${(s.count / max) * 100}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>

              <Card>
                <SectionTitle icon={<Briefcase className="h-4 w-4" />}>Pipeline</SectionTitle>
                <dl className="space-y-2.5 text-sm">
                  <Row label="Jobs tracked" value={stats?.total_jobs} />
                  <Row label="AI scored" value={stats?.scored} />
                  <Row label="Average match" value={stats ? (stats.scored ? `${stats.avg_score}%` : "—") : undefined} />
                  <Row label="Skipped" value={c.skipped ?? (stats ? 0 : undefined)} />
                  <Row label="Rejected" value={c.rejected ?? (stats ? 0 : undefined)} />
                </dl>
              </Card>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

const TONES = {
  indigo: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400",
  sky: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400",
  emerald: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400",
  amber: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400",
};

function StatCard({
  icon,
  label,
  value,
  tone,
  loading,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  tone: keyof typeof TONES;
  loading: boolean;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl [&_svg]:h-[18px] [&_svg]:w-[18px] ${TONES[tone]}`}>
          {icon}
        </span>
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-12" /> : <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{value}</p>}
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | number }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value ?? <Skeleton className="h-4 w-8" />}</dd>
    </div>
  );
}

function SetupChecklist({ stats }: { stats: Stats }) {
  const items = [
    { done: stats.resume_found, title: "Upload your resume", body: "So the AI can match jobs to you.", href: "/settings" },
    {
      done: stats.search_reviewed,
      title: "Set what you're looking for",
      body: "New accounts start with example keywords, skills and cities. Change them to yours and save.",
      href: "/settings",
    },
    stats.ai_billing === "platform"
      ? { done: true, title: "AI included", body: "AI scoring and cover letters are included. No key needed.", href: "/settings#keys" }
      : stats.ai_provider === "gemini"
      ? {
          done: stats.ai_key_set,
          title: "Add your free Gemini key",
          body: "Enables AI scoring and cover letters at no cost (daily limits apply).",
          href: "/settings#keys",
        }
      : {
          done: stats.ai_key_set,
          title: "Add your Claude API key",
          body: "Enables AI scoring and cover letters. You pay Anthropic directly for what you use.",
          href: "/settings#keys",
        },
    {
      done: !!stats.referrals_set,
      title: "Add your college & past companies",
      body: "JobPilot then finds alumni and ex-colleagues at each company: the best way to get a referral.",
      href: "/settings",
    },
  ];
  const doneCount = items.filter((i) => i.done).length;

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">Finish setting up</h2>
          <p className="text-sm text-muted">{doneCount} of {items.length} done.</p>
        </div>
        <div className="h-2 w-32 rounded-full bg-surface-2">
          <div className="gradient-accent h-2 rounded-full transition-all" style={{ width: `${(doneCount / items.length) * 100}%` }} />
        </div>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((i) => (
          <li key={i.title}>
            <a
              href={i.href}
              target={i.href.startsWith("http") ? "_blank" : undefined}
              rel="noopener noreferrer"
              className={`flex h-full gap-3 rounded-xl border p-4 transition ${
                i.done ? "border-neutral-500/30 bg-neutral-500/5" : "border-border hover:border-accent/50 hover:bg-surface-2"
              }`}
            >
              {i.done ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-neutral-500" />
              ) : (
                <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
              )}
              <span>
                <span className={`block text-sm font-medium ${i.done ? "text-muted line-through" : ""}`}>{i.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">{i.body}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[106px] !rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-40 !rounded-2xl" />
      <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <JobCardSkeleton />
          <JobCardSkeleton />
        </div>
        <Skeleton className="h-64 !rounded-2xl" />
      </div>
    </div>
  );
}
