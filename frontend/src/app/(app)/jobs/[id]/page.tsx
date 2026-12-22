"use client";

import { LinkedText, Url } from "@/components/Url";
import { ShareTag } from "@/components/ShareTag";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  CircleSlash,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FilePenLine,
  FileText,
  Mail,
  Pencil,
  ScrollText,
  Globe,
  MapPin,
  RefreshCw,
  Send,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { RESUME_TEMPLATES, ResumeAddControls, ResumeDocument, ScaledA4Preview, type ResumeTemplate } from "@/components/ResumeDocument";
import { swalConfirm, useToast } from "@/components/Toast";
import { InterviewPrep } from "@/components/InterviewPrep";
import { JobDetailSkeleton } from "@/components/PageSkeletons";
import { hiringEmails, RecruiterCard } from "@/components/RecruiterCard";
import { TRUST, TrustBadge, TrustPanel } from "@/components/Trust";
import {
  Button,
  buttonClass,
  Card,
  Chip,
  CompanyAvatar,
  ErrorBox,
  SectionTitle,
  Skeleton,
  STATUS_LABEL,
} from "@/components/ui";
import { api, ApiError, COINS_EVENT } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { JobFollowUp } from "@/components/FollowUps";
import { useTask } from "@/lib/tasks";
import {
  STATUSES,
  type ApplicationRecord,
  type CoinKind,
  type HrEmail,
  type Job,
  type MailAccountInfo,
  type ResumeVersionMatch,
  type JobStatus,
  type CoinSummary,
  type LiveCheck,
  type TailoredResume,
  type TailorConfirmations,
  type TailorCoverage,
} from "@/lib/types";
import { LiveProgress } from "@/components/LiveProgress";
import { Portal } from "@/components/Portal";
import { ExpandableText } from "@/components/ExpandableText";
import { useUser } from "@/components/Nav";
import { SafeSection } from "@/components/SafeSection";
import { TailorReviewDiffPanel } from "@/components/TailorReviewDiffPanel";
import { Select } from "@/components/Select";
import { TailorResult, TailorRunning } from "@/components/TailorResult";
import { MatchReportDialog } from "@/components/MatchReportDialog";

type DocKind = "resume" | "cover" | "email";
type Tab = DocKind | "kit" | "overview" | "interview";

export default function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const jobId = Number(id);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [costNote, setCostNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [bundleStage, setBundleStage] = useState<"resume" | "email">("resume");
  const [noteInput, setNoteInput] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [savingDesc, setSavingDesc] = useState(false);
  const [refiningResume, setRefiningResume] = useState(false);
  const [reviewMode, setReviewMode] = useState(false);
  const [applyClicked, setApplyClicked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const closeReport = useCallback(() => setReportOpen(false), []);
  // A verified email picked under "Who to contact": fills the mail's To field (n makes each click count).
  const [pickedTo, setPickedTo] = useState<{ email: string; name: string; n: number } | null>(null);
  const toast = useToast();
  const user = useUser();
  const interviewPrepEnabled = Boolean(user?.interview_prep_enabled);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    api
      .job(jobId)
      .then((j) => {
        setJob(j);
        if (requested === "interview" || requested === "cover" || requested === "email" || requested === "kit" || requested === "overview") setTab(requested);
        else if (requested === "resume" || j.tailored_resume) setTab("resume");
      })
      .catch((e) => setError(e.message));
  }, [jobId]);

  // The open tab is in the address (/jobs/12?tab=email), so a link to it opens the same tab.
  useEffect(() => {
    if (!job) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get("tab") === tab) return;
    q.set("tab", tab);
    q.delete("view"); // the Resume tab's own sub-view belongs to that tab only
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${q}${window.location.hash}`);
  }, [job, tab]);

  useEffect(() => {
    const syncKey = `applyalter:job-resume-updated:${jobId}`;
    let lastSeen = "";
    try {
      lastSeen = localStorage.getItem(syncKey) ?? "";
    } catch {
      /* ignore */
    }
    const checkAndSync = () => {
      try {
        const current = localStorage.getItem(syncKey) ?? "";
        if (!current || current === lastSeen) return;
        lastSeen = current;
      } catch {
        return;
      }
      api.job(jobId).then((j) => setJob(j)).catch(() => {});
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === syncKey) checkAndSync();
    };
    window.addEventListener("focus", checkAndSync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", checkAndSync);
      window.removeEventListener("storage", onStorage);
    };
  }, [jobId]);

  /* The AI documents run as background tasks (lib/tasks.ts): leaving this page doesn't stop them, coming back
     shows them still running (or done), and a second click never starts (or pays for) a second one. */
  const fail = (message: string, status: number) => {
    if (status !== 402) setError(message); // not enough coins already opened the coins popup
  };
  type ResumeTaskResult = {
    tailored_resume: TailoredResume;
    master_resume?: TailoredResume | null;
    coverage?: TailorCoverage;
    refinements_left?: number;
    master_updated?: boolean;
    master_changes?: string[];
    cost_summary?: string;
  };

  // The match card's tailored view (score + skills) is built on the server; pull just that after the resume changes.
  const refreshMatch = () =>
    api
      .job(jobId)
      // tailor_audit too: it carries the rule check (issues) and the proof-based match the server just re-ran
      .then((fresh) => setJob((j) => (j ? { ...j, tailored_match: fresh.tailored_match ?? null, tailor_audit: fresh.tailor_audit ?? j.tailor_audit } : fresh)))
      .catch(() => {});
  const [matchView, setMatchView] = useState<"tailored" | "master">("tailored");

  const resumeTask = useTask<ResumeTaskResult>(`job:${jobId}:resume`, {
    onDone: (res, late) => {
      refreshMatch();
      setMatchView("tailored");
      setJob((j) =>
        j
          ? {
              ...j,
              tailored_resume: res.tailored_resume,
              ...(res.master_resume !== undefined && { master_resume: res.master_resume }),
              tailor_audit: {
                session_id: j.tailor_audit?.session_id ?? null,
                consumed: true,
                audit: j.tailor_audit?.audit ?? null,
                coverage: res.coverage ?? j.tailor_audit?.coverage ?? null,
                refinements_left: res.refinements_left ?? j.tailor_audit?.refinements_left ?? 3,
              },
            }
          : j,
      );
      setReviewMode(true);
      if (res.cost_summary) setCostNote(res.cost_summary);
      if (!late) {
        toast("Tailored! Review what we updated before finalizing");
      }
    },
    onError: fail,
  });
  const coverTask = useTask<{ cover_letter: string; cost_summary: string }>(`job:${jobId}:cover`, {
    onDone: (res, late) => {
      setJob((j) => (j ? { ...j, cover_letter: res.cover_letter } : j));
      setCostNote(res.cost_summary);
      if (!late) toast("Cover letter is ready");
    },
    onError: fail,
  });
  const emailTask = useTask<{ hr_email: HrEmail; cost_summary: string }>(`job:${jobId}:email`, {
    onDone: (res, late) => {
      setJob((j) => (j ? { ...j, hr_email: res.hr_email } : j));
      setCostNote(res.cost_summary);
      if (!late) toast("Mail is ready");
    },
    onError: fail,
  });
  type Bundle = {
    tailored_resume?: TailoredResume;
    master_resume?: TailoredResume | null;
    tailor_audit?: Job["tailor_audit"];
    hr_email?: HrEmail;
    cost_summary?: string;
  };
  const bundleFrom = useRef<"resume" | "email">("resume"); // the tab that started it, to land back on
  const bundleTask = useTask<Bundle>(`job:${jobId}:bundle`, {
    onDone: (res, late) => {
      setJob((j) =>
        j
          ? {
              ...j,
              ...(res.tailored_resume && { tailored_resume: res.tailored_resume }),
              ...(res.master_resume !== undefined && { master_resume: res.master_resume }),
              ...(res.tailor_audit && { tailor_audit: res.tailor_audit }),
              ...(res.hr_email && { hr_email: res.hr_email }),
            }
          : j,
      );
      if (res.cost_summary) setCostNote(res.cost_summary);
      if (bundleFrom.current === "email") {
        // started from the Mail tab: stay there, everything filled and the new resume attached
        setTab("email");
        if (!late) toast("Resume and mail ready. Check the mail, then Send.");
        return;
      }
      if (res.tailored_resume) setReviewMode(true);
      setTab("resume");
      if (!late) {
        toast("Tailored resume & mail ready — review changes below");
      }
    },
    onError: fail,
  });
  const creating: DocKind | null = resumeTask.running ? "resume" : coverTask.running ? "cover" : emailTask.running ? "email" : null;
  const bundling = bundleTask.running;
  const title = job ? `${job.title} at ${job.company}` : "this job";

  /** Create one AI document (tailored resume, cover letter or HR mail) and open its tab. */
  async function createDoc(kind: DocKind) {
    const meta =
      kind === "resume"
        ? { coin: "resume" as CoinKind, action: "tailored resume", isRedo: !!job?.tailored_resume }
        : kind === "cover"
        ? { coin: "cover_letter" as CoinKind, action: "cover letter", isRedo: job?.cover_letter !== null && job?.cover_letter !== undefined }
        : { coin: "email" as CoinKind, action: "recruiter mail", isRedo: job?.hr_email !== null && job?.hr_email !== undefined };
    const ok = await confirmCoinAction({ kinds: [meta.coin], action: meta.action, isRedo: meta.isRedo, quick: kind === "email" });
    if (!ok) return;

    setError(null);
    setTab(kind);
    const href = `/jobs/${jobId}?tab=${kind}`;
    // the resume is tailored right here in the Resume tab: progress, then what changed before -> after
    if (kind === "resume") {
      resumeTask.run(() => api.createJobResume(jobId), {
        label: "tailored resume",
        doneMessage: `Your tailored resume for ${title} is ready`,
        href,
      });
    } else if (kind === "cover") {
      coverTask.run(() => api.createCoverLetter(jobId), {
        label: "cover letter",
        doneMessage: `Your cover letter for ${title} is ready`,
        href,
      });
    } else {
      emailTask.run(() => api.createHrEmail(jobId), {
        label: "recruiter mail",
        doneMessage: `Your mail for ${title} is ready`,
        href,
      });
    }
  }

  // The tailored resume changed after its match % (edits, a free reuse, a failed re-score): score it again.
  const [rescoring, setRescoring] = useState(false);
  async function rescoreTailored() {
    if (rescoring) return;
    const ok = await confirmCoinAction({ kinds: ["score"], action: "a new match score" });
    if (!ok) return;
    setRescoring(true);
    try {
      const fresh = await api.rescoreTailored(jobId);
      setJob((j) => (j ? { ...j, tailored_match: fresh.tailored_match ?? null, tailor_audit: fresh.tailor_audit ?? j.tailor_audit } : fresh));
      toast("Match score updated");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't score it right now", "error");
    } finally {
      setRescoring(false);
    }
  }

  async function refineResumeUpdates(updates: TailorConfirmations, saveToMaster: boolean): Promise<boolean> {
    if (!job?.tailored_resume) return false;
    const left = job.tailor_audit?.refinements_left ?? 3;
    if (left <= 0) {
      const ok = await confirmCoinAction({ kinds: ["resume_bullet"], action: "resume update" });
      if (!ok) return false;
    }
    setRefiningResume(true);
    setError(null);
    try {
      const res = await api.refineJobResume(jobId, { updates, save_to_master: saveToMaster });
      refreshMatch();
      setJob((j) =>
        j
          ? {
              ...j,
              tailored_resume: res.tailored_resume,
              ...(res.master_resume !== undefined && { master_resume: res.master_resume }),
              tailor_audit: {
                session_id: j.tailor_audit?.session_id ?? null,
                consumed: true,
                audit: j.tailor_audit?.audit ?? null,
                coverage: res.coverage ?? j.tailor_audit?.coverage ?? null,
                refinements_left: res.refinements_left ?? 0,
              },
            }
          : j,
      );
      if (res.cost_summary) setCostNote(res.cost_summary);
      toast(
        res.master_updated
          ? "Resume updated & added to Master Resume"
          : "Resume updated",
      );
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not update resume";
      setError(msg);
      toast(msg, "error");
      return false;
    } finally {
      setRefiningResume(false);
    }
  }

  async function saveDescription() {
    if (!job) return;
    const clean = descDraft.trim();
    if (clean.length < 80) {
      toast("Paste at least 80 characters of the job description.", "error");
      return;
    }
    setSavingDesc(true);
    try {
      const updated = await api.updateJobDescription(jobId, { description: clean });
      setJob(updated);
      setEditingDesc(false);
      toast("Job description updated — you can tailor against the full JD now");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update description", "error");
    } finally {
      setSavingDesc(false);
    }
  }

  /** One-click prepare: creates tailored resume and outreach email together when missing. */
  async function prepareBundle(from: "resume" | "email" = "resume") {
    if (!job) return;
    bundleFrom.current = from;
    const needResume = !job.tailored_resume;
    const needEmail = !job.hr_email;
    const kinds: CoinKind[] = [...(needResume ? (["resume"] as CoinKind[]) : []), ...(needEmail ? (["email"] as CoinKind[]) : [])];
    const action = needResume && needEmail ? "tailored resume + recruiter mail" : needResume ? "tailored resume" : "recruiter mail";
    const ok = await confirmCoinAction({ kinds, action });
    if (!ok) return;

    setError(null);
    bundleTask.run(
      async () => {
        const out: Bundle = {};
        if (needResume) {
          setBundleStage("resume");
          const r = await api.createJobResume(jobId);
          out.tailored_resume = r.tailored_resume;
          out.master_resume = r.master_resume;
          out.tailor_audit = {
            session_id: null,
            consumed: true,
            audit: null,
            coverage: r.coverage ?? null,
            refinements_left: r.refinements_left ?? 3,
          };
          out.cost_summary = r.cost_summary;
        }
        if (needEmail) {
          setBundleStage("email");
          const m = await api.createHrEmail(jobId);
          out.hr_email = m.hr_email;
          out.cost_summary = m.cost_summary;
        }
        return out;
      },
      {
        label: "resume and mail",
        doneMessage: `Your tailored resume and mail for ${title} are ready`,
        href: `/jobs/${jobId}?tab=${from}`,
      },
    );
  }

  async function changeStatus(status: JobStatus) {
    try {
      const updated = await api.setStatus(jobId, status);
      setJob((j) => (j ? { ...j, status: updated.status, status_at: updated.status_at } : j));
      toast(`Status changed to ${status}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  }

  async function addNote() {
    if (!job || !noteInput.trim()) return;
    setSavingNote(true);
    try {
      const updated = await api.setStatus(jobId, job.status, noteInput.trim());
      setJob((j) => (j ? { ...j, notes: updated.notes, status_at: updated.status_at } : j));
      setNoteInput("");
      toast("Note added");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to save note", "error");
    } finally {
      setSavingNote(false);
    }
  }

  async function copyKit() {
    if (!job?.kit) return;
    await navigator.clipboard.writeText(job.kit);
    toast("Copied to clipboard");
  }

  if (!job) {
    return error ? <ErrorBox message={error} /> : <JobDetailSkeleton />;
  }

  const posted = job.posted ? new Date(job.posted) : null;
  const totalSkills = job.matching.length + job.missing.length;
  // Once tailored, the match card describes the tailored resume by default (master one a tap away)
  const tm = job.tailored_resume ? job.tailored_match : null;
  const onTailored = !!tm && matchView === "tailored";
  const shown = onTailored
    ? { score: tm.score ?? job.score, matching: tm.matching, missing: tm.missing, reason: tm.reason || job.reason }
    : { score: job.score, matching: job.matching, missing: job.missing, reason: job.reason };

  const tag = "rounded-[6px] bg-[var(--mint)] px-[9px] py-[3px] text-[12.5px] font-semibold text-[var(--foreground)]";
  const kitRows = [
    { tab: "resume" as const, label: "Tailored resume", ready: !!job.tailored_resume, todo: "Tailor" },
    { tab: "cover" as const, label: "Cover letter", ready: !!job.cover_letter, todo: "Write" },
    { tab: "email" as const, label: "Recruiter email", ready: !!job.hr_email, todo: "Write" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Link href="/jobs" className="inline-flex w-fit items-center gap-1.5 text-[14px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]">
        ← Jobs
      </Link>

      {/* 2-column bento: left = hero + tabs, right = match + kit + trust. Below lg the columns dissolve
          (display: contents) so the order is hero, match, kit, tabs, the rest. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <div className="contents lg:col-span-8 lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          <div
            className="order-1 rounded-[22px] border border-[var(--line)] p-[18px] sm:px-6 sm:py-[22px] lg:order-none"
            style={{ background: "linear-gradient(140deg, var(--mint) 0%, var(--surface) 65%)" }}
          >
            <div className="flex items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--mint)] text-[17px] font-bold text-[var(--foreground)] sm:h-14 sm:w-14 sm:rounded-[16px] sm:text-[20px]">
                {(job.company || "?").trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] text-[var(--muted)]">
                  {job.company} ·{" "}
                  {job.source === "manual"
                    ? "Added by you"
                    : job.source === "curated"
                      ? "ApplyAlter curated"
                      : job.source === "alert"
                        ? "Job alert"
                        : job.source}
                </p>
                <h1 className="mt-[3px] text-[24px] leading-[1.12] text-[var(--ink)] sm:text-[32px]">{job.title}</h1>
              </div>
            </div>

            <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
              {job.location && <span className={tag}>{job.location}</span>}
              {job.salary && <span className={tag}>{job.salary}</span>}
              {posted && !isNaN(posted.getTime()) && (
                <span className={tag}>Posted {posted.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
              )}
              <TrustBadge job={job} full />
              <StatusSelect status={job.status} onChange={changeStatus} />
              <ShareTag job={job} />
            </div>

            <div className="mt-[18px] flex flex-wrap items-center gap-2.5">
              <a
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setApplyClicked(true)}
                className={`${buttonClass("primary", "md")} w-full justify-center sm:w-auto`}
              >
                {job.tailored_resume ? "Apply with tailored resume" : "Apply on site"}{" "}
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>
              {job.status === "shortlisted" ? (
                <Button variant="secondary" size="md" className="flex-1 justify-center sm:flex-none" onClick={() => changeStatus("new")} title="Remove from shortlist">
                  Saved <Check className="h-4 w-4" />
                </Button>
              ) : (
                <Button variant="secondary" size="md" className="flex-1 justify-center sm:flex-none" onClick={() => changeStatus("shortlisted")}>
                  Save
                </Button>
              )}
              {job.status !== "skipped" && (
                <Button variant="secondary" size="md" className="flex-1 justify-center sm:flex-none" onClick={() => changeStatus("skipped")}>
                  Not for me
                </Button>
              )}
            </div>

            {applyClicked && !["applied", "interview", "offer", "rejected"].includes(job.status) && (
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[13.5px]">
                <strong>Did you send the application?</strong>
                <span className="flex items-center gap-2.5">
                  <Button size="sm" onClick={() => setApplyClicked(false)}>
                    Not yet
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => (changeStatus("applied"), setApplyClicked(false))}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mark as applied
                  </Button>
                </span>
              </div>
            )}

            <SafeSection name="Still open check">
              <StillOpen job={job} />
            </SafeSection>
            {(job.trust?.level === "scam" || job.trust?.level === "ghost") && (
              <div
                className={`mt-4 flex items-start gap-3 rounded-[14px] px-4 py-3 text-sm ${
                  job.trust.level === "scam"
                    ? "bg-danger-soft text-danger ring-1 ring-danger/25"
                    : "bg-warning-soft text-warning ring-1 ring-warning/25"
                }`}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <b>{TRUST[job.trust.level].label}:</b>{" "}
                  {job.trust.reasons
                    .filter((r) => r.kind === job.trust.level)
                    .map((r) => r.text)
                    .join("; ")}
                  . {TRUST[job.trust.level].hint}
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="order-1 lg:order-none">
              <ErrorBox message={error} />
            </div>
          )}

          {/* Tabs card */}
          <div className="order-4 overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--surface)] lg:order-none">
          <div className="flex items-center justify-between gap-3 px-3.5 pt-3.5 sm:px-5 sm:pt-[18px]">
            {/* Grey segmented tabs (design .tabs-pill-wrap). Phones: every tab visible in one row of equal columns. */}
            <div className="grid w-full auto-cols-fr grid-flow-col gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px] sm:inline-flex sm:w-auto sm:flex-wrap">
              <TabButton active={tab === "overview"} onClick={() => setTab("overview")}>
                Overview
              </TabButton>
              <TabButton active={tab === "resume"} onClick={() => setTab("resume")}>
                Resume
                {job.tailored_resume && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" title="Ready" />}
              </TabButton>
              <TabButton active={tab === "email"} onClick={() => setTab("email")}>
                Outreach
                {job.hr_email && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" title="Ready" />}
              </TabButton>
              <TabButton active={tab === "cover"} onClick={() => setTab("cover")}>
                <span className="sm:hidden">Letter</span>
                <span className="hidden sm:inline">Cover letter</span>
                {job.cover_letter && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" title="Ready" />}
              </TabButton>
              <TabButton active={tab === "interview"} onClick={() => setTab("interview")}>
                <span className="sm:hidden">Interview</span>
                <span className="hidden sm:inline">Interview prep</span>
                {interviewPrepEnabled ? (
                  job.interview_prep && <span className="h-1.5 w-1.5 rounded-full bg-success" title="Saved" />
                ) : (
                  <span className="hidden rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted sm:inline">Soon</span>
                )}
              </TabButton>
              {/* Older jobs may still have an all-in-one "kit" from before it was split into the documents above. */}
              {job.kit && (
                <TabButton active={tab === "kit"} onClick={() => setTab("kit")}>
                  Old kit
                </TabButton>
              )}
            </div>
            {tab === "kit" && job.kit && (
              <div className="hidden gap-2 sm:flex">
                <Button size="sm" onClick={copyKit}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
              </div>
            )}
          </div>

          <div className="p-4 sm:px-[22px] sm:pt-5 sm:pb-6">
            {tab === "overview" ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3.5 rounded-[16px] border border-[var(--line)] bg-[var(--panel)] p-4">
                  <div>
                    {job.tailored_resume && job.hr_email ? (
                      <>
                        <h3 className="text-[14.5px] font-semibold">Application kit ready for this role</h3>
                        <p className="mt-[3px] text-[12.5px] text-[var(--muted)]">
                          Your tailored resume, recruiter outreach mail{job.cover_letter ? ", and cover letter are" : " are"} ready to review.
                        </p>
                      </>
                    ) : (
                      <>
                        <h3 className="text-[14.5px] font-semibold">Next: tailor your resume and reach out</h3>
                        <p className="mt-[3px] text-[12.5px] text-[var(--muted)]">
                          Rewrite your resume for this role&apos;s keywords, or find recruiters &amp; alumni to message.
                        </p>
                        <CoinHint />
                      </>
                    )}
                  </div>
                  {/* one main action; the alternatives as quiet links */}
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
                    {!job.tailored_resume || !job.hr_email ? (
                      <Button variant="primary" size="sm" loading={bundling} disabled={!!creating} onClick={() => prepareBundle()} className="w-full sm:w-auto">
                        Prepare resume + email
                      </Button>
                    ) : (
                      <Button variant="primary" size="sm" onClick={() => setTab("resume")} className="w-full sm:w-auto">
                        View tailored resume
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTab("email")}
                      className="text-[13px] font-semibold text-[var(--foreground)] hover:underline sm:text-right"
                    >
                      Find recruiters &amp; alumni to message →
                    </button>
                    <span className="flex justify-center gap-4 text-[13px] font-medium text-muted sm:justify-end">
                      {!job.tailored_resume && (
                        <button type="button" disabled={bundling || !!creating} onClick={() => createDoc("resume")} className="hover:text-foreground disabled:opacity-50">
                          Only the resume
                        </button>
                      )}
                      <button type="button" onClick={() => setTab("email")} className="hover:text-foreground">
                        Find who to contact
                      </button>
                    </span>
                  </div>
                </div>
                <LiveProgress
                  active={bundling}
                  title="Preparing your application bundle"
                  steps={
                    !job.tailored_resume && !job.hr_email
                      ? ["Tailoring resume to job keywords", "Writing recruiter outreach mail"]
                      : !job.tailored_resume
                        ? ["Reading job description", "Rewriting matching bullets", "Structuring tailored resume"]
                        : ["Reviewing role highlights", "Drafting recruiter subject & pitch", "Polishing outreach mail"]
                  }
                  currentStep={!job.tailored_resume && !job.hr_email ? (bundleStage === "email" ? 1 : 0) : undefined}
                />
                <div>
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h2 className="text-[17px] font-semibold">About the job</h2>
                    {!editingDesc && (
                      <button
                        type="button"
                        onClick={() => {
                          setDescDraft(job.description ?? "");
                          setEditingDesc(true);
                        }}
                        className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--foreground)] hover:underline"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                    )}
                  </div>
                  {editingDesc ? (
                    <div className="space-y-2.5 rounded-xl border border-border bg-surface-2/40 p-3">
                      <textarea
                        rows={10}
                        maxLength={20000}
                        value={descDraft}
                        onChange={(e) => setDescDraft(e.target.value)}
                        placeholder="Paste the complete job description here (requirements, skills, responsibilities)..."
                        className="focus-ring w-full rounded-lg border border-border bg-background p-3 text-sm leading-relaxed text-foreground"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted">{descDraft.trim().length} / 20,000 chars (min 80)</span>
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" disabled={savingDesc} onClick={() => setEditingDesc(false)}>
                            Cancel
                          </Button>
                          <Button size="sm" variant="primary" loading={savingDesc} onClick={saveDescription}>
                            Save description
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <ExpandableText text={job.description} />
                  )}
                </div>
              </div>
            ) : tab === "resume" ? (
              <SafeSection name="Tailored resume">
                {creating === "resume" || (bundling && bundleStage === "resume") ? (
                  <TailorRunning company={job.company ?? ""} />
                ) : job.tailored_resume ? (
                  <TailorResult
                    jobId={jobId}
                    resume={job.tailored_resume}
                    master={job.master_resume ?? null}
                    coverage={job.tailor_audit?.coverage ?? null}
                    issues={job.tailor_audit?.issues ?? []}
                    refinementsLeft={job.tailor_audit?.refinements_left ?? 3}
                    refining={refiningResume}
                    onSaved={(r, coverage) => {
                      setJob((j) =>
                        j ? { ...j, tailored_resume: r, tailor_audit: coverage && j.tailor_audit ? { ...j.tailor_audit, coverage } : j.tailor_audit } : j,
                      );
                      refreshMatch(); // an edit can add or drop a skill
                    }}
                    onRefine={(note) => refineResumeUpdates({ custom_notes: note }, false)}
                    onRerun={() => createDoc("resume")}
                    applyUrl={job.url}
                    onApply={() => {
                      setApplyClicked(true); // "Did you send the application?" waits in the header when they're back
                      window.scrollTo({ top: 0 });
                    }}
                  />
                ) : (
                <JobResumePanel
                  jobId={jobId}
                  resume={job.tailored_resume ?? null}
                  masterResume={job.master_resume ?? null}
                  auditState={job.tailor_audit ?? null}
                  reviewMode={reviewMode}
                  setReviewMode={setReviewMode}
                  creating={false}
                  refining={refiningResume}
                  onCreate={() => createDoc("resume")}
                  onRefine={refineResumeUpdates}
                  costNote={costNote}
                  onSaved={(r) => setJob((j) => (j ? { ...j, tailored_resume: r } : j))}
                />
                )}
              </SafeSection>
            ) : tab === "cover" ? (
              <SafeSection name="Cover letter">
                <CoverLetterPanel
                  jobId={jobId}
                  text={job.cover_letter ?? null}
                  creating={creating === "cover"}
                  onCreate={() => createDoc("cover")}
                  onSaved={(t) => setJob((j) => (j ? { ...j, cover_letter: t } : j))}
                />
              </SafeSection>
            ) : tab === "email" ? (
              (() => {
                // No address in the job post: finding the person comes first, then the message.
                const contactFirst = hiringEmails(job.description).length === 0;
                const compose = (
                  <div key="mail" id="mail-compose" className="scroll-mt-24">
                    <SectionTitle icon={<Mail className="h-4 w-4" />}>
                      {contactFirst ? "Step 2: Your message" : "Message to recruiter"}
                    </SectionTitle>
                    <SafeSection name="Recruiter email">
                    <MailPanel
                      jobId={jobId}
                      email={job.hr_email ?? null}
                      postEmails={hiringEmails(job.description)}
                      pickedTo={pickedTo}
                      company={job.company ?? ""}
                      hasTailored={!!job.tailored_resume}
                      hasCover={!!job.cover_letter}
                      onSent={(status, m) => setJob((j) => (j ? { ...j, status, hr_email: m } : j))}
                      creating={creating === "email"}
                      bundling={bundling}
                      onCreate={() => createDoc("email")}
                      onCreateBoth={() => prepareBundle("email")}
                      onMakeResume={() => createDoc("resume")}
                      onSaved={(m) => setJob((j) => (j ? { ...j, hr_email: m } : j))}
                    />
                  </SafeSection>
                  </div>
                );
                const contacts = (
                  <div key="who" id="who-to-contact" className="scroll-mt-24">
                    <SectionTitle>{contactFirst ? "Step 1: Who to contact" : "Who to contact & referrals"}</SectionTitle>
                    <SafeSection name="Recruiters">
                    <RecruiterCard
                      job={job}
                      onUseEmail={(email, name) => {
                        setPickedTo({ email, name, n: Date.now() });
                        document.getElementById("mail-compose")?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    />
                  </SafeSection>
                  </div>
                );
                return (
                  <div className="space-y-8">
                    <SafeSection name="Follow-up">
                      <JobFollowUp jobId={jobId} onSent={() => api.job(jobId).then(setJob).catch(() => {})} />
                    </SafeSection>
                    {contactFirst ? contacts : compose}
                    <div className="border-t border-border pt-6">{contactFirst ? compose : contacts}</div>
                  </div>
                );
              })()
            ) : tab === "interview" ? (
              <SafeSection name="Interview prep">
                <InterviewPrep
                  enabled={interviewPrepEnabled}
                  jobId={jobId}
                  initialPrep={job.interview_prep ?? null}
                  initialMockHistory={job.mock_history ?? []}
                  onPrepSaved={(p) => setJob((j) => (j ? { ...j, interview_prep: p } : j))}
                  onMockSaved={(m) => setJob((j) => (j ? { ...j, mock_history: m } : j))}
                />
              </SafeSection>
            ) : job.kit ? (
              <article className="prose-kit text-sm">
                <ReactMarkdown>{job.kit}</ReactMarkdown>
              </article>
            ) : (
              <p className="text-sm text-muted">Nothing here.</p>
            )}
          </div>
          </div>
        </div>

        {/* Right column */}
        <aside className="contents lg:col-span-4 lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          {/* Dark match card */}
          <div className="order-2 rounded-[22px] border border-[var(--on-deep-line)] bg-[var(--deep)] p-5 text-white lg:order-none dark:bg-[var(--deep-hover)]">
            <div className="flex items-center justify-between gap-2 text-[13px] text-[var(--on-deep-muted)]">
              {tm ? (
                /* Which resume this card judges. Tailored by default: that's the one being sent. */
                <div role="group" aria-label="Match for" className="inline-flex rounded-full bg-white/[0.08] p-[3px] text-[12px] font-semibold">
                  {(["tailored", "master"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={matchView === v}
                      onClick={() => setMatchView(v)}
                      className={`rounded-full px-2.5 py-1 transition ${matchView === v ? "bg-white text-[var(--deep)]" : "text-[var(--on-deep-muted)] hover:text-white"}`}
                    >
                      {v === "tailored" ? "Tailored resume" : "Master"}
                    </button>
                  ))}
                </div>
              ) : (
                <span>Match</span>
              )}
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1 rounded-full border border-[rgba(242,168,143,0.35)] bg-white/[0.08] px-2.5 py-1 text-[12px] font-semibold text-[var(--on-deep-faint)] transition hover:border-[var(--on-deep-accent)] hover:bg-white/[0.16] hover:text-white active:translate-y-px"
              >
                {job.score !== null && !onTailored ? `Why ${job.score}? · Full report ↗` : "Full report ↗"}
              </button>
            </div>
            {job.score !== null ? (
              <>
                <p className="mt-2 flex items-baseline gap-3">
                  <span className="text-[54px] leading-none font-light tracking-[-0.04em] tabular-nums">{shown.score}</span>
                  {onTailored && tm.score != null && tm.score !== job.score && (
                    <span className="text-[13px] text-[var(--on-deep-muted)]">
                      was <b className="tabular-nums">{job.score}</b> with master
                    </span>
                  )}
                </p>
                {onTailored && tm.stale && (
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--on-deep-muted)]">
                    <span>
                      {tm.score == null
                        ? "Score is from your master resume. Skills below are from the tailored one."
                        : "Score is from before your last changes."}
                    </span>
                    <button
                      type="button"
                      onClick={rescoreTailored}
                      disabled={rescoring}
                      className="font-semibold text-[var(--on-deep-accent)] underline underline-offset-2 disabled:opacity-60"
                    >
                      {rescoring ? "Checking…" : "Check the new score"}
                    </button>
                  </p>
                )}
                <div className="mt-3 border-t border-[var(--on-deep-line)] text-[14px]">
                  <div className="flex justify-between gap-2.5 border-b border-[var(--on-deep-line)] py-2.5">
                    <span>Skills</span>
                    <strong className="text-right text-[var(--on-deep-accent)]">
                      {totalSkills > 0 ? `${shown.matching.length} of ${totalSkills} matched` : `${job.skill_matches.length} matched`}
                    </strong>
                  </div>
                  <div className={`flex justify-between gap-2.5 py-2.5 ${job.salary ? "border-b border-[var(--on-deep-line)]" : ""}`}>
                    <span>Location</span>
                    <strong className="text-right text-[var(--on-deep-accent)]">{job.location || "Flexible"}</strong>
                  </div>
                  {job.salary && (
                    <div className="flex justify-between gap-2.5 py-2.5">
                      <span>Salary</span>
                      <strong className="text-right text-[var(--on-deep-accent)]">{job.salary}</strong>
                    </div>
                  )}
                </div>
                {shown.reason && <p className="mt-2.5 text-[13px] leading-normal text-[var(--on-deep-muted)] [&_a]:text-white"><LinkedText text={shown.reason} /></p>}
                {(shown.matching.length > 0 || shown.missing.length > 0) && (
                  <div className="mt-3.5 flex flex-col gap-2.5 border-t border-[var(--on-deep-line)] pt-3">
                    {shown.matching.length > 0 && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-bold tracking-[0.06em] text-[var(--on-deep-muted)] uppercase">You have</p>
                        <div className="flex flex-wrap gap-1.5">
                          {shown.matching.map((s) => (
                            <span key={s} className="rounded-full border border-[rgba(140,197,132,0.28)] bg-[rgba(140,197,132,0.16)] px-2 py-[3px] text-[11.5px] font-medium text-[#b7eab0]">
                              ✓ {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {shown.missing.length > 0 && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-bold tracking-[0.06em] text-[var(--on-deep-muted)] uppercase">Missing</p>
                        <div className="flex flex-wrap gap-1.5">
                          {shown.missing.map((s) => (
                            <span key={s} className="rounded-full border border-[rgba(240,138,122,0.28)] bg-[rgba(240,138,122,0.16)] px-2 py-[3px] text-[11.5px] font-medium text-[#fca5a5]">
                              ✕ {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="mt-3 [&_.text-muted]:text-[var(--on-deep-muted)]">
                <ScoreNow jobId={job.id} onScored={setJob} />
              </div>
            )}
          </div>

          {/* Application kit */}
          <div className="order-3 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 lg:order-none">
            <h2 className="mb-2.5 text-[17px] font-semibold">Application kit</h2>
            {kitRows.map((r, i) => (
              <button
                key={r.tab}
                type="button"
                onClick={() => setTab(r.tab)}
                className="grid w-full grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-[var(--line)] py-[11px] text-left text-[14px] last:border-b-0"
              >
                <span
                  className={`grid h-[22px] w-[22px] place-items-center rounded-full text-[12px] font-bold ${
                    r.ready ? "bg-success text-white" : "border-[1.5px] border-dashed border-[var(--border-strong)] text-[var(--muted)]"
                  }`}
                >
                  {r.ready ? "✓" : i + 1}
                </span>
                <span>{r.label}</span>
                <span className="text-[13px] font-semibold text-[var(--foreground)]">{r.ready ? "Ready" : r.todo}</span>
              </button>
            ))}
          </div>

          <details
            className="group order-5 rounded-[22px] border border-[var(--line)] bg-[var(--mint)] px-5 py-4 lg:order-none"
            open={job.trust?.level === "scam" || job.trust?.level === "ghost" || job.trust?.level === "caution"}
          >
            <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold">
              Is this hiring real?
              <ChevronDown className="h-4 w-4 text-muted transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3">
              <SafeSection name="Scam check"><TrustPanel job={job} onChange={setJob} /></SafeSection>
            </div>
          </details>

          <div className="order-5 lg:order-none">
            <SafeSection name="Applications sent" quiet>
              <ApplicationsSent jobId={job.id} status={job.status} />
            </SafeSection>
          </div>

          <div className="order-5 lg:order-none">
            <Card>
            <SectionTitle
              aside={
                job.status_at && (
                  <span className="text-xs text-muted">
                    {STATUS_LABEL[job.status]} since {new Date(job.status_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </span>
                )
              }
            >
              Notes
            </SectionTitle>
            <div>
              {job.notes?.trim() && (
                <div className="mb-3 max-h-32 space-y-1 overflow-y-auto rounded-xl bg-surface-2/80 p-2.5 text-xs leading-relaxed whitespace-pre-line text-body">
                  <LinkedText text={job.notes.trim()} />
                </div>
              )}
              <div className="flex gap-2">
                <input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addNote();
                    }
                  }}
                  placeholder="Add a note (referral, HR call...)"
                  title="Add a quick note (e.g. referral, HR call)"
                  maxLength={500}
                  className="focus-ring h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm sm:h-8 sm:text-xs"
                />
                <Button size="sm" variant="secondary" loading={savingNote} disabled={!noteInput.trim()} onClick={addNote}>
                  Save
                </Button>
              </div>
            </div>
            </Card>
          </div>
        </aside>
      </div>

      {reportOpen && <MatchReportDialog job={job} onClose={closeReport} onFixResume={() => setTab("resume")} />}
    </div>
  );
}

/* ------------------------------------------------------------------ cover letter + mail tabs */
function useAutosave<T>(save: (v: T) => Promise<void>) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = (v: T) => {
    setState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      save(v).then(() => setState("saved")).catch(() => setState("error"));
    }, 800);
  };
  const label = { idle: "", saving: "Saving...", saved: "All changes saved.", error: "Could not save, try again." }[state];
  return { queue, label };
}

function EmptyDoc({ icon, title, body, action, onCreate }: { icon: React.ReactNode; title: string; body: string; action: string; onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center py-10 text-center">
      <div className="gradient-accent mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg shadow-[color:var(--line)] [&_svg]:h-6 [&_svg]:w-6">
        {icon}
      </div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-muted">{body}</p>
      <Button variant="primary" size="lg" className="mt-6" onClick={onCreate}>
        {icon} {action}
      </Button>
    </div>
  );
}

function Writing({ what }: { what: string }) {
  const steps =
    what === "resume and mail"
      ? ["Matching your resume to the job", "Rewriting summary & bullets", "Writing the recruiter mail"]
      : what === "cover letter"
      ? ["Reviewing your resume highlights", "Matching points to the job description", "Drafting tailored cover letter"]
      : what === "mail"
        ? ["Identifying role hooks", "Writing clear subject & pitch", "Polishing recruiter message"]
        : ["Analyzing requirements", "Drafting tailored content", "Finalizing"];
  return (
    <div className="space-y-4 py-2">
      <LiveProgress active title={`AI is writing your ${what}`} steps={steps} intervalMs={3500} />
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ))}
    </div>
  );
}

const EDITOR = "focus-ring w-full rounded-xl border border-border bg-background p-4 text-sm leading-relaxed focus:border-accent";

function CoverLetterPanel({
  jobId,
  text,
  creating,
  onCreate,
  onSaved,
}: {
  jobId: number;
  text: string | null;
  creating: boolean;
  onCreate: () => void;
  onSaved: (t: string) => void;
}) {
  const [draft, setDraft] = useState(text ?? "");
  const toast = useToast();
  const { queue, label } = useAutosave<string>(async (t) => onSaved((await api.saveCoverLetter(jobId, t)).cover_letter));
  useEffect(() => setDraft(text ?? ""), [text]);

  if (creating) return <Writing what="cover letter" />;
  if (text === null)
    return (
      <EmptyDoc
        icon={<ScrollText />}
        title="A cover letter for this exact job"
        body="Written from your real experience, matched to what this company asks for. Edit it, copy it, or download a PDF."
        action="Create Cover Letter"
        onCreate={onCreate}
      />
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">Edit freely. {label}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCreate}>
            <RefreshCw className="h-3.5 w-3.5" /> Write again
          </Button>
          <Button size="sm" onClick={() => navigator.clipboard.writeText(draft).then(() => toast("Copied to clipboard"))}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
          <a href={`/print/cover-letter/${jobId}`} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
            <Download className="h-3.5 w-3.5" /> Download PDF
          </a>
        </div>
      </div>
      <textarea
        className={`${EDITOR} min-h-[420px]`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          queue(e.target.value);
        }}
      />
    </div>
  );
}

function MailPanel({
  jobId,
  email,
  creating,
  onCreate,
  onSaved,
  postEmails,
  pickedTo,
  company,
  hasTailored,
  hasCover,
  onSent,
  bundling,
  onCreateBoth,
  onMakeResume,
}: {
  jobId: number;
  email: HrEmail | null;
  bundling: boolean; // writing this job's resume and the mail together
  onCreateBoth: () => void;
  onMakeResume: () => void;
  postEmails: string[]; // hiring emails written in the job post
  pickedTo: { email: string; name: string; n: number } | null; // a verified email picked under "Who to contact"
  company: string;
  hasTailored: boolean;
  hasCover: boolean;
  creating: boolean;
  onCreate: () => void;
  onSaved: (m: HrEmail) => void;
  onSent: (status: JobStatus, mail: HrEmail) => void;
}) {
  const [draft, setDraft] = useState<HrEmail>(email ?? { subject: "", body: "" });
  const [to, setTo] = useState(postEmails[0] ?? "");
  // Which resume goes out: this job's own, else the closest one made for a similar job, else the main resume.
  // Stored as "tailored" | "master" | "none" | "v<jobId>" (a resume made for another job).
  const [resume, setResume] = useState<string>(hasTailored ? "tailored" : "master");
  const [versions, setVersions] = useState<ResumeVersionMatch[]>([]);
  const picked = useRef(false);
  const [withCover, setWithCover] = useState(false);
  const [mail, setMail] = useState<MailAccountInfo | null>(null);
  const [sending, setSending] = useState(false);
  const toast = useToast();
  const { queue, label } = useAutosave<HrEmail>(async (m) => onSaved((await api.saveHrEmail(jobId, m)).hr_email));
  useEffect(() => setDraft(email ?? { subject: "", body: "" }), [email]);
  // "Use in Mail" on a verified contact: address the mail to them, and greet them by first name
  useEffect(() => {
    if (!pickedTo) return;
    setTo(pickedTo.email);
    const first = pickedTo.name.trim().split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, "");
    const generic = /^(hi|hello|dear)(\s+(there|team|hiring team|recruiter|hiring manager|sir\/madam))?\s*,/i;
    if (first && generic.test(draft.body)) {
      const next = { ...draft, body: draft.body.replace(generic, `Hi ${first},`) };
      setDraft(next);
      queue(next);
    }
    toast(`To: ${pickedTo.email}`, "success");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new contact is picked
  }, [pickedTo]);
  useEffect(() => {
    if (hasTailored) {
      setResume((r) => (r === "master" || r.startsWith("v") ? "tailored" : r));
      return;
    }
    api
      .similarResumes(jobId)
      .then(({ items }) => {
        setVersions(items);
        // the best fit for this job post, unless the user already chose one
        if (items[0] && !picked.current) setResume(`v${items[0].job_id}`);
      })
      .catch(() => setVersions([]));
  }, [jobId, hasTailored]);
  useEffect(() => {
    api.mailAccount(jobId).then(setMail).catch(() => setMail(null));
    // Back from Google's connect screen: say how it went, then tidy the address bar
    const q = new URLSearchParams(window.location.search);
    if (q.get("mail") === "connected") toast(`Gmail connected: ${q.get("mail_email") ?? ""}. You can send now.`, "success");
    else if (q.get("mail_error")) toast(q.get("mail_error") ?? "Gmail wasn't connected.", "error");
    if (q.has("mail") || q.has("mail_error")) {
      ["mail", "mail_email", "mail_error"].forEach((k) => q.delete(k));
      window.history.replaceState(null, "", `${window.location.pathname}${q.toString() ? `?${q}` : ""}`);
    }
  }, [jobId, toast]);

  if (bundling) return <Writing what="resume and mail" />;
  if (creating) return <Writing what="mail" />;
  if (email === null)
    return hasTailored ? (
      <EmptyDoc
        icon={<Mail />}
        title="A short mail to the recruiter"
        body="Subject and message, ready to send with this job's resume attached, straight from your own Gmail."
        action={`Write Mail`}
        onCreate={onCreate}
      />
    ) : (
      <div>
        <EmptyDoc
          icon={<Mail />}
          title="Mail the recruiter with a resume made for this job"
          body="One click: AI makes your resume for this job and writes the mail. Everything is filled in and the resume is attached; you only press Send."
          action={`Write mail + resume`}
          onCreate={onCreateBoth}
        />
        <p className="-mt-4 text-center text-xs text-muted">
          or{" "}
          <button type="button" onClick={onCreate} className="underline hover:text-foreground">
            only write the mail
          </button>{" "}
          and attach a resume you already have
        </p>
      </div>
    );

  const update = (m: HrEmail) => {
    setDraft(m);
    queue(m);
  };
  const recipients = to
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const mailto = `mailto:${encodeURIComponent(recipients.join(","))}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  const account = mail?.account ?? null;
  const sent = mail?.sent ?? null;
  const ready = recipients.length > 0 && draft.subject.trim() !== "" && draft.body.trim() !== "";
  const version = resume.startsWith("v") ? versions.find((v) => `v${v.job_id}` === resume) : undefined;
  const attachLabel =
    resume === "tailored"
      ? `resume made for ${company || "this job"}`
      : version
        ? `resume made for ${version.title}`
        : resume === "master"
          ? "your main resume"
          : "";
  const files = [attachLabel, withCover && hasCover ? "cover letter" : ""].filter(Boolean);
  const limitReached = !!mail && mail.daily_limit > 0 && mail.sent_today >= mail.daily_limit;
  const sameAgain = !!sent && recipients.some((r) => sent.to.map((x) => x.toLowerCase()).includes(r.toLowerCase()));

  async function send() {
    if (!account || !ready || sending || limitReached) return;
    const when = sent
      ? new Date(sent.sent_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })
      : "";
    const ok = await swalConfirm({
      title: sameAgain ? `Send to ${recipients.join(", ")} again?` : `Send to ${recipients.join(", ")}?`,
      text: sameAgain
        ? `You already mailed them for this job on ${when}. A second mail to the same person can look like spam; if a week has passed, a short follow-up works better. Send anyway?`
        : `From ${account.email}${files.length ? `, with your ${files.join(" and ")} attached` : ", with nothing attached"}. The job moves to Applied.`,
      confirmText: sameAgain ? "Send anyway" : "Send mail",
      icon: sameAgain ? "warning" : "question",
    });
    if (!ok) return;
    setSending(true);
    try {
      const r = await api.sendHrEmail(jobId, {
        to: recipients,
        subject: draft.subject,
        body: draft.body,
        resume: version ? "version" : resume === "tailored" || resume === "none" ? resume : "master",
        from_job_id: version?.job_id,
        cover_letter: withCover && hasCover,
      });
      setMail((m) => (m ? { ...m, sent: r.sent, sent_today: m.sent_today + 1 } : m));
      onSent(r.status, r.hr_email);
      toast(`Sent to ${r.sent.to.join(", ")}`, "success");
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409) setMail((m) => (m ? { ...m, account: null } : m)); // connect again
      toast(err.message || "Couldn't send. Please try again.", "error");
    } finally {
      setSending(false);
    }
  }

  // Gmail told the user the mail didn't arrive: hide that address for everyone, so nobody mails it again
  async function reportBounce() {
    if (!sent) return;
    const ok = await swalConfirm({
      title: "Did the mail bounce?",
      text: `If Gmail said it couldn't deliver to ${sent.to.join(", ")}, we'll stop showing that address to everyone. Then reach them on LinkedIn instead.`,
      confirmText: "Yes, it bounced",
      icon: "question",
    });
    if (!ok) return;
    try {
      await api.reportBounced(sent.to);
      toast("Thanks. That address won't be suggested again.", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save that. Please try again.", "error");
    }
  }

  async function disconnect() {
    const ok = await swalConfirm({
      title: "Disconnect Gmail?",
      text: "ApplyAlter won't be able to send mail for you until you connect again.",
      confirmText: "Disconnect",
    });
    if (!ok) return;
    await api.disconnectMail().catch(() => null);
    setMail((m) => (m ? { ...m, account: null } : m));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">Edit freely. {label}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCreate}>
            <RefreshCw className="h-3.5 w-3.5" /> Write again
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigator.clipboard.writeText(`Subject: ${draft.subject}

${draft.body}`).then(() => toast("Copied to clipboard"))}
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
        </div>
      </div>

      {sent && (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--line)] bg-success/10 px-3 py-2.5 text-[13px]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          <p>
            Sent to <span className="font-medium">{sent.to.join(", ")}</span> on{" "}
            {new Date(sent.sent_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
            {sent.attachments.length > 0 && <span className="text-muted"> · {sent.attachments.join(", ")}</span>}
            {" · "}
            <button type="button" onClick={reportBounce} className="text-muted underline hover:text-foreground">
              Bounced?
            </button>
          </p>
        </div>
      )}

      <div>
        <input
          className={`${EDITOR} h-11 py-0`}
          type="text"
          inputMode="email"
          placeholder="To: recruiter's email"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        {postEmails.length > 1 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted">In the job post:</span>
            {postEmails.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setTo((v) => (recipients.includes(x) ? v : [...recipients, x].join(", ")))}
                className="rounded-full border border-border px-2 py-0.5 hover:bg-surface-2"
              >
                + {x}
              </button>
            ))}
          </div>
        )}
        {recipients.length === 0 && (
          <p className="mt-1.5 text-xs text-muted">
            No email in the job post.{" "}
            <button
              type="button"
              onClick={() => document.getElementById("who-to-contact")?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="font-medium text-foreground underline"
            >
              Find a verified email under &quot;Who to contact&quot;
            </button>
            , or reach them on LinkedIn with a note.
          </p>
        )}
      </div>
      <input
        className={`${EDITOR} h-11 py-0 font-medium`}
        placeholder="Subject"
        value={draft.subject}
        onChange={(e) => update({ ...draft, subject: e.target.value })}
      />
      <textarea className={`${EDITOR} min-h-[260px]`} value={draft.body} onChange={(e) => update({ ...draft, body: e.target.value })} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        <span className="text-muted">Attach:</span>
        <select
          value={resume}
          onChange={(e) => {
            picked.current = true;
            setResume(e.target.value);
          }}
          className="h-9 rounded-lg border border-border bg-surface px-2"
          aria-label="Resume to attach"
        >
          {hasTailored && <option value="tailored">Resume made for {company || "this job"} (PDF)</option>}
          {!hasTailored &&
            versions.map((v) => (
              <option key={v.job_id} value={`v${v.job_id}`}>
                Made for {v.title}
                {v.company ? ` at ${v.company}` : ""} · {v.match}% fit (PDF)
              </option>
            ))}
          <option value="master">My main resume (PDF)</option>
          <option value="none">No resume</option>
        </select>
        {!hasTailored && (
          <span className="w-full text-xs text-muted">
            {version
              ? `Closest resume you made before: it fits this job ${version.match}%.`
              : "Not tailored for this job yet."}{" "}
            <button type="button" onClick={onMakeResume} className="underline hover:text-foreground">
              Make a resume for this job
            </button>{" "}
            for the best fit.
          </span>
        )}
        {hasCover && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={withCover} onChange={(e) => setWithCover(e.target.checked)} /> Cover letter (PDF)
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {account ? (
          <>
            <Button variant="primary" onClick={send} disabled={!ready || sending || limitReached}>
              <Send className="h-4 w-4" /> {sending ? "Sending..." : sent ? "Send again" : "Send mail"}
            </Button>
            <p className="text-xs text-muted">
              From <Url text={account.email} />
              {mail && mail.daily_limit > 0 && (
                <span className={limitReached ? "font-medium text-warning" : ""}>
                  {" "}
                  · {mail.sent_today} of {mail.daily_limit} sent today
                </span>
              )}{" "}
              ·{" "}
              <button type="button" onClick={disconnect} className="underline hover:text-foreground">
                Disconnect
              </button>
            </p>
            {limitReached && (
              <p className="w-full text-xs text-muted">
                Today&apos;s limit is reached (it keeps your Gmail safe from spam flags). Send more tomorrow, or use{" "}
                <a href={mailto} className="underline hover:text-foreground">
                  your email app
                </a>
                .
              </p>
            )}
            {!ready && (
              <p className="w-full text-xs text-muted">
                {recipients.length === 0 ? "Add who to send it to." : "Add a subject and a message."}
              </p>
            )}
          </>
        ) : mail?.available ? (
          <>
            <a href={api.mailConnectUrl(`/jobs/${jobId}?tab=email`)} className={buttonClass("primary", "md")}>
              <Mail className="h-4 w-4" /> Connect Gmail to send
            </a>
            <a href={mailto} className={buttonClass("secondary", "md")}>
              Open in email app
            </a>
            <p className="w-full text-xs text-muted">
              One-time step. ApplyAlter can only send mail you choose to send; it can&apos;t read your inbox.
            </p>
          </>
        ) : (
          <>
            <a href={mailto} className={buttonClass("primary", "md")}>
              <Mail className="h-4 w-4" /> Open in email app
            </a>
            <p className="text-xs text-muted">Attach your Job Resume PDF before sending.</p>
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tailored resume tab */
function JobResumePanel({
  jobId,
  resume,
  masterResume,
  auditState,
  reviewMode,
  setReviewMode,
  creating,
  refining,
  onCreate,
  onRefine,
  costNote,
  onSaved,
}: {
  jobId: number;
  resume: TailoredResume | null;
  masterResume: TailoredResume | null;
  auditState: Job["tailor_audit"];
  reviewMode: boolean;
  setReviewMode: (v: boolean) => void;
  creating: boolean;
  refining: boolean;
  onCreate: () => void;
  onRefine: (updates: TailorConfirmations, saveToMaster: boolean) => void;
  costNote: string | null;
  onSaved: (r: TailoredResume) => void;
}) {
  const [draft, setDraft] = useState<TailoredResume | null>(resume);
  const [template, setTemplate] = useState<ResumeTemplate>("classic");
  const [fullPreview, setFullPreview] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [inlineEdit, setInlineEdit] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setDraft(resume), [resume]);

  function change(r: TailoredResume) {
    setDraft(r);
    setSaving("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        onSaved((await api.saveJobResume(jobId, r)).tailored_resume);
        setSaving("saved");
      } catch {
        setSaving("error");
      }
    }, 700);
  }

  if (creating) {
    return (
      <div className="space-y-4 py-2">
        <LiveProgress
          active
          title="Tailoring your resume to this job"
          steps={[
            "Reading job requirements & keywords",
            "Aligning your matching experience",
            "Rewriting summary & impact bullets",
            "Formatting ATS-ready resume",
          ]}
          intervalMs={4000}
        />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
          </div>
        ))}
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="flex flex-col items-center py-10 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-foreground">
          <FilePenLine className="h-6 w-6" />
        </div>
        <h3 className="text-[15px] font-semibold">A complete resume made for this job</h3>
        <p className="mt-1.5 max-w-md text-sm text-muted">
          AI rewrites your whole resume around this job&apos;s skills: summary, skills order, and every bullet point.
          It only uses facts from your resume. You can edit anything, then download a PDF.
        </p>
        <Button variant="primary" className="mt-6" onClick={onCreate}>
          <FilePenLine className="h-4 w-4" /> Create resume for this job
        </Button>
      </div>
    );
  }

  const n = draft.notes;
  const previewEditUrl = `/print/resume/${jobId}?template=${template}&mode=edit`;
  const pdfUrl = `/print/resume/${jobId}?template=${template}`;
  const tplLabel = RESUME_TEMPLATES.find((t) => t.id === template)?.name ?? "Classic ATS";

  const saveNote =
    saving === "saving" ? "Saving..." : saving === "saved" ? "All changes saved" : saving === "error" ? "Couldn't save. Try again." : "Click any text to edit it";

  const saveLabel =
    saving === "saving" ? "Saving..." : saving === "saved" ? "Saved" : saving === "error" ? "Save failed" : "Auto-saved";

  if (reviewMode) {
    return (
      <div className="space-y-4">
        <TailorReviewDiffPanel
          draft={draft}
          master={masterResume}
          auditState={auditState}
          savingLabel={saveLabel}
          refining={refining}
          onChange={change}
          onConfirmAndView={() => setReviewMode(false)}
          onRefine={onRefine}
        />
        {costNote && <p className="text-xs text-muted">{costNote}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* one toolbar: the template, review/edit updates, and the one main action */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
          <span className="hidden sm:inline">Template</span>
          <Select
            value={template}
            onChange={(e) => setTemplate(e.target.value as ResumeTemplate)}
            aria-label="Resume template"
            className="focus-ring h-10 min-w-0 rounded-lg border border-border bg-surface px-2.5 text-sm font-medium text-foreground sm:h-8"
          >
            {RESUME_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </label>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setReviewMode(true)}>
            <Sparkles className="h-3.5 w-3.5" /> Before / After
          </Button>
          {!inlineEdit && (
            <Button size="sm" variant="ghost" onClick={() => setInlineEdit(true)} className="hidden sm:inline-flex">
              <Pencil className="h-3.5 w-3.5" /> Edit page
            </Button>
          )}
          <a
            href={previewEditUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("ghost", "sm", "hidden sm:inline-flex")}
            title="Open resume in a new tab"
          >
            <ExternalLink className="h-3.5 w-3.5" /> New tab
          </a>
          <Button size="sm" variant="ghost" onClick={onCreate} title="Create it again (uses sparks)" aria-label="Create again" className="w-10 !px-0 sm:w-auto sm:!px-3">
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Create again</span>
          </Button>
          <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
            <Download className="h-3.5 w-3.5" /> Download PDF
          </a>
        </span>
      </div>

      {inlineEdit ? (
        <div className="space-y-3">
          <div className="sticky top-14 z-10 flex items-center gap-3 rounded-xl border border-border bg-surface/95 px-3 py-2 backdrop-blur lg:top-2">
            <span className={`min-w-0 flex-1 truncate text-[13px] ${saving === "error" ? "text-danger" : "text-muted"}`}>{saveNote}</span>
            <a href={previewEditUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost", "sm", "w-10 !px-0 sm:w-auto sm:!px-3")} title="Open in new tab">
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New tab</span>
            </a>
            <Button size="sm" variant="primary" onClick={() => setInlineEdit(false)}>
              <Check className="h-3.5 w-3.5" /> Done
            </Button>
          </div>
          <ResumeAddControls resume={draft} onChange={change} compact />
          <div className="overflow-x-auto rounded-xl border border-border bg-surface-2 p-3 sm:p-6">
            <div className="shadow-md">
              <ResumeDocument resume={draft} onChange={change} template={template} />
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile: compact preview card that opens the popup modal */}
          <button
            type="button"
            onClick={() => setFullPreview(true)}
            title={`Preview · ${tplLabel}`}
            aria-label={`Preview the resume (${tplLabel})`}
            className="focus-ring group relative mx-auto block w-full max-w-[360px] overflow-hidden rounded-lg bg-white text-left shadow-[var(--shadow-lg)] ring-1 ring-border transition hover:-translate-y-0.5 sm:hidden"
          >
            <ScaledA4Preview resume={draft} template={template} className="pointer-events-none w-full !overflow-hidden !rounded-none !shadow-none !ring-0" />
            <span className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white shadow-md transition group-hover:bg-black/85">
              <Eye className="h-4 w-4" />
            </span>
          </button>

          {/* Desktop: readable centered preview; clicking opens normally in a new tab (no popup modal) */}
          <div className="hidden rounded-xl border border-border bg-surface-2 p-5 sm:block">
            <a
              href={previewEditUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open ${tplLabel} in a new tab`}
              aria-label={`Open ${tplLabel} resume in a new tab`}
              className="focus-ring group relative mx-auto block w-full max-w-[660px] overflow-hidden rounded-lg bg-white shadow-[var(--shadow-lg)] ring-1 ring-border transition hover:-translate-y-0.5"
            >
              <ScaledA4Preview resume={draft} template={template} className="pointer-events-none w-full !overflow-hidden !rounded-none !shadow-none !ring-0" />
              <span className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white opacity-90 shadow-md backdrop-blur-xs transition group-hover:bg-black group-hover:opacity-100">
                <ExternalLink className="h-3.5 w-3.5" />
                Open in new tab
              </span>
            </a>
          </div>
        </>
      )}

      {fullPreview && (
        <ResumePreviewDialog
          onClose={() => setFullPreview(false)}
          onEdit={() => (setFullPreview(false), setInlineEdit(true))}
          title={`${draft.name || "Resume"} · ${tplLabel}`}
          newTabHref={previewEditUrl}
        >
          <ScaledA4Preview resume={draft} template={template} className="h-full max-h-full" />
        </ResumePreviewDialog>
      )}

      {!inlineEdit && (n.keywords_used.length > 0 || n.not_claimed.length > 0 || n.changes) && (
        <div className="overflow-hidden rounded-xl border border-border bg-surface-2/70 text-sm">
          <button
            type="button"
            onClick={() => setNotesOpen((v) => !v)}
            aria-expanded={notesOpen}
            className="focus-ring flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-surface-2"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">What changed &amp; keywords</span>
                {auditState?.coverage && auditState.coverage.before_pct !== null && auditState.coverage.after_pct !== null && (
                  <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                    JD match: {auditState.coverage.before_pct}% → {auditState.coverage.after_pct}%
                  </span>
                )}
                {n.keywords_used.length > 0 && (
                  <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">
                    {n.keywords_used.length} used
                  </span>
                )}
                {n.not_claimed.length > 0 && (
                  <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium text-danger">
                    {n.not_claimed.length} missing
                  </span>
                )}
              </div>
              {!notesOpen && n.changes && (
                <p className="mt-1 truncate text-xs text-muted">{n.changes}</p>
              )}
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted transition-transform ${notesOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>

          {notesOpen && (
            <div className="space-y-4 border-t border-border p-4">
              {n.changes && <p className="leading-relaxed text-muted">{n.changes}</p>}
              {n.keywords_used.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted">Job keywords used</p>
                  <div className="flex flex-wrap gap-1.5">
                    {n.keywords_used.map((k) => (
                      <Chip key={k} tone="good">
                        {k}
                      </Chip>
                    ))}
                  </div>
                </div>
              )}
              {n.not_claimed.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted">The job asks, your resume doesn&apos;t show</p>
                  <div className="flex flex-wrap gap-1.5">
                    {n.not_claimed.map((k) => (
                      <Chip key={k} tone="bad">
                        {k}
                      </Chip>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-muted">Not added, so your resume stays honest. Add them only if they&apos;re true.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {costNote && <p className="text-xs text-muted">{costNote}</p>}
    </div>
  );
}

/** The tailored resume at reading size, over the page (Esc or the backdrop closes it). */
function ResumePreviewDialog({
  title,
  newTabHref,
  onClose,
  onEdit,
  children,
}: {
  title: string;
  newTabHref: string;
  onClose: () => void;
  onEdit?: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <Portal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:hidden"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} preview`}
      >
        <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
        <div className="relative flex h-full w-full max-w-[860px] flex-col overflow-hidden rounded-[22px] border border-border bg-surface shadow-[var(--shadow-lg)] sm:h-[92vh]">
          <header className="flex shrink-0 items-center gap-1.5 border-b border-border py-2.5 pr-2 pl-4">
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
            {onEdit && (
              <Button size="sm" variant="secondary" onClick={onEdit}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            )}
            <a
              href={newTabHref}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("ghost", "sm", "w-10 !px-0 sm:w-auto sm:!px-3")}
              title="Open in new tab"
              aria-label="Open in new tab"
            >
              <ExternalLink className="h-4 w-4" />
              <span className="hidden sm:inline">New tab</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="focus-ring flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </header>
          <div className="min-h-0 flex-1 bg-surface-2 p-2 sm:p-6">{children}</div>
        </div>
      </div>
    </Portal>
  );
}

/** The application's stage, shown as the hero's "Status: …" tag; it is a select, so Interview / Offer / Rejected
    can be set here (its colour shows where it stands). */
function StatusSelect({ status, onChange }: { status: JobStatus; onChange: (s: JobStatus) => void }) {
  const tone: Partial<Record<JobStatus, string>> = {
    applied: "bg-info-soft text-info",
    interview: "bg-warning-soft text-warning",
    offer: "bg-success-soft text-success",
    rejected: "bg-danger-soft text-danger",
  };
  return (
    <span className="relative inline-flex">
      <Select
        value={status}
        onChange={(e) => onChange(e.target.value as JobStatus)}
        aria-label="Application status"
        className={`focus-ring cursor-pointer rounded-[6px] border-0 py-[3px] pr-2 pl-[9px] text-[12.5px] font-semibold [&_svg]:h-3.5 [&_svg]:w-3.5 ${
          tone[status] ?? "bg-[var(--mint)] text-[var(--foreground)]"
        }`}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s} className="bg-surface text-foreground">
            {`Status: ${STATUS_LABEL[s]}`}
          </option>
        ))}
      </Select>
    </span>
  );
}

function Meta({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 [&_svg]:h-4 [&_svg]:w-4">
      {icon}
      {children}
    </span>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] px-1 py-2 text-[11.5px] whitespace-nowrap transition-colors sm:px-3 sm:py-[7px] sm:text-[13px] ${
        active
          ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
          : "font-medium text-[var(--muted)] hover:text-[var(--foreground)]"
      }`}
    >
      {children}
    </button>
  );
}

/* What the AI documents for this job cost, and the user's balance (backend agent/coins.py). */
function CoinHint() {
  const [c, setC] = useState<CoinSummary | null>(null);
  useEffect(() => {
    const load = () => api.stats().then((s) => setC(s.coins)).catch(() => {});
    load();
    window.addEventListener(COINS_EVENT, load);
    return () => window.removeEventListener(COINS_EVENT, load);
  }, []);
  if (!c || c.admin) return null;
  const r = c.rates;
  const low = c.balance < r.resume + r.cover_letter + r.email;
  return (
    <p className="mt-2 text-xs text-body">
      Tailored resume {r.resume} · cover letter {r.cover_letter} · email {r.email} sparks. You have{" "}
      <b>{c.balance.toLocaleString("en-IN")}</b>.{" "}
      {low && (
        <Link href="/account#coins" className="font-medium underline">
          Get more sparks
        </Link>
      )}
    </p>
  );
}

function ScoreNow({ jobId, onScored }: { jobId: number; onScored: (j: Job) => void }) {
  const [why, setWhy] = useState<string | null>(null);
  const toast = useToast();
  const task = useTask<Job>(`job:${jobId}:score`, {
    onDone: (j, late) => {
      onScored(j);
      if (!late) toast("Scored");
    },
    onError: (message, status) => {
      if (status !== 402) setWhy(message);
    },
  });
  const busy = task.running;

  async function score() {
    const ok = await confirmCoinAction({ kinds: ["score"], action: "AI match score" });
    if (!ok) return;
    setWhy(null);
    task.run(() => api.scoreJob(jobId), {
      label: "AI match score",
      doneMessage: "Your AI match score is ready",
      href: `/jobs/${jobId}`,
    });
  }

  return (
    <div className="mt-2 space-y-2.5">
      <p className="text-sm text-muted">Not scored yet. Uses 1 of today&apos;s AI scores; the score stays saved.</p>
      <Button variant="secondary" size="sm" loading={busy} onClick={score}>
        Check AI match score
      </Button>
      <LiveProgress
        active={busy}
        compact
        title="Scoring match"
        steps={[
          "Reading job requirements",
          "Comparing your resume skills",
          "Generating fit explanation",
        ]}
        intervalMs={1800}
      />
      {why && <p className="text-xs text-muted">{why}</p>}
    </div>
  );
}

/* "Is it still open?": checked when the page opens (the backend does it at most once a day per job). */
function StillOpen({ job }: { job: Job }) {
  const [live, setLive] = useState<LiveCheck>({
    state: job.live_state ?? null,
    reason: job.live_reason ?? null,
    checked_at: job.live_checked_at ?? null,
  });
  const [busy, setBusy] = useState(false);
  const active = !["rejected", "offer", "skipped"].includes(job.status);

  useEffect(() => {
    if (!active || !job.url) return;
    api.checkOpen(job.id).then(setLive).catch(() => {});
  }, [job.id, job.url, active]);

  async function recheck() {
    setBusy(true);
    try {
      setLive(await api.checkOpen(job.id, true));
    } catch {
      /* keep the last result */
    } finally {
      setBusy(false);
    }
  }

  if (!active || !job.url || !live.state) return null;
  const when = live.checked_at ? new Date(live.checked_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
  const again = (
    <button onClick={recheck} disabled={busy} className="font-medium underline disabled:opacity-50">
      {busy ? "Checking..." : "Check again"}
    </button>
  );

  if (live.state === "closed") {
    return (
      <div className="mt-5 flex items-start gap-3 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning ring-1 ring-warning/25">
        <CircleSlash className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <b>This job looks closed.</b> {live.reason} Open the link to confirm before spending time on it. {again}
        </div>
      </div>
    );
  }
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-2 text-xs text-muted">
      {live.state === "open" ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-success" />
      ) : (
        <CircleHelp className="h-3.5 w-3.5" />
      )}
      <span>
        {live.state === "open" ? "Still open" : "Couldn't check if it's still open"}
        {when && ` (checked ${when})`}. {live.state === "unknown" && live.reason}
      </span>
      {again}
    </p>
  );
}

/* Forms the extension filled for this job: which resume went in (the exact PDF stays downloadable), where, and
   whether it was submitted. Hidden until the first one. */
function ApplicationsSent({ jobId, status }: { jobId: number; status: JobStatus }) {
  const [rows, setRows] = useState<ApplicationRecord[] | null>(null);
  useEffect(() => {
    api
      .applications(jobId)
      .then(setRows)
      .catch(() => setRows([]));
  }, [jobId, status]); // status changes when the extension marks it applied
  if (!rows || rows.length === 0) return null;
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <Card>
      <SectionTitle icon={<FileText className="h-4 w-4" />}>What you sent</SectionTitle>
      <ul className="space-y-3">
        {rows.slice(0, 5).map((r) => (
          <li key={r.id} className="rounded-xl border border-border p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <b>{r.resume_kind === "tailored" ? "Tailored resume" : "Main resume"}</b>
              <span className={`text-xs ${r.submitted_at ? "font-semibold" : "text-muted"}`}>{r.submitted_at ? "Submitted" : "Filled, not submitted"}</span>
            </div>
            <p className="mt-1 text-xs text-muted">
              {r.ats && r.ats !== "Unknown" ? r.ats : r.site || "Application form"} · {when(r.submitted_at || r.filled_at)} · {r.fields_filled} detail{r.fields_filled === 1 ? "" : "s"}
              {r.from_memory ? ` · ${r.from_memory} saved answer${r.from_memory === 1 ? "" : "s"}` : ""}
              {r.by_ai ? ` · ${r.by_ai} AI answer${r.by_ai === 1 ? "" : "s"}` : ""}
              {r.resume_attached ? "" : " · resume not attached"}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              <a
                href={`/api/jobs/${jobId}/applications/${r.id}/file`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium underline"
              >
                <Download className="h-3.5 w-3.5" /> {r.file_name}
              </a>
              {r.has_cover_letter && (
                <a
                  href={`/api/jobs/${jobId}/applications/${r.id}/cover-letter`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium underline"
                >
                  <Download className="h-3.5 w-3.5" /> Cover letter{r.cover_letter_attached ? "" : " (not attached)"}
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">Filled by the ApplyAlter extension. The file is exactly what went into the form.</p>
    </Card>
  );
}
