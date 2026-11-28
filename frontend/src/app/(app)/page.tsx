"use client";

import {
  AlarmClock,
  ArrowRight,
  Briefcase,
  ChevronDown,
  Hourglass,
  Inbox,
  Send,
  Sparkles,
  Trophy,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { JobCard } from "@/components/JobCard";
import { JobDrawer } from "@/components/JobDrawer";
import { QuickSetup } from "@/components/QuickSetup";
import { ResultsCard } from "@/components/ResultsCard";
import { RunPanel } from "@/components/RunPanel";
import { Card, EmptyState, ErrorBox, JobCardSkeleton, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh } from "@/lib/freshness";
import type { AppConfig, Job, Stats } from "@/lib/types";

const DEFAULT_MIN_SCORE = 60;
const SHOW_MATCHES = 6;
const SHOW_PENDING = 5;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [matches, setMatches] = useState<Job[] | null>(null); // AI-scored, at or above the user's threshold
  const [pending, setPending] = useState<Job[]>([]); // found, not scored yet
  const [showPending, setShowPending] = useState(false);
  const [minScore, setMinScore] = useState(DEFAULT_MIN_SCORE);
  const [name, setName] = useState("");
  const [scamHidden, setScamHidden] = useState(0); // scam-risk jobs kept off the dashboard (still listed under Jobs)
  const [error, setError] = useState<string | null>(null);
  const [changes, setChanges] = useState(0); // bumps the results card after a status change
  const [followUps, setFollowUps] = useState(0);
  const [previewId, setPreviewId] = useState<number | null>(null);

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
      .catch(() => { });
  }, [changes]);

  // A card changed status: keep it only while it still needs review.
  function onJobChange(u: Job) {
    const keep = (list: Job[]) =>
      list.flatMap((x) => (x.id !== u.id ? [x] : ["new", "shortlisted"].includes(u.status) ? [u] : []));
    setMatches((m) => keep(m ?? []));
    setPending((p) => keep(p).filter((x) => x.status === "new"));
    api.stats().then(setStats).catch(() => { });
    setChanges((n) => n + 1);
  }

  const c = stats?.counts ?? {};
  const freshCount = (matches ?? []).filter(isFresh).length;
  const needsOnboarding = !!stats && (!stats.resume_found || !stats.search_reviewed);
  const hasApplications = (c.applied ?? 0) + (c.interview ?? 0) + (c.offer ?? 0) + (c.rejected ?? 0) > 0;
  const showInsights = !!stats && (stats.total_jobs > 0 || !needsOnboarding);
  const hasSidebar = followUps > 0 || (stats?.top_missing_skills.length ?? 0) > 0;
  const shownMatches = useMemo(() => (matches ?? []).slice(0, SHOW_MATCHES), [matches]);
  const previewList = useMemo(
    () => (showPending ? [...shownMatches, ...pending.slice(0, SHOW_PENDING)] : shownMatches),
    [shownMatches, pending, showPending],
  );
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
      </div>

      <ErrorBox message={error} />

      {!stats && !error ? (
        <DashboardSkeleton />
      ) : (
        <>
          {needsOnboarding && config && <QuickSetup stats={stats} config={config} onDone={load} />}

          <RunPanel onFinished={load} aiReady={!!stats?.ai_key_set} limits={stats?.limits} config={config} onConfigSaved={load} />

          {showInsights && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <StatCard href="/jobs" icon={<Inbox />} label="To review" value={(c.new ?? 0) + (c.shortlisted ?? 0)} />
                <StatCard href="/tracker" icon={<Send />} label="Applied" value={c.applied ?? 0} />
                <StatCard href="/tracker" icon={<Users />} label="Interviews" value={c.interview ?? 0} />
                <StatCard href="/tracker" icon={<Trophy />} label="Offers" value={c.offer ?? 0} />
              </div>

              <div className={hasSidebar ? "grid gap-8 lg:grid-cols-[1fr_290px]" : ""}>
                <section className="min-w-0 space-y-6">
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
                        <b className="text-foreground">{freshCount} posted in the last 2 days</b>, shown first — early
                        applications get noticed more.
                      </p>
                    )}
                    {scamHidden > 0 && (
                      <p className="-mt-2 mb-4 text-xs text-muted">
                        {scamHidden} {scamHidden === 1 ? "job" : "jobs"} with scam signs hidden here.{" "}
                        <Link href="/jobs" className="font-medium text-foreground underline">
                          See under Jobs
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
                              Click <b>Find jobs now</b> above to search, filter and rank jobs for you.
                            </>
                          ) : stats?.ai_key_set ? (
                            <>
                              {pending.length} new jobs are waiting below. Run with <b>AI scoring</b> on to rank them by fit.
                            </>
                          ) : (
                            <>
                              {pending.length} new jobs are waiting below.{" "}
                              {stats?.ai_blocked_reason ?? "Add an AI key in Settings to rank them by fit."}
                            </>
                          )}
                        </EmptyState>
                      ) : (
                        shownMatches.map((j) => (
                          <JobCard key={j.id} job={j} onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                        ))
                      )}
                    </div>
                  </div>

                  {pending.length > 0 && (
                    <div className="card p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm">
                          <Hourglass className="h-4 w-4 text-muted" />
                          <span className="font-medium">{pending.length} new jobs not scored yet</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setShowPending((v) => !v)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground"
                          >
                            {showPending ? "Hide" : "Preview"}
                            <ChevronDown className={`h-3.5 w-3.5 transition ${showPending ? "rotate-180" : ""}`} />
                          </button>
                          <Link href="/jobs" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                            See all in Jobs <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>
                      </div>
                      {showPending && (
                        <div className="mt-4 space-y-4 border-t border-border pt-4">
                          {pending.slice(0, SHOW_PENDING).map((j) => (
                            <JobCard key={j.id} job={j} onPreview={(item) => setPreviewId(item.id)} onChange={onJobChange} />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {hasSidebar && (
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
                          <span className="block text-xs text-muted">No answer for a week. Messages ready.</span>
                        </span>
                        <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                      </Link>
                    )}

                    {stats && stats.top_missing_skills.length > 0 && (
                      <Card>
                        <SectionTitle icon={<TrendingUp className="h-4 w-4" />}>Skills in demand</SectionTitle>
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
                      </Card>
                    )}
                  </aside>
                )}
              </div>

              {hasApplications && <ResultsCard refreshKey={changes} />}
            </>
          )}
        </>
      )}

      <JobDrawer
        jobId={previewId}
        hasPrev={previewIdx > 0}
        hasNext={previewIdx >= 0 && previewIdx < previewList.length - 1}
        onPrev={() => previewIdx > 0 && setPreviewId(previewList[previewIdx - 1].id)}
        onNext={() => previewIdx >= 0 && previewIdx < previewList.length - 1 && setPreviewId(previewList[previewIdx + 1].id)}
        onClose={() => setPreviewId(null)}
        onChange={onJobChange}
      />
    </div>
  );
}

function StatCard({
  href,
  icon,
  label,
  value,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  value: number;
}) {
  return (
    <Link href={href} className="card p-4 transition hover:border-foreground/40 sm:p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 [&_svg]:h-4 [&_svg]:w-4">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">{value}</p>
    </Link>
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
