"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { useUrlParam } from "@/lib/useUrlParam";
import {
  ArrowRight,
  Check,
  Clock,
  Gift,
  Plus,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddJob } from "@/components/AddJob";
import { DailyPrompt } from "@/components/DailyPrompt";
import { JobDrawer } from "@/components/JobDrawer";
import { useUser } from "@/components/Nav";
import { DashboardBentoBody } from "@/components/PageSkeletons";
import { FIRST_SEARCH_KEY, ONBOARDING_WELCOME_KEY } from "@/components/onboarding/OnboardingFlow";
import { QuickSetup } from "@/components/QuickSetup";
import { RunPanel, SearchReady } from "@/components/RunPanel";
import { SafeSection } from "@/components/SafeSection";
import { useToast } from "@/components/Toast";
import { Button, EmptyState, ErrorBox } from "@/components/ui";
import { api, COINS_EVENT, MSG, openVerifyModal } from "@/lib/api";
import { getSeedingPromise } from "@/lib/signupPreview";
import { isFresh, postedShort } from "@/lib/freshness";
import type {
  AppConfig,
  DashboardCards,
  FollowUp,
  Funnel,
  Job,
  JobStatus,
  PortalFreshness,
  RunState,
  Stats,
} from "@/lib/types";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function relativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms) || ms < 0) return "now";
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

function timeOfHour(h: number): string {
  return new Date(2000, 0, 1, h).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true });
}

function dayWord(iso: string): string {
  const day = iso.slice(0, 10);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  if (day === today) return "today";
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 86_400_000));
  if (day === tomorrow) return "tomorrow";
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

const MATCH_TABS = ["daily", "best", "saved"] as const;
const NO_FOLLOWUPS: FollowUp[] = [];
const FOLLOWUP_STATUSES = new Set<JobStatus>(["applied", "interview", "offer", "rejected"]);

export default function DashboardPage() {
  const toast = useToast();
  const router = useRouter();
  const me = useUser();
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [dash, setDash] = useState<DashboardCards | null>(null);
  const [followUpsData, setFollowUps] = useState<FollowUp[] | null>(null);
  const followUps = followUpsData ?? NO_FOLLOWUPS;
  const [funnel, setFunnel] = useState<Funnel | null | undefined>(undefined);
  const [portals, setPortals] = useState<PortalFreshness[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statsFailed, setStatsFailed] = useState(false);
  const [dashFailed, setDashFailed] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [queueMode, setQueueMode] = useState(false);
  const [frozenQueueIds, setFrozenQueueIds] = useState<number[] | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [addingJob, setAddingJob] = useState(false);
  const [showRunPanel, setShowRunPanel] = useState(false);
  // When "Find jobs now" started a run: RunPanel follows that run from then on (see its runStartedAt).
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  // The first search after setup has the page to itself while it runs, and ends on its list, best first.
  const [firstRun, setFirstRun] = useState(false);
  const [firstReady, setFirstReady] = useState<RunState | null>(null);
  // Until we know whether a search is going, an account with no jobs isn't told "No jobs waiting yet".
  const [runChecked, setRunChecked] = useState(false);
  const [justFound, setJustFound] = useState<number | null>(null);
  const [startingRun, setStartingRun] = useState(false);
  const [scoringTop, setScoringTop] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [savingTips, setSavingTips] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [matchTab, setMatchTab] = useUrlParam<"daily" | "best" | "saved">("matches", "best", MATCH_TABS);

  // Each of the three answers fills its own part of the page as it comes (a slow /dashboard no longer hides
  // the sparks card, and a slow /stats no longer hides the jobs). A failed reload keeps what is on screen.
  const loadStats = useCallback(
    () =>
      api.stats().then(
        (s) => {
          setStats(s);
          setStatsFailed(false);
        },
        (e) => {
          setStatsFailed(true);
          setError(e instanceof Error ? e.message : "Failed to load");
        },
      ),
    [],
  );
  const loadDash = useCallback(
    () =>
      api.dashboard().then(
        (d) => {
          setDash(d);
          setDashFailed(false);
        },
        (e) => {
          setDashFailed(true);
          setError(e instanceof Error ? e.message : "Failed to load");
        },
      ),
    [],
  );

  const load = useCallback(async () => {
    setError(null);
    // None of these depend on the starter jobs, so they start before the seeding wait.
    api.config().then(setConfig, () => {});
    api.followups().then(setFollowUps, () => setFollowUps([]));
    api.funnel(30).then(setFunnel, () => setFunnel(null));
    api.portalFreshness().then((r) => setPortals(r.portals), () => setPortals([]));
    // Job counts and lists wait for starter jobs being added from /signup (or QuickSetup would flash).
    const pendingSeed = getSeedingPromise();
    if (pendingSeed) {
      setSeeding(true);
      await pendingSeed.catch(() => {});
      setSeeding(false);
    }
    await Promise.all([loadStats(), loadDash()]);
  }, [loadStats, loadDash]);

  // Save/Skip in the drawer (often several in a row) and sparks moves: one /dashboard refresh after the last.
  const dashTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (dashTimer.current !== null) window.clearTimeout(dashTimer.current);
  }, []);
  const scheduleDash = useCallback(() => {
    if (dashTimer.current !== null) window.clearTimeout(dashTimer.current);
    dashTimer.current = window.setTimeout(() => {
      dashTimer.current = null;
      void loadDash();
    }, 500);
  }, [loadDash]);

  useEffect(() => {
    void load();
    // Starter jobs finished seeding from /signup: everything may have changed.
    const onSeeded = () => void load();
    // A spend or purchase moves the sparks figures (/stats) and the "expiring soon" line (/dashboard, debounced).
    const onCoins = () => {
      void loadStats();
      scheduleDash();
    };
    window.addEventListener("applyalter:jobs-seeded", onSeeded);
    window.addEventListener(COINS_EVENT, onCoins);
    return () => {
      window.removeEventListener("applyalter:jobs-seeded", onSeeded);
      window.removeEventListener(COINS_EVENT, onCoins);
    };
  }, [load, loadStats, scheduleDash]);

  function onJobChange(updated: Job) {
    scheduleDash();
    // Follow-ups are about applied jobs, so only a move into the tracker can change them.
    if (FOLLOWUP_STATUSES.has(updated.status)) api.followups().then(setFollowUps, () => {});
  }

  async function handleFindJobsNow() {
    if (me?.next_step) {
      openVerifyModal({
        step: me.next_step,
        actionLabel: "live job search",
        autoRuns: true,
        // Straight to the search: `me` in this closure is from before the code, so it still says "verify first".
        onVerified: () => startSearch(),
      });
      return;
    }
    await startSearch();
  }

  async function startSearch(first = false) {
    setStartingRun(true);
    setFirstReady(null);
    setFirstRun(first);
    setShowRunPanel(true);
    try {
      // The server decides whether it really is this account's first search.
      const run = await api.startRun(false, first);
      setFirstRun(run.trigger === "first");
      setRunStartedAt(Date.now());
    } catch (e) {
      // Nothing is running, so no progress card either; the popup says why.
      setShowRunPanel(false);
      toast(e instanceof Error ? e.message : "Could not start search", "error");
    } finally {
      setStartingRun(false);
    }
  }

  // A search that is already going (started when setup ended, or in another tab) is shown, never left silent.
  useEffect(() => {
    api.runStatus().then(
      (s) => {
        if (s.running) {
          setFirstRun(s.trigger === "first");
          setShowRunPanel(true);
          setRunStartedAt(Date.now());
        }
        setRunChecked(true);
      },
      () => setRunChecked(true),
    );
  }, []);

  // Setup was finished before the email/mobile check: the first search starts as soon as that's done.
  const waitsForCheck = !me || !!me.next_step;
  useEffect(() => {
    if (waitsForCheck) return;
    try {
      if (!sessionStorage.getItem(FIRST_SEARCH_KEY)) return;
      sessionStorage.removeItem(FIRST_SEARCH_KEY);
    } catch {
      return;
    }
    void startSearch(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the check is done
  }, [waitsForCheck]);

  async function handleScoreTop10() {
    if (!me || scoringTop) return;
    if (me.next_step) {
      openVerifyModal({
        actionLabel: "AI match scores",
        autoRuns: true,
        onVerified: () => handleScoreTop10(),
      });
      return;
    }
    setScoringTop(true);
    try {
      const res = await api.scoreTopJobs(10);
      window.dispatchEvent(new Event(COINS_EVENT));
      await Promise.all([loadStats(), loadDash()]);
      if (res.scored > 0) {
        toast(`Scored your top ${res.scored} skill-matched ${res.scored === 1 ? "job" : "jobs"}!`);
      } else if (res.no_sparks) {
        toast(res.error || "Not enough Sparks to score right now.", "error");
      } else if (res.error) {
        toast(res.error, "error");
      } else {
        toast("Top jobs are already scored!");
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not score jobs", "error");
    } finally {
      setScoringTop(false);
    }
  }

  async function handleTipsAnswer(yes: boolean) {
    if (!me) return;
    setSavingTips(true);
    try {
      await api.emailConsent(yes, "prompt");
      setNudgeDismissed(true);
      toast(yes ? "Saved. You can stop these emails anytime." : "Saved. We won't send these emails.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "error");
    } finally {
      setSavingTips(false);
    }
  }

  async function handleResendEmail() {
    setSendingVerify(true);
    try {
      toast((await api.resendVerification()).message);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not send email", "error");
    } finally {
      setSendingVerify(false);
    }
  }

  // One function for RunPanel (an inline one changed every render).
  const onRunFinished = useCallback(
    async (run: RunState | null) => {
      // The first search's own list comes with /dashboard: its last step stays on screen until that is here.
      if (run?.trigger === "first" && run.result?.new_jobs) {
        await loadDash();
        setFirstReady(run);
      }
      void load();
      setShowRunPanel(false);
      setRunStartedAt(null);
      setFirstRun(false);
      if (run?.result) setJustFound(run.result.new_jobs);
    },
    [load, loadDash],
  );

  // Never greet with an email address. The account name (already on screen from useUser) greets at once;
  // the profile's name takes over when /config comes.
  const rawName = (config?.profile.name || me?.name || "").trim();
  const firstName = rawName && !rawName.includes("@") ? rawName.split(" ")[0] : "";

  const isUnverified = !!me && !!me.next_step && me.role !== "admin";
  const dailyList = useMemo(() => dash?.daily_jobs?.jobs ?? [], [dash]);
  const dailyStatus = dash?.daily_status;
  const dailyIsToday = !!dash?.daily_jobs?.today;
  // From the best AI score down, then jobs not scored yet, then weak ones (backend dashboard.summary "ranked").
  const bestList = useMemo(
    () => dash?.ranked ?? (dash?.best.length ? dash.best : (dash?.keyword ?? [])),
    [dash],
  );
  const savedList = useMemo(() => dash?.saved ?? [], [dash]);
  const hasRealScores = (dash?.best?.length ?? 0) > 0;
  const bestMatch = bestList[0] ?? null;

  // Prefer "daily" tab automatically when today's daily run returned jobs.
  const activeTab =
    matchTab === "daily" && dailyList.length === 0 ? "best" : matchTab;

  const queueJobs = useMemo(() => {
    if (activeTab === "daily") {
      return dailyList.map((dj) => ({
        id: dj.id,
        title: dj.title,
        company: dj.company,
        location: dj.location,
        score: dj.score,
        skills: dj.skills.slice(0, 3),
        hasTailored: false,
        freshLabel: dailyIsToday ? "Today" : "",
      }));
    }
    const src = activeTab === "saved" ? savedList : bestList.filter((j) => activeTab !== "best" || !bestMatch || j.id !== bestMatch.id);
    return src.slice(0, 4).map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      location: j.location,
      score: j.score,
      skills: (j.matching?.length ? j.matching : j.skill_matches ?? []).slice(0, 3),
      hasTailored: !!j.has_tailored_resume,
      freshLabel: isFresh(j) ? postedShort(j, "New") : "",
    }));
  }, [activeTab, dailyList, dailyIsToday, savedList, bestList, bestMatch]);

  // The review queue walks the whole list behind the active tab (the card shows only its first 4), so the
  // number on the button is the number of jobs the queue really has.
  const triageListIds = useMemo(() => {
    const ids: number[] = [];
    if (bestMatch) ids.push(bestMatch.id);
    const src = activeTab === "daily" ? dailyList : activeTab === "saved" ? savedList : bestList;
    for (const j of src) {
      if (!ids.includes(j.id)) ids.push(j.id);
    }
    return ids;
  }, [activeTab, bestMatch, dailyList, savedList, bestList]);

  const activeDrawerIds = frozenQueueIds ?? triageListIds;
  const previewIdx = previewId === null ? -1 : activeDrawerIds.indexOf(previewId);

  function startQueueReview() {
    if (triageListIds.length === 0) {
      toast("No jobs to review yet — try Find jobs now.");
      return;
    }
    setFrozenQueueIds([...triageListIds]);
    setQueueMode(true);
    setPreviewId(triageListIds[0]);
  }

  function openSinglePreview(id: number) {
    setFrozenQueueIds(null);
    setQueueMode(false);
    setPreviewId(id);
  }

  function handleTailorClick(e: React.MouseEvent, job: { id: number; title: string; company: string }) {
    if (isUnverified) {
      e.preventDefault();
      openVerifyModal({
        step: me?.next_step ?? "verify_phone",
        title: job.title,
        company: job.company,
        actionLabel: "tailored resume",
        autoRuns: false,
        onVerified: () => {
          router.push(`/jobs/${job.id}`);
        },
      });
    }
  }

  // Only show QuickSetup when user has ZERO jobs AND hasn't completed setup (never flash while seeding!).
  const totalJobs = dash?.counts.total ?? stats?.total_jobs ?? 0;
  // Both answers are needed: with only one of them a user with jobs could see QuickSetup for a moment.
  const dashSettled = !!dash || dashFailed;
  const needsFullSetup =
    !seeding && !!stats && dashSettled && totalJobs === 0 && (!stats.resume_found || !stats.search_reviewed);

  useEffect(() => {
    try {
      const msg = sessionStorage.getItem(ONBOARDING_WELCOME_KEY);
      if (msg) {
        sessionStorage.removeItem(ONBOARDING_WELCOME_KEY);
        toast(msg);
      }
    } catch {
      /* ignore */
    }
  }, [toast]);

  // Single-Slot Priority Nudge Strip: at most ONE compact line above the fold.
  const nudge = useMemo(() => {
    if (nudgeDismissed || !stats || !me) return null;
    if (me.role !== "admin" && !stats.email_verified && stats.daily_search?.needs_email && !isUnverified) {
      return {
        tag: "DAILY EMAIL",
        text: "Confirm your email to receive your morning job list.",
        action: (
          <button
            type="button"
            disabled={sendingVerify}
            onClick={() => void handleResendEmail()}
            className="text-[12.5px] font-bold text-[var(--green)] hover:underline disabled:opacity-50"
          >
            {sendingVerify ? "Sending…" : "Resend link →"}
          </button>
        ),
        dismissable: true,
      };
    }
    if (!stats.resume_found && totalJobs > 0) {
      return {
        tag: "OPTIONAL",
        text: `Upload your resume once to check how well you match any of these ${totalJobs} jobs — or keep browsing.`,
        action: (
          <Link href="/score" className="inline-flex items-center gap-1 rounded-[9px] bg-[var(--green)] px-3 py-1.5 text-[12px] font-bold text-white hover:opacity-95">
            <Upload className="h-3 w-3" aria-hidden="true" /> Upload resume
          </Link>
        ),
        dismissable: true,
      };
    }
    if (me.profile && me.profile.percent < 100 && !isUnverified) {
      const firstLeft = me.profile.items.find((i) => !i.done);
      return {
        tag: `${me.profile.percent}%`,
        text: `Profile ${me.profile.percent}% complete${firstLeft ? ` — ${firstLeft.label} to sharpen daily matches.` : "."}`,
        action: (
          <Link href="/settings" className="text-[12.5px] font-bold text-[var(--green)] hover:underline">
            Complete →
          </Link>
        ),
        dismissable: true,
        progress: me.profile.percent,
      };
    }
    if (me.role !== "admin" && me.tips_emails === null && !isUnverified) {
      return {
        tag: "EMAILS",
        text: me.tips_text || "May we email occasional job-search tips and reminders?",
        action: (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingTips}
              onClick={() => void handleTipsAnswer(false)}
              className="text-[12px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              No
            </button>
            <button
              type="button"
              disabled={savingTips}
              onClick={() => void handleTipsAnswer(true)}
              className="rounded-[8px] bg-[var(--green)] px-2.5 py-1 text-[12px] font-bold text-white"
            >
              Yes
            </button>
          </div>
        ),
        dismissable: false,
      };
    }
    return null;
  }, [nudgeDismissed, stats, me, isUnverified, totalJobs, sendingVerify, savingTips]);

  // Interactive "Do these today" checklist with progress count.
  const interviewPrepEnabled = Boolean(me?.interview_prep_enabled ?? stats?.interview_prep_enabled);
  const nextInterview = dash?.interview ?? null;
  const todayTasks = useMemo(() => {
    const out: { key: string; title: string; detail: string; href?: string; done: boolean; onClick?: () => void }[] = [];
    const dailyCoins = stats?.coins?.daily;
    if (dailyCoins?.enabled && !isUnverified) {
      out.push({
        key: "sparks",
        title: dailyCoins.available ? "Claim today's free sparks" : "Daily sparks collected",
        detail: dailyCoins.available ? `+${dailyCoins.coins} waiting in top bar` : "Streak active",
        done: !dailyCoins.available,
        href: "/account#coins",
      });
    }
    if (followUps.length > 0) {
      out.push({
        key: "followup",
        title: `Send follow-up to ${followUps[0].job.company}`,
        detail: followUps.length > 1 ? `Draft ready · ${followUps.length - 1} more due` : "Draft ready to send",
        href: "/tracker#follow-ups",
        done: false,
      });
    }
    if (nextInterview && interviewPrepEnabled) {
      out.push({
        key: "interview",
        title: `Prepare for ${nextInterview.company} interview`,
        detail: nextInterview.has_interview_prep ? "Prep pack ready" : "Open interview prep",
        href: `/jobs/${nextInterview.id}`,
        done: false,
      });
    }
    const newCount = dash?.today.new ?? 0;
    if (newCount > 0) {
      out.push({
        key: "review",
        title: `Review ${newCount} new ${newCount === 1 ? "job" : "jobs"}`,
        detail: "Save the best, skip the rest",
        href: "/jobs",
        done: false,
      });
    }
    const stale = portals.filter((p) => p.stale).sort((a, b) => (b.days ?? 0) - (a.days ?? 0))[0];
    if (stale && out.length < 3) {
      out.push({
        key: "portal",
        title: `Update your ${stale.name} profile`,
        detail: `Last updated ${stale.days} days ago`,
        href: "/score?tab=found",
        done: false,
      });
    }
    return out.slice(0, 3);
  }, [stats, isUnverified, followUps, nextInterview, interviewPrepEnabled, dash, portals]);

  const tasksDone = todayTasks.filter((t) => t.done).length;
  const replyRate = funnel ? Math.round(funnel.rates.reply) : 0;
  const interviewCount = dash?.counts.interviews ?? stats?.counts.interview ?? 0;
  const continueItems = dash?.continue_items ?? [];
  const activityFeed = dash?.recent_activity ?? [];
  const expiring = dash?.expiring_sparks ?? [];
  const coinsBalance = stats?.coins && !stats.coins.admin ? stats.coins.balance : null;
  const dailyStreak = stats?.coins?.daily;
  const perAppCost = stats?.coins?.rates
    ? Math.max(
        1,
        (stats.coins.rates.score ?? 1) +
          (stats.coins.rates.resume ?? 3) +
          (stats.coins.rates.cover_letter ?? 2) +
          (stats.coins.rates.email ?? 1),
      )
    : 7;
  const appsLeft = coinsBalance !== null ? Math.floor(coinsBalance / perAppCost) : 0;

  const drawer = (
    <SafeSection name="Job details">
      <JobDrawer
        jobId={previewId}
        position={previewIdx >= 0 ? previewIdx + 1 : undefined}
        total={activeDrawerIds.length}
        hasPrev={previewIdx > 0}
        hasNext={previewIdx >= 0 && previewIdx < activeDrawerIds.length - 1}
        queueMode={queueMode}
        onPrev={() => previewIdx > 0 && setPreviewId(activeDrawerIds[previewIdx - 1])}
        onNext={() => previewIdx >= 0 && previewIdx < activeDrawerIds.length - 1 && setPreviewId(activeDrawerIds[previewIdx + 1])}
        onClose={() => {
          setPreviewId(null);
          setQueueMode(false);
          setFrozenQueueIds(null);
        }}
        onChange={onJobChange}
      />
    </SafeSection>
  );

  if (firstRun && showRunPanel)
    return (
      <div className="mx-auto w-full max-w-[980px]">
        <SafeSection name="Job search">
          <RunPanel onFinished={onRunFinished} runStartedAt={runStartedAt} config={config} />
        </SafeSection>
      </div>
    );
  if (firstReady && bestList.length > 0)
    return (
      <div className="mx-auto w-full max-w-[980px]">
        <SearchReady
          run={firstReady}
          jobs={bestList}
          total={Math.max(dash?.counts.reviewable ?? 0, bestList.length)}
          config={config}
          onReview={startQueueReview}
          onOpen={openSinglePreview}
          onTailor={handleTailorClick}
          onClose={() => {
            setFirstReady(null);
            window.scrollTo({ top: 0 });
          }}
        />
        {drawer}
      </div>
    );

  return (
    <div className="aa-dash-grid">
      {/* Main Column */}
      <div className="aa-dash-main">
        {/* Compact Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-[var(--muted)] sm:text-[15px]">
              {greeting()}
              {firstName ? `, ${firstName}` : ""}
              {isUnverified && config?.search.locations?.[0] && (
                <>
                  {" · "}
                  <Link href="/settings" className="font-semibold text-[var(--green)] hover:underline">
                    Near {config.search.locations[0]} · Change
                  </Link>
                </>
              )}
            </p>
            <h1 className="mt-0.5 text-[24px] leading-[1.08] font-bold tracking-[-0.03em] sm:text-[29px] xl:text-[32px]">
              {isUnverified && totalJobs > 0
                ? `We found ${totalJobs} jobs for you right now`
                : "Your job search today"}
            </h1>
          </div>

          <div className="hidden flex-wrap items-center gap-2 sm:flex">
            {triageListIds.length > 0 && (
              <button
                type="button"
                onClick={startQueueReview}
                className="focus-ring inline-flex h-[40px] items-center gap-1.5 rounded-[12px] bg-[var(--green)] px-4 text-[13.5px] font-bold whitespace-nowrap text-white shadow-[0_4px_12px_rgba(79,70,229,0.22)] transition hover:opacity-95"
              >
                Start reviewing {triageListIds.length}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("applyalter:command"))}
              aria-label="Quick search"
              className="focus-ring flex h-[40px] w-[40px] items-center justify-center rounded-[12px] border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] transition hover:text-[var(--foreground)]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>
            {/* During setup QuickSetup has its own search step; a second button here opened a second role form. */}
            {!needsFullSetup && (
              <AsyncButton
                type="button"
                onClick={() => handleFindJobsNow()}
                disabled={startingRun}
                className="btn-press focus-ring h-[40px] rounded-[12px] px-3.5 text-[13.5px] font-bold whitespace-nowrap"
              >
                {startingRun ? "Starting…" : "Find jobs now"}
              </AsyncButton>
            )}
            <button
              type="button"
              onClick={() => setAddingJob(true)}
              className="btn-press btn-press-fill focus-ring h-[40px] rounded-[12px] px-3.5 text-[13.5px] font-bold whitespace-nowrap"
            >
              + Add a job
            </button>
          </div>
        </div>

        {/* Mobile Quick Actions */}
        <div className="mt-3 flex gap-2 sm:hidden">
          {triageListIds.length > 0 ? (
            <button
              type="button"
              onClick={startQueueReview}
              className="focus-ring flex-1 rounded-[12px] bg-[var(--green)] px-3.5 py-2.5 text-[13.5px] font-bold text-white"
            >
              Review {triageListIds.length} {triageListIds.length === 1 ? "job" : "jobs"} →
            </button>
          ) : !needsFullSetup ? (
            <AsyncButton
              type="button"
              onClick={() => handleFindJobsNow()}
              disabled={startingRun}
              className="btn-press focus-ring flex-1 rounded-[12px] px-3.5 py-2.5 text-[13.5px] font-bold"
            >
              {startingRun ? "Searching…" : "Find jobs now"}
            </AsyncButton>
          ) : (
            <span className="flex-1" />
          )}
          <button
            type="button"
            onClick={() => setAddingJob(true)}
            className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-2.5 text-[13.5px] font-bold"
          >
            <Plus className="mr-1 inline h-4 w-4" aria-hidden="true" /> Add
          </button>
        </div>

        {error && (
          <div className="mt-4">
            <ErrorBox message={error} />
          </div>
        )}

        {seeding || (!stats && !dash && !(statsFailed && dashFailed)) ? (
          <DashboardBentoBody />
        ) : !stats && !dash ? (
          /* The first load failed: we don't know yet whether setup is done, so show neither layout, just a retry. */
          <div className="mt-4">
            <EmptyState
              title="Your dashboard didn't load"
              action={
                <Button variant="primary" onClick={() => load()}>
                  Try again
                </Button>
              }
            >
              {MSG.busy}
            </EmptyState>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Single-Slot Priority Nudge Strip */}
            {nudge && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] border-l-[3.5px] border-l-[var(--green)] bg-[var(--surface)] px-4 py-2.5 text-[13px]">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft,var(--mint))] px-2 py-0.5 text-[10.5px] font-bold tracking-wide text-[var(--green)]">
                    {nudge.tag}
                  </span>
                  {typeof nudge.progress === "number" && (
                    <span className="hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--surface-2)] sm:block">
                      <span className="block h-full rounded-full bg-[var(--green)]" style={{ width: `${nudge.progress}%` }} />
                    </span>
                  )}
                  <span className="truncate font-medium text-[var(--ink)]">{nudge.text}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  {nudge.action}
                  {nudge.dismissable && (
                    <button
                      type="button"
                      onClick={() => setNudgeDismissed(true)}
                      aria-label="Dismiss"
                      className="px-1 text-[16px] leading-none text-[var(--muted)] hover:text-[var(--foreground)]"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            )}

            {justFound != null && (
              <SafeSection name="Daily search question">
                <DailyPrompt found={justFound} onClose={() => setJustFound(null)} />
              </SafeSection>
            )}

            {needsFullSetup && config && (
              <SafeSection name="Quick setup">
                <QuickSetup
                  stats={stats!}
                  config={config}
                  onDone={load}
                  onSearchReady={() => void handleFindJobsNow()}
                />
              </SafeSection>
            )}

            {showRunPanel && (
              <SafeSection name="Job search">
                <RunPanel
                  onFinished={onRunFinished}
                  runStartedAt={runStartedAt}
                  config={config}
                />
              </SafeSection>
            )}

            {/* The job cards need /dashboard: until it comes they keep their skeleton (an empty "No jobs
                waiting yet" would be wrong), and only they show a retry if it failed. */}
            {!dash || (!runChecked && totalJobs === 0) ? (
              dashFailed ? (
                <EmptyState
                  title="Your jobs didn't load"
                  action={
                    <Button variant="primary" onClick={() => void loadDash()}>
                      Try again
                    </Button>
                  }
                >
                  {MSG.busy}
                </EmptyState>
              ) : (
                <DashboardBentoBody />
              )
            ) : (
            <>
            {/* Hero Split: Best Match + Unified Action Queue */}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
              {/* Best Match Card (5 cols) */}
              <div
                className="flex flex-col rounded-[20px] border border-[var(--line)] p-5 lg:col-span-5"
                style={{ background: "linear-gradient(148deg, var(--accent-soft, var(--mint)) 0%, var(--surface) 72%)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15.5px] font-bold tracking-[-0.01em]">
                    {hasRealScores ? "Best match today" : "Top pick for your role"}
                  </h2>
                  <span className="rounded-full border border-[var(--line)] bg-[var(--surface)]/85 px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--green)]">
                    {bestMatch ? postedShort(bestMatch, "Fresh") : "Ready"}
                  </span>
                </div>

                {bestMatch ? (
                  <>
                    {bestMatch.score != null ? (
                      <div className="mt-3 flex items-baseline gap-2">
                        <p className="text-[52px] leading-none font-light tracking-[-0.045em] text-[var(--ink)] tabular-nums">
                          {bestMatch.score}
                        </p>
                        <span className="text-[13px] font-semibold text-[var(--green)]">% match</span>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[13px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)]/80 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <b className="block text-[13px] text-[var(--ink)]">See your exact % match</b>
                          <span className="text-[11.5px] text-[var(--muted)]">
                            {stats?.resume_found ? "Rank top 10 skill matches · 10 Sparks" : "Upload resume or tap Score"}
                          </span>
                        </div>
                        {stats?.resume_found && !isUnverified ? (
                          <button
                            type="button"
                            disabled={scoringTop}
                            onClick={() => void handleScoreTop10()}
                            className="btn-press shrink-0 rounded-[9px] bg-[var(--deep)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-[var(--deep-hover)] disabled:opacity-60"
                          >
                            {scoringTop ? "Scoring…" : "Score top 10"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openSinglePreview(bestMatch.id)}
                            className="btn-press shrink-0 rounded-[9px] px-2.5 py-1.5 text-[12px] font-bold"
                          >
                            Score
                          </button>
                        )}
                      </div>
                    )}

                    <p className="mt-3 text-[19px] leading-snug font-bold tracking-[-0.02em] text-[var(--ink)]">
                      {bestMatch.title}
                    </p>
                    <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                      {bestMatch.company}
                      {bestMatch.location ? ` · ${bestMatch.location}` : ""}
                      {bestMatch.salary ? ` · ${bestMatch.salary}` : ""}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(bestMatch.matching?.length ? bestMatch.matching : bestMatch.skill_matches ?? [])
                        .slice(0, 4)
                        .map((sk) => (
                          <span
                            key={sk}
                            className="rounded-[7px] bg-[var(--accent-soft,var(--mint))] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ink)]"
                          >
                            {sk}
                          </span>
                        ))}
                      {bestMatch.missing?.slice(0, 1).map((sk) => (
                        <span
                          key={sk}
                          className="rounded-[7px] border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--muted)]"
                        >
                          + {sk}
                        </span>
                      ))}
                    </div>

                    <div className="mt-auto flex flex-wrap gap-2 pt-5">
                      <Link
                        href={`/jobs/${bestMatch.id}`}
                        onClick={(e) => handleTailorClick(e, bestMatch)}
                        className="focus-ring inline-flex h-[40px] flex-1 items-center justify-center rounded-[12px] bg-[var(--deep)] px-4 text-[13.5px] font-bold text-white transition hover:bg-[var(--deep-hover)]"
                      >
                        {bestMatch.has_tailored_resume ? "Review & apply" : "Tailor & apply"}
                      </Link>
                      <button
                        type="button"
                        onClick={() => openSinglePreview(bestMatch.id)}
                        className="btn-press focus-ring h-[40px] rounded-[12px] px-4 text-[13.5px] font-bold"
                      >
                        Quick preview
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="py-8">
                    <p className="text-[36px] leading-none font-light text-[var(--muted)]">—</p>
                    <p className="mt-3 text-[14px] text-[var(--muted)]">
                      No jobs waiting yet. Press <b>Find jobs now</b> or add a link directly.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <AsyncButton
                        type="button"
                        onClick={() => handleFindJobsNow()}
                        className="btn-press btn-press-fill focus-ring rounded-[12px] px-4 py-2 text-[13.5px] font-bold"
                      >
                        Find jobs now
                      </AsyncButton>
                      <button
                        type="button"
                        onClick={() => setAddingJob(true)}
                        className="btn-press focus-ring rounded-[12px] px-4 py-2 text-[13.5px] font-bold"
                      >
                        + Add a job
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Unified Action Queue (7 cols: Daily list merged in!) */}
              <div className="flex flex-col rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex gap-1 overflow-x-auto rounded-[11px] bg-[var(--surface-2)] p-[3px]">
                    {dailyList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setMatchTab("daily")}
                        className={`focus-ring rounded-[8px] px-3 py-1.5 text-[12.5px] whitespace-nowrap transition ${
                          activeTab === "daily"
                            ? "bg-[var(--surface)] font-bold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                            : "text-[var(--muted)] hover:text-[var(--foreground)]"
                        }`}
                      >
                        Daily list <span className="ml-0.5 font-bold text-[var(--green)]">{dailyList.length}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMatchTab("best")}
                      className={`focus-ring rounded-[8px] px-3 py-1.5 text-[12.5px] whitespace-nowrap transition ${
                        activeTab === "best"
                          ? "bg-[var(--surface)] font-bold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                          : "text-[var(--muted)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      {hasRealScores ? "Best matches" : "Jobs to review"} {dash?.counts.reviewable ?? 0}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMatchTab("saved")}
                      className={`focus-ring rounded-[8px] px-3 py-1.5 text-[12.5px] whitespace-nowrap transition ${
                        activeTab === "saved"
                          ? "bg-[var(--surface)] font-bold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                          : "text-[var(--muted)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      Saved {dash?.counts.saved ?? 0}
                    </button>
                  </div>
                  <Link href="/jobs" className="text-[12.5px] font-bold text-[var(--ink)] hover:underline">
                    View all →
                  </Link>
                </div>

                {queueJobs.length === 0 ? (
                  <p className="my-auto py-8 text-center text-[13.5px] text-[var(--muted)]">
                    No jobs in this tab yet.{" "}
                    <Link href="/jobs" className="font-semibold text-[var(--foreground)] underline">
                      Browse all jobs
                    </Link>
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-[var(--line)]">
                    {queueJobs.map((job, idx) => {
                      const mono = getInitials(job.company).slice(0, 1) || "?";
                      const segs = job.score != null ? Math.max(1, Math.min(4, Math.round(job.score / 25))) : 0;
                      return (
                        <div
                          key={job.id}
                          className="grid grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[38px_minmax(0,1fr)_52px_88px]"
                        >
                          <span className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] bg-[var(--accent-soft,var(--mint))] text-[14px] font-bold text-[var(--green)]">
                            {mono}
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => openSinglePreview(job.id)}
                              className="focus-ring flex max-w-full items-center gap-1.5 text-left font-bold hover:underline"
                            >
                              <span className="truncate text-[14px] text-[var(--ink)]">{job.title}</span>
                              {job.freshLabel && (
                                <span className="shrink-0 rounded-full bg-[var(--success-soft)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--success)]">
                                  {job.freshLabel}
                                </span>
                              )}
                            </button>
                            <p className="truncate text-[12.5px] text-[var(--muted)]">
                              {job.company}
                              {job.location ? ` · ${job.location}` : ""}
                              {job.skills.length > 0 ? ` · ${job.skills.slice(0, 2).join(", ")}` : ""}
                            </p>
                          </div>

                          <div className="hidden text-center sm:block">
                            {job.score != null ? (
                              <>
                                <span className="block text-[20px] leading-none font-normal text-[var(--green)] tabular-nums">
                                  {job.score}
                                </span>
                                <div className="mt-1 flex gap-[3px]" aria-hidden="true">
                                  {[1, 2, 3, 4].map((i) => (
                                    <span
                                      key={i}
                                      className={`h-1 flex-1 rounded-full ${i <= segs ? "bg-[var(--green)]" : "bg-[var(--line)]"}`}
                                    />
                                  ))}
                                </div>
                              </>
                            ) : (
                              <span className="text-[11px] font-semibold text-[var(--muted)]">—</span>
                            )}
                          </div>

                          <Link
                            href={`/jobs/${job.id}`}
                            onClick={(e) => handleTailorClick(e, job)}
                            className={`focus-ring hidden h-[34px] items-center justify-center rounded-[10px] text-[12.5px] font-bold whitespace-nowrap sm:inline-flex ${
                              idx === 0
                                ? "bg-[var(--deep)] text-white hover:bg-[var(--deep-hover)]"
                                : "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]"
                            }`}
                          >
                            {job.hasTailored ? "Apply" : idx === 0 ? "Tailor" : "Review"}
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5 text-[11.5px] text-[var(--muted)]">
                  <span>
                    {(dash?.counts.skipped ?? 0) + (dash?.today.scams ?? 0)} hidden ({dash?.counts.skipped ?? 0} skipped · {dash?.today.scams ?? 0} scams flagged)
                  </span>
                  <span className="hidden sm:inline">
                    Quick triage:{" "}
                    <kbd className="rounded border border-[var(--border-strong)] bg-[var(--surface-2)] px-1 py-0.5 text-[10.5px] font-bold text-[var(--ink)]">S</kbd> Save{" "}
                    <kbd className="rounded border border-[var(--border-strong)] bg-[var(--surface-2)] px-1 py-0.5 text-[10.5px] font-bold text-[var(--ink)]">X</kbd> Skip{" "}
                    <kbd className="rounded border border-[var(--border-strong)] bg-[var(--surface-2)] px-1 py-0.5 text-[10.5px] font-bold text-[var(--ink)]">→</kbd> Next
                  </span>
                </div>
              </div>
            </div>

            {/* Continue Where You Left Off Strip */}
            {continueItems.length > 0 && (
              <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h2 className="text-[14.5px] font-bold text-[var(--ink)]">Continue where you left off</h2>
                  <span className="text-[12px] text-[var(--muted)]">
                    {continueItems.length} waiting — finish to keep momentum
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {continueItems.map((it) => (
                    <Link
                      key={`${it.kind}-${it.id}`}
                      href={it.href}
                      onClick={(e) => handleTailorClick(e, { id: it.id, title: it.title, company: it.company })}
                      className="focus-ring flex items-center justify-between gap-3 rounded-[13px] border border-[var(--line)] bg-[var(--off)]/60 px-3 py-2.5 transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]/60"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-bold text-[var(--ink)]">
                          {it.company ? `${it.company} · ` : ""}
                          {it.title}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-[11px]">
                          <span
                            className={`rounded-[6px] px-1.5 py-0.5 font-bold ${
                              it.kind === "stale_score" || it.kind === "saved_unscored"
                                ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                                : "bg-[var(--accent-soft,var(--mint))] text-[var(--green)]"
                            }`}
                          >
                            {it.label}
                          </span>
                          {it.at && <span className="text-[var(--muted)]">{relativeTime(it.at)}</span>}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-[9px] bg-[var(--green)] px-2.5 py-1.5 text-[11.5px] font-bold text-white">
                        {it.cta}
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* 3 Compact KPIs */}
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
              <Link
                href="/jobs?today=1"
                className="focus-ring rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--border-strong)]"
              >
                <span className="text-[12.5px] text-[var(--muted)]">New jobs today</span>
                <p className="mt-2 text-[36px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[42px]">
                  {dash?.today.count ?? 0}
                </p>
                <p className="mt-2 text-[12px] text-[var(--muted)]">
                  {dash?.today.scams ?? 0} scams flagged · {dash?.counts.reviewable ?? 0} to review
                </p>
              </Link>

              <Link
                href="/tracker"
                className="focus-ring rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[var(--border-strong)]"
              >
                <span className="text-[12.5px] text-[var(--muted)]">Reply rate</span>
                <p className="mt-2 text-[36px] leading-none font-light tracking-[-0.04em] tabular-nums sm:text-[42px]">
                  {funnel === undefined ? "…" : replyRate}
                  <span className="text-[18px] text-[var(--muted)]">%</span>
                </p>
                <p className="mt-2 text-[12px] text-[var(--muted)]">
                  {funnel === undefined
                    ? "Loading…"
                    : funnel && funnel.totals.applied > 0
                      ? `${funnel.totals.replied} of ${funnel.totals.applied} replied · 30d`
                      : "No applications yet"}
                </p>
              </Link>

              <Link
                href={
                  nextInterview
                    ? `/jobs/${nextInterview.id}`
                    : followUps.length > 0
                      ? "/tracker#follow-ups"
                      : "/tracker"
                }
                className="focus-ring col-span-2 rounded-[18px] bg-[var(--deep)] p-4 text-white transition hover:bg-[var(--deep-hover)] sm:col-span-1"
              >
                <span className="text-[12.5px] text-[var(--on-deep-muted)]">
                  {nextInterview ? "Interviews" : "Follow-ups due"}
                </span>
                <p className="mt-2 text-[36px] leading-none font-light tracking-[-0.02em] tabular-nums sm:text-[42px]">
                  {nextInterview ? interviewCount : followUpsData === null ? "…" : followUps.length}
                </p>
                <p className="mt-2 truncate text-[12px] text-[var(--on-deep-muted)]">
                  {nextInterview
                    ? interviewPrepEnabled
                      ? `${nextInterview.company} · ${nextInterview.has_interview_prep ? "Prep ready" : "Open prep"}`
                      : `${nextInterview.company} · Interview stage`
                    : followUps.length > 0
                      ? `${followUps[0].job.company} · Draft ready →`
                      : "All caught up · Open tracker"}
                </p>
              </Link>
            </div>
            </>
            )}
          </div>
        )}
      </div>

      {/* Right Habit Rail */}
      <aside className="aa-side" aria-label="Sparks, streak, daily tasks and activity">
        {isUnverified ? (
          <section className="rounded-[20px] bg-[var(--deep)] p-5 text-white">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--green)]/30 px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide text-[var(--on-deep-chip)] ring-1 ring-[var(--green)]">
              <Gift className="h-3 w-3" aria-hidden="true" /> FREE BONUS
            </span>
            <h2 className="mt-3 text-[17px] leading-snug font-bold">Unlock your free welcome Sparks</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--on-deep-muted)]">
              Browse all you want right now. Whenever you&apos;re ready to run AI, verify once:
            </p>
            <ul className="mt-3 space-y-1.5 text-[12.5px] text-white/90">
              <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#4ade80]" /> AI match scores on the jobs you pick</li>
              <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#4ade80]" /> 1-click tailored resumes &amp; PDFs</li>
              <li className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-[#4ade80]" /> Daily fresh job list &amp; streak bonus</li>
            </ul>
            <button
              type="button"
              onClick={() => openVerifyModal({ step: me?.next_step ?? "verify_phone" })}
              className="focus-ring mt-4 inline-flex h-[40px] w-full items-center justify-center rounded-[12px] bg-[var(--green)] text-[13.5px] font-bold text-white transition hover:opacity-95"
            >
              Verify &amp; claim Sparks →
            </button>
          </section>
        ) : (
          coinsBalance !== null && (
            <section
              className="rounded-[20px] border border-[var(--line)] p-4.5"
              style={{ background: "linear-gradient(155deg, var(--accent-soft, var(--mint)) 0%, var(--surface) 92%)" }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-[var(--green)]">Sparks &amp; daily streak</span>
                <Link href="/account#buy" className="text-[12.5px] font-bold text-[var(--ink)] hover:underline">
                  Top up
                </Link>
              </div>
              <p className="mt-1.5 text-[38px] leading-none font-light tracking-[-0.04em] text-[var(--ink)] tabular-nums">
                {coinsBalance.toLocaleString("en-IN")}
              </p>
              <p className="mt-1 text-[12px] text-[var(--muted)]">
                About {appsLeft} full {appsLeft === 1 ? "application" : "applications"} left
              </p>

              {dailyStreak?.enabled && dailyStreak.bonus > 0 && (
                <div className="mt-3 border-t border-[var(--line)] pt-3">
                  <div className="flex items-center justify-between text-[12px] font-bold">
                    <span className="text-[var(--ink)]">Weekday streak</span>
                    <span className="text-[var(--green)]">
                      {dailyStreak.streak_progress} / {dailyStreak.streak_days} days
                    </span>
                  </div>
                  <div className="mt-1.5 flex gap-1.5" aria-label={`Streak: ${dailyStreak.streak_progress} of ${dailyStreak.streak_days}`}>
                    {Array.from({ length: dailyStreak.streak_days }, (_, i) => (
                      <span
                        key={i}
                        className={`h-1.5 flex-1 rounded-full ${
                          i < dailyStreak.streak_progress ? "bg-[var(--green)]" : "bg-[var(--surface-2)]"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11.5px] text-[var(--muted)]">
                    {dailyStreak.streak_progress >= dailyStreak.streak_days
                      ? `Streak bonus (+${dailyStreak.bonus}) unlocked!`
                      : `${dailyStreak.streak_days - dailyStreak.streak_progress} more weekday${
                          dailyStreak.streak_days - dailyStreak.streak_progress === 1 ? "" : "s"
                        } for +${dailyStreak.bonus} bonus`}
                  </p>
                </div>
              )}

              {expiring.length > 0 && (
                <p className="mt-2.5 rounded-[10px] bg-[var(--warning-soft)] px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--warning)]">
                  {expiring[0].coins} sparks expiring {dayWord(expiring[0].expires_at)} — use them first.
                </p>
              )}
            </section>
          )
        )}

        {/* Interactive Do These Today */}
        <section className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--ink)]">Do these today</h2>
            {todayTasks.length > 0 && (
              <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--success)] tabular-nums">
                {tasksDone} / {todayTasks.length} done
              </span>
            )}
          </div>

          {todayTasks.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--muted)]">All caught up! Check back tomorrow for fresh matches.</p>
          ) : (
            <ol className="mt-2 divide-y divide-[var(--line)]">
              {todayTasks.map((t, i) => {
                const body = (
                  <div className="flex items-start gap-2.5 py-2.5">
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        t.done
                          ? "bg-[var(--success)] text-white"
                          : "bg-[var(--accent-soft,var(--mint))] text-[var(--green)]"
                      }`}
                    >
                      {t.done ? <Check className="h-3 w-3" aria-hidden="true" /> : i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <b className={`block truncate text-[13px] leading-tight ${t.done ? "text-[var(--muted)] line-through font-medium" : "text-[var(--ink)]"}`}>
                        {t.title}
                      </b>
                      <small className="mt-0.5 block truncate text-[11.5px] text-[var(--muted)]">{t.detail}</small>
                    </div>
                  </div>
                );
                return (
                  <li key={t.key}>
                    {t.onClick ? (
                      <button type="button" onClick={t.onClick} className="focus-ring w-full rounded-[8px] text-left hover:opacity-80">
                        {body}
                      </button>
                    ) : (
                      <Link href={t.href || "/jobs"} className="focus-ring block rounded-[8px] hover:opacity-80">
                        {body}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5 text-[11.5px] text-[var(--muted)]">
            <span className="flex min-w-0 items-center gap-1 truncate">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              {dailyStatus?.on && dailyStatus.next_at
                ? `Next list: ${dayWord(dailyStatus.next_at)} ${timeOfHour(dailyStatus.hour)}`
                : "Daily list off"}
            </span>
            <Link href="/settings#daily" className="shrink-0 font-bold text-[var(--green)] hover:underline">
              Edit
            </Link>
          </div>
        </section>

        {/* Real Recent Activity Feed */}
        <section className="flex flex-1 flex-col rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4.5">
          <h2 className="text-[15px] font-bold text-[var(--ink)]">Recent activity</h2>
          {activityFeed.length === 0 ? (
            <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-[var(--muted)]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Your actions will show up here as you review jobs.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {activityFeed.map((a, idx) => {
                const dotColor =
                  a.tone === "success"
                    ? "var(--success)"
                    : a.tone === "danger"
                      ? "var(--danger)"
                      : a.tone === "deep"
                        ? "var(--deep)"
                        : a.tone === "accent"
                          ? "var(--green)"
                          : "var(--muted)";
                return (
                  <li key={`${a.text}-${idx}`} className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-start gap-2.5 text-[12.5px]">
                    <span className="mt-1.5 h-2 w-2 rounded-full" style={{ background: dotColor }} aria-hidden="true" />
                    <span className="truncate text-[var(--ink)]">{a.text}</span>
                    <span className="text-[11px] text-[var(--muted)] tabular-nums">{relativeTime(a.at)}</span>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5 text-[11.5px] text-[var(--muted)]">
            <span className="truncate">
              Searching:{" "}
              <b className="text-[var(--ink)]">
                {config?.search.keywords?.[0] || "Set role"}
                {config?.search.locations?.[0] ? ` · ${config.search.locations[0]}` : config?.search.remote_ok ? " · Remote" : ""}
              </b>
            </span>
            <Link href="/settings" className="shrink-0 font-bold text-[var(--green)] hover:underline">
              Edit
            </Link>
          </div>
        </section>
      </aside>

      {addingJob && <AddJob onClose={() => setAddingJob(false)} />}

      {drawer}
    </div>
  );
}
