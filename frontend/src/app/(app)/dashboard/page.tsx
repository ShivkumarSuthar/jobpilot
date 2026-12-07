"use client";

import { useUrlParam } from "@/lib/useUrlParam";
import { Clock, MapPin, Pencil, Plus, Search, Target } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { JobDrawer } from "@/components/JobDrawer";
import { DashboardBentoBody } from "@/components/PageSkeletons";
import { QuickSetup } from "@/components/QuickSetup";
import { RunPanel } from "@/components/RunPanel";
import { useToast } from "@/components/Toast";
import { ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import { isFresh, isNewToday, postedShort } from "@/lib/freshness";
import type { AppConfig, FollowUp, Funnel, Job, MarketScore, PortalFreshness, Stats } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

const DEFAULT_MIN_SCORE = 60;
const DEFAULT_WEEKLY_GOAL = 10;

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

export default function DashboardPage() {
  const toast = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [allJobs, setAllJobs] = useState<Job[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [funnel, setFunnel] = useState<Funnel | null>(null);
  const [market, setMarket] = useState<MarketScore | null>(null);
  const [portals, setPortals] = useState<PortalFreshness[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [addingJob, setAddingJob] = useState(false);
  const [showRunPanel, setShowRunPanel] = useState(false);
  const [startingRun, setStartingRun] = useState(false);
  const [matchTab, setMatchTab] = useUrlParam<"best" | "new" | "saved">("matches", "best", MATCH_TABS);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState(String(DEFAULT_WEEKLY_GOAL));
  const [savingGoal, setSavingGoal] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, cfg, all, fups, fnl, mkt, fresh] = await Promise.all([
        api.stats(),
        api.config(),
        api.jobs(),
        api.followups().catch(() => [] as FollowUp[]),
        api.funnel(30).catch(() => null),
        api.marketScore().catch(() => null),
        api.portalFreshness().then((r) => r.portals).catch(() => [] as PortalFreshness[]),
      ]);
      setStats(s);
      setConfig(cfg);
      setAllJobs(all);
      setFollowUps(fups);
      setFunnel(fnl);
      setMarket(mkt);
      setPortals(fresh);
      setGoalInput(String(cfg.profile.weekly_goal || DEFAULT_WEEKLY_GOAL));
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
        href: "/share",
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

  const appliedThisWeek = useMemo(() => {
    const monday = new Date();
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return allJobs.filter((j) => j.applied_at && Date.parse(j.applied_at) >= monday.getTime()).length;
  }, [allJobs]);

  const goal = config?.profile.weekly_goal || DEFAULT_WEEKLY_GOAL;
  const appliedSegs = Math.min(10, Math.round((appliedThisWeek / Math.max(1, goal)) * 10));

  const replyRate = funnel ? Math.round(funnel.rates.reply) : 0;
  const interviewCount = stats?.counts.interview ?? 0;
  const nextInterviewJob = useMemo(
    () => allJobs.find((j) => j.status === "interview") ?? null,
    [allJobs],
  );

  // Next 7 calendar days for the timeline / phone agenda
  const weekDays = useMemo(() => {
    const out: { label: string; iso: string }[] = [];
    const base = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const dayName = d.toLocaleDateString("en-IN", { weekday: "short" });
      out.push({ label: `${dayName} ${d.getDate()}`, iso: d.toISOString().slice(0, 10) });
    }
    return out;
  }, []);

  // Only things with a real day: today's best match to apply to, and follow-ups on the day they fall due
  // (7 days after applying or after the last follow-up, at most 2: the same rule as backend followup.py).
  // Interviews have no saved date, so they aren't placed on a day (the Interviews card shows them).
  const timelineEvents = useMemo(() => {
    const DAY = 86_400_000;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const evs: { label: string; idx: number; bg: string; color: string; href: string }[] = [];
    if (bestMatch) {
      evs.push({ label: `Apply · ${bestMatch.company}`, idx: 0, bg: "var(--mint)", color: "var(--foreground)", href: `/jobs/${bestMatch.id}` });
    }
    for (const j of allJobs) {
      if (j.status !== "applied" || !j.applied_at || j.replied_at || (j.followup_count ?? 0) >= 2) continue;
      const base = Date.parse(j.followup_at || j.applied_at);
      if (Number.isNaN(base)) continue;
      const idx = Math.max(0, Math.floor((base + 7 * DAY - start.getTime()) / DAY)); // overdue = today
      if (idx > 6) continue;
      evs.push({ label: `Follow up · ${j.company}`, idx, bg: "var(--warning-soft)", color: "var(--warning)", href: "/tracker#follow-ups" });
    }
    evs.sort((a, b) => a.idx - b.idx);
    const col = 100 / 7;
    return evs.slice(0, 4).map((e, i) => {
      const leftPct = e.idx * col + 0.5;
      return {
        ...e,
        dayLabel: e.idx === 0 ? "Today" : (weekDays[e.idx]?.label ?? ""),
        leftPct,
        widthPct: Math.min(col * 2 - 1, 99.5 - leftPct),
        topPx: 40 + i * 52,
      };
    });
  }, [bestMatch, allJobs, weekDays]);

  // Skills in demand (prefer live marketScore demand, fallback to top_missing_skills + user skills)
  const demandRows = useMemo(() => {
    if (market?.market?.demand?.length) {
      return market.market.demand.slice(0, 5).map((d) => ({
        skill: d.skill,
        pct: Math.round(d.pct),
        have: d.have,
      }));
    }
    return []; // no market data yet: say so (below) rather than show made-up percentages
  }, [market]);

  const missingSkillNames = useMemo(
    () => demandRows.filter((d) => !d.have).map((d) => d.skill),
    [demandRows],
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

  const healthScore = market?.total ?? null; // only a real market score, never a placeholder
  const healthLabel =
    healthScore === null
      ? stats?.resume_found
        ? "Not scored yet"
        : "Add resume"
      : healthScore >= 80
        ? "Strong"
        : healthScore >= 60
          ? "Good"
          : "Needs work";
  const healthTip = market?.actions?.[0]?.title || (stats?.resume_found ? "Tailor bullets with metrics to boost match scores." : "Upload your resume to unlock your market score.");

  async function saveGoal() {
    const n = Math.round(Number(goalInput));
    if (!(n >= 1 && n <= 100) || !config) return;
    setSavingGoal(true);
    try {
      const fresh = await api.config();
      setConfig(await api.saveConfig({ ...fresh, profile: { ...fresh.profile, weekly_goal: n } }));
      setEditingGoal(false);
    } finally {
      setSavingGoal(false);
    }
  }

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
                    onFinished={() => {
                      load();
                      setShowRunPanel(false);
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
              {/* 1. Best match today (s5 on desktop, full width on tablet/phone, hero mint gradient) */}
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

              {/* 2. Next 7 days (s7) */}
              <div className="col-span-2 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:col-span-6 sm:rounded-[22px] sm:p-5 lg:col-span-7">
                <div className="flex items-baseline justify-between gap-2.5">
                  <h2 className="text-[15px] font-semibold sm:text-[17px]">Next 7 days</h2>
                  <Link href="/tracker" className="text-[13px] font-semibold text-[var(--foreground)] hover:underline">
                    Open tracker
                  </Link>
                </div>

                {/* Desktop / Tablet 7-col timeline */}
                <div className="relative mt-3.5 hidden h-[210px] grid-cols-7 border-t border-[var(--line)] sm:grid lg:h-[250px]">
                  {weekDays.map((d) => (
                    <span
                      key={d.iso}
                      className="border-l border-[var(--line)] pt-1.5 pl-1.5 text-[13px] text-[var(--muted)] first:border-l-0"
                    >
                      {d.label}
                    </span>
                  ))}
                  <div className="absolute top-0 bottom-0 left-[0.6%] w-[2px] bg-[var(--foreground)]">
                    <b className="absolute -top-3 -left-0.5 rounded-[6px] bg-[var(--foreground)] px-1.5 py-[1px] text-[12px] text-[var(--surface)]">
                      Today
                    </b>
                  </div>
                  {timelineEvents.length > 0 ? (
                    timelineEvents.map((ev) => (
                      <Link
                        key={ev.label}
                        href={ev.href}
                        className="focus-ring absolute truncate rounded-[10px] px-2.5 py-1.5 text-[12.5px] font-semibold transition hover:opacity-90 lg:text-[13px]"
                        style={{
                          left: `${ev.leftPct}%`,
                          width: `${ev.widthPct}%`,
                          top: `${ev.topPx}px`,
                          background: ev.bg,
                          color: ev.color,
                        }}
                      >
                        {ev.label}
                      </Link>
                    ))
                  ) : (
                    <p className="col-span-7 self-center text-center text-[13px] text-[var(--muted)]">
                      Your upcoming follow-ups and interviews will appear here.
                    </p>
                  )}
                </div>

                {/* Phone agenda list */}
                <div className="mt-2.5 sm:hidden">
                  {timelineEvents.length > 0 ? (
                    timelineEvents.map((ev, idx) => (
                      <Link
                        key={ev.label}
                        href={ev.href}
                        className={`grid grid-cols-[64px_minmax(0,1fr)] items-center gap-2.5 py-2 ${
                          idx > 0 ? "border-t border-[var(--line)]" : ""
                        }`}
                      >
                        <span className="text-[12.5px] leading-tight text-[var(--muted)]">
                          <b className="block text-[13px] text-[var(--foreground)]">{ev.dayLabel}</b>
                        </span>
                        <span
                          className="truncate rounded-[10px] px-2.5 py-2 text-[14px] font-semibold"
                          style={{ background: ev.bg, color: ev.color }}
                        >
                          {ev.label}
                        </span>
                      </Link>
                    ))
                  ) : (
                    <p className="py-3 text-[13px] text-[var(--muted)]">
                      No deadlines in the next 7 days.
                    </p>
                  )}
                </div>
              </div>

              {/* 3. KPI: New jobs today (s3) */}
              <Link
                href="/jobs?today=1"
                className="focus-ring col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--border-strong)] sm:col-span-3 sm:rounded-[22px] sm:p-5"
              >
                <span className="text-[12.5px] text-[var(--muted)] sm:text-[13px]">New jobs today</span>
                <p className="mt-2.5 text-[38px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[48px] xl:text-[54px]">
                  {todayJobs.length}
                </p>
                <p className="mt-2.5 text-[12px] text-[var(--muted)] sm:text-[13px]">
                  {scamJobs.length} scams flagged · {reviewable.length} to review
                </p>
              </Link>

              {/* 4. KPI: Applied this week with 10-segment bar (s3) */}
              <div className="col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:col-span-3 sm:rounded-[22px] sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] text-[var(--muted)] sm:text-[13px]">Applied this week</span>
                  <button
                    type="button"
                    onClick={() => setEditingGoal((v) => !v)}
                    aria-label="Edit weekly goal"
                    title="Change weekly goal"
                    className="focus-ring rounded p-1 text-[var(--muted)] hover:text-[var(--foreground)]"
                  >
                    <Target className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {editingGoal ? (
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={goalInput}
                        onChange={(e) => setGoalInput(e.target.value)}
                        onKeyDown={(e) => (e.key === "Enter" ? saveGoal() : e.key === "Escape" && setEditingGoal(false))}
                        className="focus-ring h-9 w-16 rounded-lg border border-[var(--line)] bg-[var(--off)] px-2.5 text-sm tabular-nums"
                        aria-label="Weekly application goal"
                        autoFocus
                      />
                      <span className="text-xs text-[var(--muted)]">/ wk</span>
                    </div>
                    <div className="flex gap-2.5 text-xs font-semibold">
                      <button type="button" onClick={saveGoal} disabled={savingGoal} className="underline">
                        {savingGoal ? "Saving…" : "Save"}
                      </button>
                      <button type="button" onClick={() => setEditingGoal(false)} className="text-[var(--muted)]">
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="mt-2.5 text-[38px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[48px] xl:text-[54px]">
                      {appliedThisWeek}
                      <span className="text-[18px] text-[var(--muted)] sm:text-[22px]"> / {goal}</span>
                    </p>
                    <div className="mt-3 flex gap-1" aria-hidden="true">
                      {Array.from({ length: 10 }, (_, i) => (
                        <span
                          key={i}
                          className={`h-2 flex-1 rounded-[4px] ${
                            i < appliedSegs ? "bg-[var(--green)]" : "bg-[var(--border)] dark:bg-[var(--surface-2)]"
                          }`}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* 5. KPI: Reply rate (s3) */}
              <Link
                href="/tracker"
                className="focus-ring col-span-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--border-strong)] sm:col-span-3 sm:rounded-[22px] sm:p-5"
              >
                <span className="text-[12.5px] text-[var(--muted)] sm:text-[13px]">Reply rate</span>
                <p className="mt-2.5 text-[38px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[48px] xl:text-[54px]">
                  {replyRate}
                  <span className="text-[18px] text-[var(--muted)] sm:text-[22px]">%</span>
                </p>
                <p className="mt-2.5 text-[12px] text-[var(--muted)] sm:text-[13px]">
                  {funnel && funnel.totals.applied > 0
                    ? `${funnel.totals.replied} of ${funnel.totals.applied} replied · last 30 days`
                    : "No applications in the last 30 days"}
                </p>
              </Link>

              {/* 6. KPI Dark Card: Next interview / Follow-ups (s3 dark) */}
              <Link
                href={nextInterviewJob ? `/jobs/${nextInterviewJob.id}` : followUps.length > 0 ? "/tracker#follow-ups" : "/tracker"}
                className="focus-ring col-span-1 rounded-[20px] bg-[var(--deep)] p-4 text-white transition hover:bg-[var(--deep-hover)] dark:bg-[var(--deep-hover)] dark:hover:bg-[var(--deep-hover)] sm:col-span-3 sm:rounded-[22px] sm:p-5"
              >
                <span className="text-[12.5px] text-[var(--on-deep-muted)] sm:text-[13px]">
                  {nextInterviewJob ? "Interviews" : "Follow-ups due"}
                </span>
                <p className="mt-2.5 text-[32px] leading-none font-light tracking-[0.01em] tabular-nums sm:text-[38px] xl:text-[42px]">
                  {nextInterviewJob ? `${interviewCount} active` : followUps.length}
                </p>
                <p className="mt-2.5 text-[13px] leading-snug text-[var(--border-strong)] sm:text-[14px]">
                  {nextInterviewJob ? (
                    <>
                      {nextInterviewJob.company}
                      <br />
                      {nextInterviewJob.has_interview_prep ? "Prep pack ready" : "Open interview prep"}
                    </>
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

              {/* 7. Tabbed Matches List (s8) */}
              <div className="col-span-2 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:col-span-6 sm:rounded-[22px] sm:p-5 lg:col-span-8">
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

              {/* 8. Skills in demand (s4) */}
              <div className="col-span-2 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:col-span-6 sm:rounded-[22px] sm:p-5 lg:col-span-4">
                <div className="flex items-baseline justify-between gap-2.5">
                  <h2 className="text-[15px] font-semibold sm:text-[17px]">Skills in demand</h2>
                  <span className="text-[13px] text-[var(--muted)]">{stats?.total_jobs ?? 0} jobs</span>
                </div>

                {demandRows.length > 0 ? (
                  <div className="mt-2">
                    {demandRows.map((row) => (
                      <div
                        key={row.skill}
                        className="mt-[11px] grid grid-cols-[86px_minmax(0,1fr)_40px] items-center gap-2.5 text-[14px]"
                      >
                        <b className={`truncate font-semibold ${row.have ? "" : "text-warning dark:text-warning"}`}>
                          {row.skill}
                        </b>
                        <div className="h-2 overflow-hidden rounded-[6px] bg-[var(--surface-2)] dark:bg-[var(--surface-2)]">
                          <i
                            className="block h-2 rounded-[6px]"
                            style={{
                              width: `${Math.min(100, Math.max(8, row.pct))}%`,
                              background: row.have ? "var(--success)" : "var(--warning)",
                            }}
                          />
                        </div>
                        <span className="text-right text-[13px] text-[var(--muted)] tabular-nums">{row.pct}%</span>
                      </div>
                    ))}
                    {missingSkillNames.length > 0 && (
                      <p className="mt-3.5 rounded-[10px] bg-warning-soft px-3 py-2.5 text-[13px] text-warning">
                        {missingSkillNames.join(" and ")} {missingSkillNames.length === 1 ? "is" : "are"} missing from
                        your resume.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-[13px] text-[var(--muted)]">
                    Run a job search to see which skills appear most across matches.
                  </p>
                )}
              </div>
            </div>

          </>
        )}
      </div>

      {/* Right Panel (.aa-side: 300px on desktop, 272px on laptop, grid below on tablet/phone) */}
      <aside className="aa-side" aria-label="Account summary and pipeline">
        {/* Your search: what we look for, where, and when (name already lives in the top bar) */}
        <div className="card-hover rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[13px] text-[var(--muted)]">Searching for</p>
              <b className="mt-0.5 block truncate text-[17px] font-semibold capitalize">
                {market?.role || config?.search.keywords?.[0] || "Set your role"}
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
                    ? `Daily search at ${new Date(2000, 0, 1, stats.daily_search.hour_ist).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true })} (India time)`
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

        {/* Pipeline: one gradient row per stage, as in the design */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-2.5">
            <h2 className="text-[13px] font-normal text-[var(--muted)]">Pipeline</h2>
            <Link href="/tracker" className="text-[13px] font-semibold text-[var(--foreground)] hover:underline">
              Open tracker
            </Link>
          </div>
          {[
            { label: "Saved", count: stats?.counts.shortlisted ?? 0, bg: "var(--panel)" },
            { label: "Applied", count: stats?.counts.applied ?? 0, bg: "var(--mint)" },
            { label: "Replied", count: funnel?.totals.replied ?? 0, bg: "var(--mint-mid)" },
            { label: "Interview", count: stats?.counts.interview ?? 0, bg: "var(--warning-soft)" },
          ].map((p) => (
            <Link
              key={p.label}
              href="/tracker"
              className="focus-ring card-hover flex items-center justify-between rounded-[16px] border border-[var(--line)] px-4 py-2 text-[15px] text-[var(--foreground)] transition hover:opacity-90"
              style={{ background: `linear-gradient(110deg, var(--surface), ${p.bg})` }}
            >
              <span>{p.label}</span>
              <b className="text-[26px] font-light tracking-[-0.03em] tabular-nums">{p.count}</b>
            </Link>
          ))}
        </div>

        {/* Resume health */}
        <div className="card-hover rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-baseline justify-between gap-2.5">
            <h2 className="text-[15px] font-semibold">Resume health</h2>
            <Link href="/score" className="text-[13px] font-semibold text-[var(--foreground)] hover:underline">
              Improve
            </Link>
          </div>
          <p className="mt-2">
            <span className="text-[34px] font-light tracking-[-0.03em] tabular-nums">{healthScore ?? "—"}</span>
            <span className="text-[13px] text-[var(--muted)]">
              {healthScore !== null ? " / 100 · " : " "}
              {healthLabel}
            </span>
          </p>
          <p className="mt-1.5 text-[13px] text-[var(--muted)]">{healthTip}</p>
        </div>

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
