"use client";

import { useUrlParam } from "@/lib/useUrlParam";
import { Clock, MapPin, Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { JobDrawer } from "@/components/JobDrawer";
import { DashboardBentoBody } from "@/components/PageSkeletons";
import { QuickSetup } from "@/components/QuickSetup";
import { DailySearchCard } from "@/components/DailySearchCard";
import { TipsPrompt } from "@/components/TipsEmails";
import { DailyPrompt } from "@/components/DailyPrompt";
import { ProfileCompletion } from "@/components/PhoneVerify";
import { useUser } from "@/components/Nav";
import { RunPanel } from "@/components/RunPanel";
import { useToast } from "@/components/Toast";
import { ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh, isNewToday, postedShort } from "@/lib/freshness";
import type { AppConfig, FollowUp, Funnel, Job, PortalFreshness, Stats } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

const DEFAULT_MIN_SCORE = 60;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function relativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms) || ms < 0) return "today";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function getInitials(name?: string | null) {
  return (name || "A")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

const MATCH_TABS = ["best", "new", "saved"] as const;
const NO_FOLLOWUPS: FollowUp[] = [];

export default function DashboardPage() {
  const toast = useToast();
  const me = useUser();
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [allJobs, setAllJobs] = useState<Job[]>([]);
  // undefined / null below = still loading: those cards show "…" until their own answer comes in.
  const [followUpsData, setFollowUps] = useState<FollowUp[] | null>(null);
  const followUps = followUpsData ?? NO_FOLLOWUPS;
  const [funnel, setFunnel] = useState<Funnel | null | undefined>(undefined);
  const [portals, setPortals] = useState<PortalFreshness[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [addingJob, setAddingJob] = useState(false);
  const [showRunPanel, setShowRunPanel] = useState(false);
  // New jobs from a search the user just ran here: asks once whether they want it every day (DailyPrompt).
  const [justFound, setJustFound] = useState<number | null>(null);
  const [startingRun, setStartingRun] = useState(false);
  const [matchTab, setMatchTab] = useUrlParam<"best" | "new" | "saved">("matches", "best", MATCH_TABS);

  const load = useCallback(async () => {
    // The side cards load on their own, so a slow one never holds up the page: each shows
    // its old value, or "…", until its answer comes in. Only stats, settings and jobs are waited for together.
    api.followups().then(setFollowUps, () => setFollowUps([]));
    api.funnel(30).then(setFunnel, () => setFunnel(null));
    api.portalFreshness().then((r) => setPortals(r.portals), () => setPortals([]));
    try {
      const [s, cfg, all] = await Promise.all([api.stats(), api.config(), api.jobs()]);
      setStats(s);
      setConfig(cfg);
      setAllJobs(all);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function onJobChange(u: Job) {
    setAllJobs((prev) => prev.map((x) => (x.id === u.id ? u : x)));
    api.stats().then(setStats).catch(() => {});
    api.followups().then(setFollowUps).catch(() => {});
  }

  async function handleFindJobsNow() {
    setStartingRun(true);
    setShowRunPanel(true);
    try {
      await api.startRun(false);
      toast("Searching job boards for your roles…");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start search");
    } finally {
      setStartingRun(false);
    }
  }

  const threshold = config?.ai.show_min_score ?? DEFAULT_MIN_SCORE;
  // Never greet with an email address: only a real name set in the profile.
  const rawName = config?.profile.name?.trim() ?? "";
  const firstName = rawName && !rawName.includes("@") ? rawName.split(" ")[0] : "";

  const scamJobs = useMemo(() => allJobs.filter((j) => j.trust?.level === "scam"), [allJobs]);
  const skippedJobs = useMemo(() => allJobs.filter((j) => j.status === "skipped"), [allJobs]);
  const reviewable = useMemo(
    () => allJobs.filter((j) => (j.status === "new" || j.status === "shortlisted") && j.trust?.level !== "scam"),
    [allJobs],
  );

  const rankedMatches = useMemo(() => {
    const good = reviewable.filter((j) => j.score !== null && j.score >= threshold);
    good.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || Number(isFresh(b)) - Number(isFresh(a)));
    return good; // only AI-scored jobs: a "best match" must have a real score behind it
  }, [reviewable, threshold]);
  const unscoredCount = useMemo(() => reviewable.filter((j) => j.score === null).length, [reviewable]);

  const todayJobs = useMemo(() => {
    const list = allJobs.filter((j) => isNewToday(j) && j.status !== "skipped" && j.trust?.level !== "scam");
    list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.skill_matches.length - a.skill_matches.length || b.id - a.id);
    return list;
  }, [allJobs]);

  const savedJobs = useMemo(
    () =>
      allJobs
        .filter((j) => j.status === "shortlisted" && j.trust?.level !== "scam")
        .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.id - a.id),
    [allJobs],
  );

  const bestMatch = rankedMatches[0] ?? null;
  const tabRows = useMemo(() => {
    const src = matchTab === "best" ? rankedMatches : matchTab === "new" ? todayJobs : savedJobs;
    return src.filter((j) => !bestMatch || j.id !== bestMatch.id || matchTab !== "best").slice(0, 3);
  }, [matchTab, rankedMatches, todayJobs, savedJobs, bestMatch]);

  // "Do these today": real, dated work first (follow-ups due, interviews), then the best new chance.
  const todayActions = useMemo(() => {
    const out: { key: string; title: string; detail: string; href: string }[] = [];
    if (followUps.length > 0) {
      const f = followUps[0];
      out.push({
        key: "followup",
        title: `Send follow-up to ${f.job.company}`,
        detail: followUps.length > 1 ? `Draft ready · ${followUps.length - 1} more due` : "Draft ready to send",
        href: "/tracker#follow-ups",
      });
    }
    const interview = allJobs.find((j) => j.status === "interview");
    if (interview) {
      out.push({
        key: "interview",
        title: `Prepare for ${interview.company} interview`,
        detail: interview.has_interview_prep ? "Prep pack ready" : "Make a prep pack",
        href: `/jobs/${interview.id}`,
      });
    }
    const top = rankedMatches[0];
    if (top) {
      out.push({
        key: "apply",
        title: `Apply to ${top.title}`,
        detail: `${top.company} · ${top.score}% match`,
        href: `/jobs/${top.id}`,
      });
    }
    // A tracked portal profile gone stale (Naukri 7 days, others 10): recruiters' search ranks it lower.
    const stale = portals.filter((p) => p.stale).sort((a, b) => (b.days ?? 0) - (a.days ?? 0))[0];
    if (stale) {
      out.push({
        key: "portal",
        title: `Update your ${stale.name} profile`,
        detail: `Last updated ${stale.days} days ago · fresh profiles show up first`,
        href: "/score?tab=found",
      });
    }
    const fresh = allJobs.filter((j) => isNewToday(j) && j.status === "new" && j.trust?.level !== "scam").length;
    if (fresh > 0) {
      out.push({
        key: "review",
        title: `Review ${fresh} new ${fresh === 1 ? "job" : "jobs"} from today`,
        detail: "Save the good ones, skip the rest",
        href: "/jobs?today=1",
      });
    }
    return out.slice(0, 3);
  }, [followUps, allJobs, rankedMatches, portals]);

  const replyRate = funnel ? Math.round(funnel.rates.reply) : 0;
  const interviewCount = stats?.counts.interview ?? 0;
  const nextInterviewJob = useMemo(
    () => allJobs.find((j) => j.status === "interview") ?? null,
    [allJobs],
  );

  // Recent activity items
  const activityFeed = useMemo(() => {
    const items: { dot: string; text: string; ago: string }[] = [];
    const tailored = allJobs.find((j) => j.has_tailored_resume);
    if (tailored) {
      items.push({
        dot: "var(--green)",
        text: `Resume tailored for ${tailored.company}`,
        ago: relativeTime(tailored.status_at || tailored.fetched_at),
      });
    }
    if (nextInterviewJob) {
      items.push({
        dot: "var(--deep)",
        text: `${nextInterviewJob.company} moved to Interview`,
        ago: relativeTime(nextInterviewJob.interview_at || nextInterviewJob.status_at),
      });
    }
    if (scamJobs[0]) {
      items.push({
        dot: "var(--danger)",
        text: `Scam flagged: “${scamJobs[0].title.slice(0, 24)}”`,
        ago: relativeTime(scamJobs[0].fetched_at),
      });
    }
    return items.slice(0, 3);
  }, [allJobs, nextInterviewJob, scamJobs]);

  const needsOnboarding = !!stats && (!stats.resume_found || !stats.search_reviewed);
  const previewList = useMemo(() => {
    const combined = bestMatch ? [bestMatch, ...tabRows.filter((j) => j.id !== bestMatch.id)] : tabRows;
    return combined;
  }, [bestMatch, tabRows]);
  const previewIdx = useMemo(
    () => (previewId === null ? -1 : previewList.findIndex((j) => j.id === previewId)),
    [previewId, previewList],
  );

  const coinsBalance = stats?.coins && !stats.coins.admin ? stats.coins.balance : null;
  const perAppCost =
    stats?.coins?.rates
      ? Math.max(
          1,
          (stats.coins.rates.score ?? 1) +
            (stats.coins.rates.resume ?? 3) +
            (stats.coins.rates.cover_letter ?? 2) +
            (stats.coins.rates.email ?? 1),
        )
      : 7;
  const appsLeft = coinsBalance !== null ? Math.floor(coinsBalance / perAppCost) : 0;

  return (
    <div className="aa-dash-grid">
      {/* Main Bento Column */}
      <div className="aa-dash-main">
        {/* Header (.hd) */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[14px] text-[var(--muted)] sm:text-[16px]">
              {greeting()}
              {firstName ? `, ${firstName}` : ""}
            </p>
            <h1 className="mt-0.5 text-[24px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[30px] xl:text-[36px]">
              Your job search today
            </h1>
          </div>

          <div className="hidden flex-wrap items-center gap-2.5 sm:flex">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("applyalter:command"))}
              className="focus-ring flex w-[200px] items-center gap-2 rounded-[12px] bg-[var(--surface-2)] px-3.5 py-2.5 text-left text-[14px] text-[var(--muted)] transition hover:bg-[var(--mint)] xl:w-[240px] dark:bg-[var(--surface-2)]"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Search jobs, companies</span>
            </button>
            <button
              type="button"
              onClick={handleFindJobsNow}
              disabled={startingRun}
              className="btn-press focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold whitespace-nowrap"
            >
              {startingRun ? "Starting…" : "Find jobs now"}
            </button>
            <button
              type="button"
              onClick={() => setAddingJob(true)}
              className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold whitespace-nowrap"
            >
              + Add a job
            </button>
          </div>
        </div>

        {/* Phone quick actions: right under the header, where the thumb starts */}
        <div className="mt-3.5 flex gap-2.5 sm:hidden">
          <button
            type="button"
            onClick={handleFindJobsNow}
            disabled={startingRun}
            className="btn-press focus-ring flex-1 rounded-[12px] px-3.5 py-2.5 text-[14px] font-bold"
          >
            {startingRun ? "Searching…" : "Find jobs now"}
          </button>
          <button
            type="button"
            onClick={() => setAddingJob(true)}
            className="btn-press btn-press-fill focus-ring flex-1 rounded-[12px] px-3.5 py-2.5 text-[14px] font-bold"
          >
            <Plus className="mr-1 inline h-4 w-4" aria-hidden="true" />
            Add a job
          </button>
        </div>

        <div className="mt-4">
          <ErrorBox message={error} />
        </div>

        {!stats && !error ? (
          <DashboardBentoBody />
        ) : (
          <>
            <SafeSection name="Email question"><TipsPrompt /></SafeSection>
            {!needsOnboarding && (
              <div className="mt-5">
                <ProfileCompletion user={me} />
              </div>
            )}

            {justFound != null && (
              <div className="mt-5">
                <SafeSection name="Daily search question">
                  <DailyPrompt found={justFound} onClose={() => setJustFound(null)} />
                </SafeSection>
              </div>
            )}

            {!needsOnboarding && (
              <div className="mt-5">
                <SafeSection name="Daily job list">
                  <DailySearchCard />
                </SafeSection>
              </div>
            )}

            {needsOnboarding && config && (
              <div className="mt-5">
                <SafeSection name="Quick setup">
                  <QuickSetup stats={stats!} config={config} onDone={load} onSearchReady={() => void handleFindJobsNow()} />
                </SafeSection>
              </div>
            )}

            {(showRunPanel || !stats?.total_jobs) && (
              <div className="mt-5">
                <SafeSection name="Job search">
                  <RunPanel
                    onFinished={(result) => {
                      load();
                      setShowRunPanel(false);
                      if (result) setJustFound(result.new_jobs);
                    }}
                    aiReady={!!stats?.ai_key_set}
                    config={config}
                    onConfigSaved={load}
                  />
                </SafeSection>
              </div>
            )}

            {todayActions.length > 0 && (
              <section aria-labelledby="today-actions" className="mt-5 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:rounded-[22px] sm:p-5">
                <h2 id="today-actions" className="text-[15px] font-semibold sm:text-[17px]">
                  Do these today
                </h2>
                <ol className="mt-2.5 divide-y divide-[var(--line)]">
                  {todayActions.map((a, i) => (
                    <li key={a.key}>
                      <Link href={a.href} className="focus-ring group flex items-center gap-3 rounded-[10px] py-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--mint)] text-[12px] font-bold text-[var(--foreground)] tabular-nums">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-semibold group-hover:underline">{a.title}</span>
                          <span className="block truncate text-[12.5px] text-[var(--muted)]">{a.detail}</span>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-[var(--muted)] group-hover:text-[var(--foreground)]">
                          →
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* 12-Col Soft Finance Bento Grid */}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-6 sm:gap-[14px] lg:grid-cols-12">
              {/* Best match today (5 of 12 columns on desktop, next to the list; full width on tablet/phone) */}
              <div
                className="col-span-2 rounded-[20px] border border-[var(--line)] p-4 sm:col-span-6 sm:rounded-[22px] sm:p-5 lg:col-span-5"
                style={{ background: "linear-gradient(140deg, var(--mint) 0%, var(--surface) 65%)" }}
              >
                <div className="flex items-baseline justify-between gap-2.5">
                  <h2 className="text-[15px] font-semibold sm:text-[17px]">Best match today</h2>
                  <span className="text-[12.5px] text-[var(--muted)] sm:text-[13px]">
                    {bestMatch ? postedShort(bestMatch, "Fresh") : "Ready"}
                  </span>
                </div>

                {bestMatch ? (
                  <>
                    {bestMatch.score != null && (
                      <p className="mt-2.5 text-[42px] leading-none font-light tracking-[-0.04em] text-[var(--foreground)] tabular-nums sm:text-[54px]">
                        {bestMatch.score}
                      </p>
                    )}
                    <p className="mt-2.5 text-[18px] leading-snug font-semibold sm:text-[20px]">{bestMatch.title}</p>
                    <p className="mt-0.5 text-[13px] text-[var(--muted)] sm:text-[14px]">
                      {bestMatch.company}
                      {bestMatch.location ? ` · ${bestMatch.location}` : ""}
                      {bestMatch.salary ? ` · ${bestMatch.salary}` : ""}
                    </p>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(bestMatch.matching.length ? bestMatch.matching : bestMatch.skill_matches)
                        .slice(0, 4)
                        .map((sk) => (
                          <span
                            key={sk}
                            className="rounded-[6px] bg-[var(--mint)] px-2 py-0.5 text-[12px] font-semibold text-[var(--foreground)] sm:text-[13px]"
                          >
                            {sk}
                          </span>
                        ))}
                      {bestMatch.missing.slice(0, 2).map((sk) => (
                        <span
                          key={sk}
                          className="rounded-[6px] border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[12px] font-medium text-[var(--muted)] sm:text-[13px]"
                        >
                          + {sk}
                        </span>
                      ))}
                    </div>

                    <div className="mt-[18px] flex flex-wrap gap-2.5">
                      <Link
                        href={`/jobs/${bestMatch.id}`}
                        className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold"
                      >
                        Review &amp; apply
                      </Link>
                      <button
                        type="button"
                        onClick={() => setPreviewId(bestMatch.id)}
                        className="btn-press focus-ring rounded-[12px] px-4 py-[11px] text-[14px] font-bold"
                      >
                        Quick preview
                      </button>
                    </div>
                    <p className="mt-3 text-[12.5px] text-[var(--muted)] sm:text-[13px]">
                      {bestMatch.has_tailored_resume
                        ? "Resume already tailored for this job"
                        : "Score and tailor your resume from one click"}
                    </p>
                  </>
                ) : (
                  <div className="py-6">
                    <p className="text-[38px] leading-none font-light tracking-[-0.04em] text-[var(--muted)]">—</p>
                    <p className="mt-3 text-[15px] text-[var(--muted)]">
                      {unscoredCount > 0 ? (
                        <>
                          No scored match yet.{" "}
                          <Link href="/jobs" className="font-semibold text-[var(--foreground)] underline-offset-2 hover:underline">
                            {unscoredCount} {unscoredCount === 1 ? "job is" : "jobs are"} waiting to be scored
                          </Link>
                          .
                        </>
                      ) : (
                        "No jobs waiting yet. Press Find jobs now or add a job link directly."
                      )}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleFindJobsNow}
                        className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-2.5 text-[14px] font-bold"
                      >
                        Find jobs now
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingJob(true)}
                        className="btn-press focus-ring rounded-[12px] px-4 py-2.5 text-[14px] font-bold"
                      >
                        + Add a job
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Best / new / saved matches (7 of 12) */}
              <div className="col-span-2 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:col-span-6 sm:rounded-[22px] sm:p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex gap-1 overflow-x-auto rounded-[12px] bg-[var(--surface-2)] p-[3px] dark:bg-[var(--surface-2)]">
                    {(
                      [
                        { id: "best", label: `Best matches ${rankedMatches.length}` },
                        { id: "new", label: `All new ${todayJobs.length}` },
                        { id: "saved", label: `Saved ${savedJobs.length}` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setMatchTab(t.id)}
                        className={`focus-ring rounded-[10px] px-3 py-1.5 text-[13px] whitespace-nowrap transition ${
                          matchTab === t.id
                            ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                            : "text-[var(--muted)] hover:text-[var(--foreground)]"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <Link href="/jobs" className="text-[13px] font-semibold text-[var(--foreground)] hover:underline">
                    View all
                  </Link>
                </div>

                {tabRows.length === 0 ? (
                  <p className="mt-4 border-t border-[var(--line)] py-6 text-center text-[14px] text-[var(--muted)]">
                    No jobs in this tab yet.{" "}
                    <Link href="/jobs" className="font-semibold text-[var(--foreground)] underline">
                      Browse all jobs
                    </Link>
                  </p>
                ) : (
                  <div className="mt-1.5">
                    {tabRows.map((job, idx) => {
                      const mono = getInitials(job.company).slice(0, 1) || "?";
                      const score = job.score;
                      const segs = score !== null ? Math.max(1, Math.min(4, Math.round(score / 25))) : 0;
                      const fresh = isFresh(job);
                      const skills = (job.matching.length ? job.matching : job.skill_matches).slice(0, 3);
                      return (
                        <div
                          key={job.id}
                          className={`grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[44px_minmax(0,1fr)_52px_auto] sm:gap-3.5 sm:py-3.5 ${
                            idx > 0 ? "border-t border-[var(--line)]" : ""
                          }`}
                        >
                          <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--mint)] font-bold text-[var(--foreground)] sm:h-11 sm:w-11">
                            {mono}
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setPreviewId(job.id)}
                              className="focus-ring text-left font-semibold hover:underline"
                            >
                              <span className="text-[15px]">{job.title}</span>
                              {fresh && (
                                <span className="ml-1.5 inline-block rounded-full bg-[var(--mint)] px-[7px] py-[1px] text-[12px] font-bold text-[var(--gdark)]">
                                  {postedShort(job, "New")}
                                </span>
                              )}
                            </button>
                            <p className="truncate text-[13px] text-[var(--muted)] sm:text-[14px]">
                              {job.company}
                              {job.location ? ` · ${job.location}` : ""}
                              {job.salary ? ` · ${job.salary}` : ""}
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {skills.map((s) => (
                                <span
                                  key={s}
                                  className="rounded-[6px] bg-[var(--mint)] px-2 py-0.5 text-[12px] font-semibold text-[var(--foreground)]"
                                >
                                  {s}
                                </span>
                              ))}
                              {job.missing.slice(0, 1).map((m) => (
                                <span
                                  key={m}
                                  className="rounded-[6px] border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[12px] font-medium text-[var(--muted)]"
                                >
                                  + {m}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div>
                            <span className="block text-[22px] leading-none font-light tracking-[-0.03em] text-[var(--gdark)] tabular-nums sm:text-[26px]">
                              {score ?? "—"}
                            </span>
                            {score !== null && (
                              <div className="mt-1.5 flex gap-[3px]" aria-hidden="true">
                                {[1, 2, 3, 4].map((i) => (
                                  <span
                                    key={i}
                                    className={`h-1 flex-1 rounded-[3px] ${
                                      i <= segs ? "bg-[var(--green)]" : "bg-[var(--border)] dark:bg-[var(--line)]"
                                    }`}
                                  />
                                ))}
                              </div>
                            )}
                          </div>

                          <Link
                            href={`/jobs/${job.id}`}
                            className={`focus-ring col-span-3 justify-self-start rounded-[12px] px-4 py-[11px] text-[14px] font-bold whitespace-nowrap sm:col-span-1 sm:justify-self-auto ${
                              idx === 0 ? "btn-press btn-press-fill" : "btn-press"
                            }`}
                          >
                            {job.has_tailored_resume ? "Review & apply" : "Tailor resume"}
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                )}

                <p className="mt-2 border-t border-[var(--line)] pt-3 text-[13px] text-[var(--muted)]">
                  {scamJobs.length + skippedJobs.length} hidden: {skippedJobs.length} skipped, {scamJobs.length} scams
                  flagged
                </p>
              </div>

              {/* Three numbers: new today, reply rate, interviews or follow-ups */}
              <Link
                href="/jobs?today=1"
                className="focus-ring col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--border-strong)] sm:col-span-2 lg:col-span-4 sm:rounded-[22px] sm:p-5"
              >
                <span className="text-[12.5px] text-[var(--muted)] sm:text-[13px]">New jobs today</span>
                <p className="mt-2.5 text-[38px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[48px] xl:text-[54px]">
                  {todayJobs.length}
                </p>
                <p className="mt-2.5 text-[12px] text-[var(--muted)] sm:text-[13px]">
                  {scamJobs.length} scams flagged · {reviewable.length} to review
                </p>
              </Link>

              <Link
                href="/tracker"
                className="focus-ring col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--border-strong)] sm:col-span-2 lg:col-span-4 sm:rounded-[22px] sm:p-5"
              >
                <span className="text-[12.5px] text-[var(--muted)] sm:text-[13px]">Reply rate</span>
                <p className="mt-2.5 text-[38px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[48px] xl:text-[54px]">
                  {funnel === undefined ? "…" : replyRate}
                  <span className="text-[18px] text-[var(--muted)] sm:text-[22px]">%</span>
                </p>
                <p className="mt-2.5 text-[12px] text-[var(--muted)] sm:text-[13px]">
                  {funnel === undefined
                    ? "Loading…"
                    : funnel && funnel.totals.applied > 0
                    ? `${funnel.totals.replied} of ${funnel.totals.applied} replied · last 30 days`
                    : "No applications in the last 30 days"}
                </p>
              </Link>

              <Link
                href={nextInterviewJob ? `/jobs/${nextInterviewJob.id}` : followUps.length > 0 ? "/tracker#follow-ups" : "/tracker"}
                className="focus-ring col-span-2 rounded-[20px] bg-[var(--deep)] p-4 text-white transition hover:bg-[var(--deep-hover)] dark:bg-[var(--deep-hover)] dark:hover:bg-[var(--deep-hover)] sm:col-span-2 lg:col-span-4 sm:rounded-[22px] sm:p-5"
              >
                <span className="text-[12.5px] text-[var(--on-deep-muted)] sm:text-[13px]">
                  {nextInterviewJob ? "Interviews" : "Follow-ups due"}
                </span>
                <p className="mt-2.5 text-[32px] leading-none font-light tracking-[0.01em] tabular-nums sm:text-[38px] xl:text-[42px]">
                  {nextInterviewJob ? `${interviewCount} active` : followUpsData === null ? "…" : followUps.length}
                </p>
                <p className="mt-2.5 text-[13px] leading-snug text-[var(--border-strong)] sm:text-[14px]">
                  {nextInterviewJob ? (
                    <>
                      {nextInterviewJob.company}
                      <br />
                      {nextInterviewJob.has_interview_prep ? "Prep pack ready" : "Open interview prep"}
                    </>
                  ) : followUpsData === null ? (
                    <>Checking follow-ups…</>
                  ) : followUps.length > 0 ? (
                    <>
                      {followUps[0].job.company}
                      <br />
                      {followUps[0].mail ? "Send in the same Gmail thread →" : "Review & send →"}
                    </>
                  ) : (
                    <>
                      All caught up
                      <br />
                      Open tracker
                    </>
                  )}
                </p>
              </Link>

            </div>

          </>
        )}
      </div>

      {/* Right Panel (.aa-side: 300px on desktop, 272px on laptop, grid below on tablet/phone) */}
      <aside className="aa-side" aria-label="Your search, sparks and recent activity">
        {/* Your search: what we look for, where, and when (name already lives in the top bar) */}
        <div className="card-hover rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[13px] text-[var(--muted)]">Searching for</p>
              <b className="mt-0.5 block truncate text-[17px] font-semibold capitalize">
                {config?.search.keywords?.[0] || "Set your role"}
              </b>
              {config?.profile.experience_years != null && (
                <span className="text-[13px] text-[var(--muted)]">{config.profile.experience_years} years experience</span>
              )}
            </div>
            <Link
              href="/settings"
              aria-label="Edit search preferences"
              className="focus-ring flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] text-[var(--foreground)] transition hover:bg-[var(--mint)]"
            >
              <Pencil className="h-[14px] w-[14px]" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-3 divide-y divide-[var(--line)] border-t border-[var(--line)] text-[14px]">
            <div className="flex items-center gap-2.5 py-2.5">
              <MapPin className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              <span className="truncate">
                {[
                  ...(config?.search.locations ?? []),
                  ...(config?.search.remote_ok ? ["Remote"] : []),
                ]
                  .slice(0, 3)
                  .join(", ") || "Set cities in Settings"}
              </span>
            </div>
            <div className="flex items-center gap-2.5 pt-2.5">
              <Clock className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              <span className="truncate">
                {stats?.daily_search
                  ? stats.daily_search.on
                    ? `Daily list by ${new Date(2000, 0, 1, stats.daily_search.hour_ist).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true })} (India time)`
                    : "Daily search off"
                  : config?.schedule?.daily_run
                    ? "Daily search on"
                    : "Daily search off"}
              </span>
            </div>
          </div>
        </div>

        {/* Mint Coins card */}
        {coinsBalance !== null && (
          <div className="card-hover rounded-[22px] border border-[var(--line)] bg-[var(--mint)] p-5">
            <div className="flex items-baseline justify-between gap-2.5">
              <span className="text-[13px] text-[var(--deep-hover)] dark:text-[var(--on-deep-muted)]">Sparks</span>
              <Link
                href="/account#buy"
                className="text-[13px] font-semibold text-[var(--foreground)] hover:underline"
              >
                Top up
              </Link>
            </div>
            <p className="mt-2 text-[36px] leading-none font-light tracking-[-0.04em] text-[var(--foreground)] tabular-nums">
              {coinsBalance.toLocaleString("en-IN")}
            </p>
            <p className="mt-1.5 text-[13px] text-[var(--deep-hover)] dark:text-[var(--on-deep-muted)]">
              About {appsLeft} full {appsLeft === 1 ? "application" : "applications"} left
            </p>
          </div>
        )}

        {/* Recent activity */}
        {activityFeed.length > 0 && (
          <div>
            <p className="my-1 text-[13px] text-[var(--muted)]">Recent activity</p>
            {activityFeed.map((a) => (
              <div
                key={a.text}
                className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-start gap-2.5 py-[7px] text-[13px]"
              >
                <i className="mt-1.5 h-2 w-2 rounded-full" style={{ background: a.dot }} aria-hidden="true" />
                <span className="min-w-0 truncate">{a.text}</span>
                <span className="text-[12px] text-[var(--muted)] tabular-nums">{a.ago}</span>
              </div>
            ))}
          </div>
        )}
      </aside>

      {addingJob && <AddJob onClose={() => setAddingJob(false)} />}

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
