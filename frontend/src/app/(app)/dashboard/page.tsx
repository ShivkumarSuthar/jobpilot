"use client";

import { AsyncButton } from "@/components/AsyncButton";
import { getUrlParam, setUrlParam, useUrlParam } from "@/lib/useUrlParam";
import { ArrowRight, Search, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DailyPrompt } from "@/components/DailyPrompt";
import {
  ApplicationsCard,
  BestMatchCard,
  CardTitle,
  DailySearchInfo,
  FirstSteps,
  KpiRow,
  TodayList,
  WeeksCard,
  type FirstStep,
  type TodayTask,
} from "@/components/DashboardParts";
import { JobDrawer } from "@/components/JobDrawer";
import { primeUserCache, useUser } from "@/components/Nav";
import { DashboardBentoBody } from "@/components/PageSkeletons";
import { FIRST_SEARCH_KEY, ONBOARDING_WELCOME_KEY } from "@/components/onboarding/OnboardingFlow";
import { nextPart, SetupSites } from "@/components/onboarding/SetupSites";
import { QuickSetup } from "@/components/QuickSetup";
import { JobRow, ROW_ACTION, RunPanel, SearchReady, type Row } from "@/components/RunPanel";
import { SafeSection } from "@/components/SafeSection";
import { useToast } from "@/components/Toast";
import { Button, EmptyState, ErrorBox } from "@/components/ui";
import { useKept } from "@/lib/kept";
import { api, COINS_EVENT, MSG, openVerifyModal } from "@/lib/api";
import { getSeedingPromise } from "@/lib/signupPreview";
import { useStartJobs } from "@/lib/startJobs";
import { isFresh, postedShort } from "@/lib/freshness";
import type {
  AppConfig,
  DashboardCards,
  FollowUp,
  Job,
  JobStatus,
  PortalFreshness,
  RunState,
  SetupState,
  StartList,
  Stats,
} from "@/lib/types";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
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

/** The app frame scrolls, not the window. */
function toTop() {
  requestAnimationFrame(() => document.getElementById("dashboard-top")?.scrollIntoView({ block: "start" }));
}

const SETUP_LATER = "aa_setup_later"; // localStorage: when the setup's line was put away
const MATCH_TABS = ["daily", "best", "saved"] as const;
const NO_FOLLOWUPS: FollowUp[] = [];
const FOLLOWUP_STATUSES = new Set<JobStatus>(["applied", "interview", "offer", "rejected"]);

export default function DashboardPage() {
  const toast = useToast();
  const router = useRouter();
  const me = useUser();
  const [stats, setStats] = useKept<Stats | null>("dash:stats", null);
  const [config, setConfig] = useKept<AppConfig | null>("dash:config", null);
  const [dash, setDash] = useKept<DashboardCards | null>("dash:dash", null);
  const [followUpsData, setFollowUps] = useKept<FollowUp[] | null>("dash:followUpsData", null);
  const followUps = followUpsData ?? NO_FOLLOWUPS;
  const [portals, setPortals] = useState<PortalFreshness[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statsFailed, setStatsFailed] = useState(false);
  const [dashFailed, setDashFailed] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [queueMode, setQueueMode] = useState(false);
  const [frozenQueueIds, setFrozenQueueIds] = useState<number[] | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [showRunPanel, setShowRunPanel] = useState(false);
  // When "Find jobs now" started a run: RunPanel follows that run from then on (see its runStartedAt).
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  // The first search after setup has the page to itself while it runs, and ends on its list, best first.
  const [firstRun, setFirstRun] = useState(false);
  const [firstReady, setFirstReady] = useState(false);
  const [starts, setStarts] = useKept<StartList | null>("dash:starts", null);
  // Until we know whether a search is going, an account with no jobs isn't told "No jobs waiting yet".
  const [runChecked, setRunChecked] = useState(false);
  const [justFound, setJustFound] = useState<number | null>(null);
  const [startingRun, setStartingRun] = useState(false);
  const [scoringTop, setScoringTop] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [savingTips, setSavingTips] = useState(false);
  const [setup, setSetup] = useState<SetupState | null>(null); // how far the job sites are (SetupSites)
  const [setupOpen, setSetupOpen] = useState<"" | "open" | "begin">("");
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
    setFirstReady(false);
    setFirstRun(first);
    setShowRunPanel(true);
    toTop(); // the progress is at the top; the button may be at the bottom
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
      primeUserCache({ ...me, tips_emails: yes }, true); // answered: never asked again, on any page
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
        await Promise.all([loadDash(), api.startList().then(setStarts, () => setStarts(null))]);
        setFirstReady(true);
      }
      void load();
      setShowRunPanel(false);
      setRunStartedAt(null);
      setFirstRun(false);
      if (run?.result) setJustFound(run.result.new_jobs);
    },
    [load, loadDash],
  );

  // "Start" from here: the same list as in the extension, best match first.
  const start = useStartJobs(scheduleDash);
  const startAll = () => start(() => api.startList().then((l) => l.jobs.map((j) => j.id)));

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
  const bestMatch = bestList[0] ?? null;

  // Prefer "daily" tab automatically when today's daily run returned jobs.
  const activeTab =
    matchTab === "daily" && dailyList.length === 0 ? "best" : matchTab;

  const noApplications = !dash?.applications?.applied && !dash?.counts.interviews;
  // The first-steps page shows the best match in its own card, so its list starts at the second.
  const listJobs = useMemo((): (Row & { tailored: boolean })[] => {
    if (activeTab === "daily")
      return dailyList.slice(0, 7).map((j) => ({ ...j, skills: j.skills, tailored: false, fresh: dailyIsToday ? "Today" : "" }));
    const src = activeTab === "saved" ? savedList : noApplications ? bestList.slice(1, 8) : bestList.slice(0, 5);
    return src.map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      location: j.location,
      score: j.score ?? null,
      skills: j.matching?.length ? j.matching : j.skill_matches,
      tailored: !!j.has_tailored_resume,
      fresh: isFresh(j) ? postedShort(j, "New") : "",
    }));
  }, [activeTab, dailyList, dailyIsToday, savedList, bestList, noApplications]);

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
    if (isUnverified) {
      return {
        tag: "FREE",
        text: "Verify once to get your free welcome Sparks, AI match scores and a daily job list.",
        action: (
          <button
            type="button"
            onClick={() => openVerifyModal({ step: me.next_step ?? "verify_phone" })}
            className="rounded-[8px] bg-[var(--green)] px-3 py-1.5 text-[12px] font-bold text-white hover:opacity-95"
          >
            Verify
          </button>
        ),
        dismissable: false,
      };
    }
    const lot = dash?.expiring_sparks?.[0];
    if (lot) {
      return {
        tag: "SPARKS",
        text: `${lot.coins} Sparks expire ${dayWord(lot.expires_at)}. Use them first.`,
        action: null,
        dismissable: true,
      };
    }
    if (me.role !== "admin" && !stats.email_verified && stats.daily_search?.needs_email && !isUnverified) {
      return {
        tag: "DAILY EMAIL",
        text: "Confirm your email to receive your morning job list.",
        action: (
          <button
            type="button"
            disabled={sendingVerify}
            onClick={() => void handleResendEmail()}
            className="text-[13px] font-bold text-[var(--green)] hover:underline disabled:opacity-50"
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
          <Link href="/score" className="inline-flex items-center gap-1 rounded-[8px] bg-[var(--green)] px-3 py-1.5 text-[12px] font-bold text-white hover:opacity-95">
            <Upload className="h-3 w-3" aria-hidden="true" /> Upload resume
          </Link>
        ),
        dismissable: true,
      };
    }
    // The job sites that wait ("Today or later. It waits on your dashboard."). Where the extension can be, so on computers only.
    const part = setup && me.linkedin_tools !== false && stats.resume_found ? nextPart(setup) : null;
    if (part) {
      const { name, minutes } = part;
      return {
        tag: "SETUP",
        text: setup?.answers ? `${name} is left, ${minutes} minutes.` : "Get your LinkedIn and Naukri profiles ready for recruiters. 5 minutes.",
        action: (
          <button type="button" onClick={() => setSetupOpen(setup?.answers ? "begin" : "open")} className="text-[13px] font-bold text-[var(--green)] hover:underline">
            {setup?.answers ? `Go on with ${name} →` : "Start →"}
          </button>
        ),
        dismissable: true,
        later: SETUP_LATER,
      };
    }
    if (me.profile && me.profile.percent < 100 && !isUnverified) {
      const firstLeft = me.profile.items.find((i) => !i.done);
      return {
        tag: `${me.profile.percent}%`,
        text: `Profile ${me.profile.percent}% complete${firstLeft ? ` — ${firstLeft.label} to sharpen daily matches.` : "."}`,
        action: (
          <Link href="/settings" className="text-[13px] font-bold text-[var(--green)] hover:underline">
            Complete →
          </Link>
        ),
        dismissable: true,
        progress: me.profile.percent,
      };
    }
    if (me.role !== "admin" && me.tips_emails === null && me.tips_ask && !isUnverified) {
      return {
        tag: "EMAILS",
        text: me.tips_text || "Can we email you job search tips and reminders? You can stop any time.",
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
  }, [nudgeDismissed, stats, dash, me, isUnverified, totalJobs, sendingVerify, savingTips, setup]);

  // How far the job sites are; the extension that sets them up needs a computer. `?setup=1` = its "Go on with the setup".
  const setupFor = me && !isUnverified && me.linkedin_tools !== false ? me.id : 0;
  useEffect(() => {
    if (!setupFor || setupOpen || !window.matchMedia("(min-width: 1024px)").matches) return;
    if (getUrlParam("setup")) {
      setUrlParam("setup", null);
      setSetupOpen("open");
      return;
    }
    let quiet = false;
    try {
      quiet = Date.now() - Number(localStorage.getItem(SETUP_LATER) ?? 0) < 7 * 86_400_000;
    } catch {
      /* private window */
    }
    if (!quiet) api.setup().then(setSetup, () => {});
  }, [setupFor, setupOpen]);

  const nextInterview = dash?.interview ?? null;
  const todayTasks = useMemo(() => {
    const out: TodayTask[] = [];
    if (nextInterview) {
      const prep = Boolean(me?.interview_prep_enabled ?? stats?.interview_prep_enabled);
      out.push({
        key: "interview",
        tag: "Interview",
        tone: "success",
        title: `Get ready for ${nextInterview.company}`,
        detail: prep && nextInterview.has_interview_prep ? "Your prep pack is ready" : "Read the job post and your resume again",
        action: "Open job",
        href: `/jobs/${nextInterview.id}`,
      });
    }
    if (followUps.length > 0) {
      out.push({
        key: "followup",
        tag: "Follow-up",
        tone: "warning",
        title: `Follow up with ${followUps[0].job.company}`,
        detail: followUps.length > 1 ? `The email is ready to check. ${followUps.length - 1} more due` : "The email is ready for you to check",
        action: "See email",
        href: "/tracker#follow-ups",
      });
    }
    for (const it of (dash?.continue_items ?? []).slice(0, 2)) {
      out.push({
        key: `${it.kind}-${it.id}`,
        tag: it.kind.startsWith("saved") ? "Saved" : "Unfinished",
        tone: "accent",
        title: it.company ? `${it.title}, ${it.company}` : it.title,
        detail:
          it.kind === "tailored_draft"
            ? "Resume tailored, not sent yet"
            : it.kind === "stale_score"
              ? "You changed the resume. Check its new score"
              : "Saved, not applied yet",
        action: it.kind === "tailored_draft" ? "Finish" : it.kind === "stale_score" ? "Check score" : "Open job",
        href: it.href,
        onClick: (e) => handleTailorClick(e, it),
      });
    }
    const stale = portals.filter((p) => p.stale).sort((a, b) => (b.days ?? 0) - (a.days ?? 0))[0];
    if (stale && out.length < 3) {
      out.push({
        key: "portal",
        tag: "Profile",
        tone: "accent",
        title: `Update your ${stale.name} profile`,
        detail: `Last updated ${stale.days} days ago`,
        action: "Update",
        href: "/score?tab=found",
      });
    }
    return out.slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleTailorClick only reads `me` (through isUnverified)
  }, [me, stats, followUps, nextInterview, dash, portals]);

  const apps = dash?.applications ?? { applied: 0, replied: 0, interview: 0, offer: 0, weeks: [] };
  const newToday = dash?.today.new ?? 0;
  const jobsWord = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;
  const subtitle = !dash
    ? ""
    : noApplications
      ? bestMatch
        ? "Start with the best one."
        : ""
      : [newToday > 0 && `${newToday} new ${newToday === 1 ? "job" : "jobs"} today.`, todayTasks.length > 0 && `${todayTasks.length} ${todayTasks.length === 1 ? "thing needs" : "things need"} you.`]
          .filter(Boolean)
          .join(" ") || "You're all caught up.";
  const tailoredJob = dash?.last_tailored ?? null;
  const firstSteps: FirstStep[] = [
    { title: "Add your resume", detail: stats?.resume_found ? "Added" : "Upload it once", done: !!stats?.resume_found, href: "/score" },
    { title: "Find jobs", detail: totalJobs > 0 ? `${jobsWord(totalJobs)} found` : "Takes a few minutes", done: totalJobs > 0 },
    {
      title: "Tailor your first resume",
      detail: tailoredJob ? `Done for ${tailoredJob.company || tailoredJob.title}` : "For your best match",
      done: !!tailoredJob,
      href: bestMatch ? `/jobs/${bestMatch.id}` : undefined,
      onClick: (e) => bestMatch && handleTailorClick(e, bestMatch),
    },
    {
      title: "Apply and track it",
      detail: "We remind you to follow up",
      done: false,
      href: tailoredJob ? `/jobs/${tailoredJob.id}` : undefined,
    },
  ];
  const nextText = dailyStatus?.soon ? "in a minute or two" : dailyStatus?.next_at ? `${dayWord(dailyStatus.next_at)}, ${timeOfHour(dailyStatus.hour)}` : "";

  const findButton = (
    <AsyncButton
      type="button"
      onClick={() => handleFindJobsNow()}
      disabled={startingRun || showRunPanel}
      className="focus-ring h-[42px] rounded-[12px] bg-[var(--green)] px-4 text-[14px] font-bold text-white hover:opacity-95 disabled:opacity-60"
    >
      Find jobs now
    </AsyncButton>
  );
  const tabs = (
    [
      ["best", "Best", dash?.counts.reviewable ?? 0],
      ["daily", dailyIsToday ? "Today's list" : "Last daily list", dailyList.length],
      ["saved", "Saved", dash?.counts.saved ?? 0],
    ] as const
  ).filter(([id, , n]) => id === "best" || n > 0);
  const jobsCard = (
    <section className="flex-1 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5">
      <CardTitle
        side={
          <Link href="/jobs" className="focus-ring rounded text-[13px] font-bold text-[var(--ink)] hover:underline">
            See all {dash?.counts.reviewable ?? ""} →
          </Link>
        }
      >
        {noApplications ? "More jobs, best first" : "Best jobs for you"}
      </CardTitle>
      {tabs.length > 1 && (
        <div className="mt-3 flex w-fit max-w-full gap-1 overflow-x-auto rounded-[12px] bg-[var(--surface-2)] p-[3px]">
          {tabs.map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeTab === id}
              onClick={() => setMatchTab(id)}
              className={`focus-ring rounded-[8px] px-3 py-1.5 text-[13px] whitespace-nowrap ${
                activeTab === id ? "bg-[var(--surface)] font-bold text-[var(--ink)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {label} {n}
            </button>
          ))}
        </div>
      )}
      {listJobs.length === 0 ? (
        <p className="py-8 text-center text-[14px] text-[var(--muted)]">
          {activeTab === "best" && bestMatch ? "That's the only one for now. The next list brings more." : "No jobs here yet."}
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-[var(--line)]">
          {listJobs.map((job, i) => (
            <JobRow key={job.id} job={job} onOpen={() => openSinglePreview(job.id)}>
              {job.tailored || (i === 0 && !noApplications) ? (
                <Link
                  href={`/jobs/${job.id}`}
                  onClick={(e) => handleTailorClick(e, job)}
                  className={`${ROW_ACTION} btn-press`}
                >
                  {job.tailored ? "Apply" : "Tailor"}
                </Link>
              ) : (
                <button type="button" onClick={() => openSinglePreview(job.id)} className={`${ROW_ACTION} btn-press`}>
                  Review
                </button>
              )}
            </JobRow>
          ))}
        </ul>
      )}
      {(dash?.today.scams ?? 0) > 0 && (
        <p className="mt-1 border-t border-[var(--line)] pt-3 text-[13px] text-[var(--muted)]">
          {jobsWord(dash?.today.scams ?? 0)} that looked fake hidden today
        </p>
      )}
    </section>
  );
  const canScore = !!stats?.resume_found && !isUnverified;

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
          jobs={bestList}
          starts={starts}
          total={Math.max(dash?.counts.reviewable ?? 0, bestList.length)}
          config={config}
          onReview={startQueueReview}
          onOpen={openSinglePreview}
          onNone={() => {
            setFirstReady(false);
            void load();
          }}
          onClose={() => {
            setFirstReady(false);
            toTop();
          }}
        />
        {drawer}
      </div>
    );

  return (
    <div id="dashboard-top" className="scroll-mt-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-[1.1] sm:text-[32px]">
            {isUnverified && totalJobs > 0 ? `We found ${jobsWord(totalJobs)} for you` : `${greeting()}${firstName ? `, ${firstName}` : ""}`}
          </h1>
          {subtitle && <p className="mt-1.5 text-[14px] text-[var(--muted)]">{subtitle}</p>}
        </div>
        <div className="flex w-full gap-2.5 sm:w-auto">
          {triageListIds.length > 0 ? (
            <>
              <button
                type="button"
                onClick={startQueueReview}
                className="focus-ring inline-flex h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[12px] bg-[var(--green)] px-4 text-[14px] font-bold whitespace-nowrap text-white hover:opacity-95 sm:flex-none lg:border lg:border-[var(--line)] lg:bg-[var(--surface)] lg:text-[var(--ink)]"
              >
                Review {triageListIds.length === 1 ? "this job" : `the best ${triageListIds.length}`}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <AsyncButton
                type="button"
                onClick={startAll}
                className="focus-ring hidden h-[42px] min-w-[104px] items-center justify-center gap-1.5 rounded-[12px] bg-[var(--green)] px-5 text-[14px] font-bold text-white hover:opacity-95 lg:inline-flex"
              >
                Start
              </AsyncButton>
            </>
          ) : (
            /* During setup QuickSetup has its own search step; a second button here opened a second role form. */
            /* No jobs at all: the card below has the one button. */
            !needsFullSetup && dash && totalJobs > 0 && findButton
          )}
        </div>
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
        <div className="mt-5 space-y-4">
          {/* Single-Slot Priority Nudge Strip */}
          {nudge && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--line)] border-l-[3.5px] border-l-[var(--green)] bg-[var(--surface)] px-4 py-2.5 text-[13px]">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="shrink-0 rounded-full bg-[var(--accent-soft,var(--mint))] px-2 py-0.5 text-[11px] font-bold tracking-wide text-[var(--green)]">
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
                    onClick={() => {
                      const key = "later" in nudge && nudge.later;
                      if (!key) return setNudgeDismissed(true);
                      setSetup(null); // not now: a week of quiet, and the next thing may show
                      try {
                        localStorage.setItem(key, String(Date.now()));
                      } catch {
                        /* private window */
                      }
                    }}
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
              <DailyPrompt onClose={() => setJustFound(null)} />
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

          {/* The job cards need /dashboard: until it comes they keep their skeleton (an empty "No jobs yet" would be
              wrong), and only they show a retry if it failed. */}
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
          ) : needsFullSetup ? null : noApplications ? (
            <>
              {bestMatch && <FirstSteps steps={firstSteps} />}
              {bestMatch ? (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)]">
                  <BestMatchCard
                    job={bestMatch}
                    onOpen={() => openSinglePreview(bestMatch.id)}
                    onTailor={(e) => handleTailorClick(e, bestMatch)}
                    onScore={canScore ? handleScoreTop10 : undefined}
                    scoring={scoringTop}
                  />
                  {jobsCard}
                </div>
              ) : (
                !showRunPanel && (
                  <EmptyState
                    icon={<Search className="h-6 w-6" />}
                    title={totalJobs > 0 ? "You've looked at every job" : "Find your first jobs"}
                    action={totalJobs > 0 ? undefined : findButton}
                  >
                    {totalJobs > 0
                      ? "New ones come with your next daily list. Or press Find jobs now to look again."
                      : "We look through job boards and company pages for your role and city, then put the best match first. It's free."}
                  </EmptyState>
                )
              )}
              {!bestMatch && <FirstSteps steps={firstSteps} />}
              <DailySearchInfo line quiet={!bestMatch} config={config} status={dailyStatus} nextText={nextText} onFind={handleFindJobsNow} busy={startingRun || showRunPanel} />
            </>
          ) : (
            <>
              <KpiRow
                items={[
                  {
                    label: "Jobs to review",
                    value: dash.counts.reviewable,
                    note: dash.counts.matched > 0 ? `${dash.counts.matched} good ${dash.counts.matched === 1 ? "match" : "matches"}` : `${newToday} new today`,
                    good: dash.counts.matched > 0,
                    href: "/jobs",
                  },
                  { label: "Applied", value: apps.applied, note: `${apps.weeks[apps.weeks.length - 1]?.count ?? 0} this week`, href: "/tracker" },
                  {
                    label: "Replies",
                    value: apps.replied,
                    note: apps.applied ? `${Math.round((100 * apps.replied) / apps.applied)}% of applications` : "None yet",
                    href: "/tracker",
                  },
                  {
                    label: "Interviews",
                    value: apps.interview,
                    note: nextInterview ? `Now: ${nextInterview.company}` : apps.interview ? "None waiting" : "None yet",
                    good: !!nextInterview,
                    href: nextInterview ? `/jobs/${nextInterview.id}` : "/tracker",
                  },
                ]}
              />
              <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
                <div className="flex min-w-0 flex-col gap-4">
                  <TodayList tasks={todayTasks} />
                  {jobsCard}
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                  <ApplicationsCard apps={apps} />
                  <WeeksCard weeks={apps.weeks} />
                  <DailySearchInfo config={config} status={dailyStatus} nextText={nextText} onFind={handleFindJobsNow} busy={startingRun || showRunPanel} />
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {drawer}
      {setupOpen && <SetupSites begin={setupOpen === "begin"} onDone={() => setSetupOpen("")} />}
    </div>
  );
}
