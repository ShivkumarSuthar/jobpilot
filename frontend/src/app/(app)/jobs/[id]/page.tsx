"use client";

import {
  AlertTriangle,
  ArrowLeft,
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
  FilePenLine,
  FileText,
  Mail,
  MessagesSquare,
  Pencil,
  ScrollText,
  Globe,
  MapPin,
  RefreshCw,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { RESUME_TEMPLATES, ResumeAddControls, ResumeDocument, ScaledA4Preview, type ResumeTemplate } from "@/components/ResumeDocument";
import { useToast } from "@/components/Toast";
import { InterviewPrep } from "@/components/InterviewPrep";
import { hiringEmails, RecruiterCard } from "@/components/RecruiterCard";
import { TRUST, TrustBadge, TrustPanel } from "@/components/Trust";
import {
  Button,
  buttonClass,
  Card,
  Chip,
  CompanyAvatar,
  ErrorBox,
  ScoreRing,
  SectionTitle,
  Skeleton,
} from "@/components/ui";
import { api, COINS_EVENT } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import { STATUSES, type ApplicationRecord, type CoinKind, type HrEmail, type Job, type JobStatus, type CoinSummary, type LiveCheck, type TailoredResume } from "@/lib/types";
import { LiveProgress } from "@/components/LiveProgress";
import { useUser } from "@/components/Nav";
import { SafeSection } from "@/components/SafeSection";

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
  const toast = useToast();
  const user = useUser();
  const interviewPrepEnabled = Boolean(user?.interview_prep_enabled);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    api
      .job(jobId)
      .then((j) => {
        setJob(j);
        if (requested === "interview" || requested === "cover" || requested === "email") setTab(requested);
        else if (requested === "resume" || j.tailored_resume) setTab("resume");
      })
      .catch((e) => setError(e.message));
  }, [jobId]);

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
  const resumeTask = useTask<{ tailored_resume: TailoredResume; cost_summary: string }>(`job:${jobId}:resume`, {
    onDone: (res, late) => {
      setJob((j) => (j ? { ...j, tailored_resume: res.tailored_resume } : j));
      setCostNote(res.cost_summary);
      if (!late) toast("Your resume is tailored to this job");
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
  type Bundle = { tailored_resume?: TailoredResume; hr_email?: HrEmail; cost_summary?: string };
  const bundleTask = useTask<Bundle>(`job:${jobId}:bundle`, {
    onDone: (res, late) => {
      setJob((j) => (j ? { ...j, ...(res.tailored_resume && { tailored_resume: res.tailored_resume }), ...(res.hr_email && { hr_email: res.hr_email }) } : j));
      if (res.cost_summary) setCostNote(res.cost_summary);
      setTab("resume");
      if (!late) toast("Tailored resume and outreach mail are ready");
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
    const ok = await confirmCoinAction({ kinds: [meta.coin], action: meta.action, isRedo: meta.isRedo });
    if (!ok) return;

    setError(null);
    setTab(kind);
    const href = `/jobs/${jobId}?tab=${kind}`;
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

  /** One-click prepare: creates tailored resume and outreach email together when missing. */
  async function prepareBundle() {
    if (!job) return;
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
        href: `/jobs/${jobId}?tab=resume`,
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
    return error ? <ErrorBox message={error} /> : <DetailSkeleton />;
  }

  const posted = job.posted ? new Date(job.posted) : null;

  return (
    <div className="space-y-6">
      <Link href="/jobs" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to jobs
      </Link>

      {/* header */}
      <Card>
        {/* side by side only when there is room (lg); on tablets the buttons squeezed the title into a narrow strip */}
        <div className="flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:items-start xl:flex-nowrap">
          <CompanyAvatar name={job.company} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{job.title}</h1>
            <p className="mt-1 text-[15px] text-muted">{job.company}</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
              <Meta icon={<MapPin />}>{job.location || "Location n/a"}</Meta>
              {job.salary && <Meta icon={<Wallet />}>{job.salary}</Meta>}
              {posted && !isNaN(posted.getTime()) && <Meta icon={<Calendar />}>Posted {posted.toLocaleDateString()}</Meta>}
              <Meta icon={<Globe />}>{job.source === "manual"
                  ? "Added by you"
                  : job.source === "curated"
                    ? "Posted by the ApplyAlter team"
                    : job.source === "alert"
                      ? "From your job-alert email"
                      : `via ${job.source}`}</Meta>
              <TrustBadge job={job} full />
            </div>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center xl:w-auto [&>*:only-child]:col-span-2">
            {job.status !== "applied" && (
              <Button variant="secondary" size="lg" onClick={() => changeStatus("applied")}>
                <CheckCircle2 className="h-4 w-4" /> Mark applied
              </Button>
            )}
            <a href={job.url} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "lg", "px-3 sm:px-6")}>
              Apply now <ArrowUpRight className="h-4 w-4" />
            </a>
          </div>
        </div>
        <SafeSection name="Still open check"><StillOpen job={job} /></SafeSection>
        {(job.trust?.level === "scam" || job.trust?.level === "ghost") && (
          <div
            className={`mt-5 flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${
              job.trust.level === "scam" ? "bg-foreground text-background" : "border-2 border-dashed border-foreground"
            }`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <b>{TRUST[job.trust.level].label}:</b> {job.trust.reasons.filter((r) => r.kind === job.trust.level).map((r) => r.text).join("; ")}.{" "}
              {TRUST[job.trust.level].hint}
            </div>
          </div>
        )}
      </Card>

      <ErrorBox message={error} />

      {/* two columns only from xl: next to the 256px app sidebar a 320px column left the job too little room.
          items-start: a short tab no longer stretches to the side column's height (a big empty card). */}
      <div className="grid gap-6 xl:grid-cols-[1fr_320px] xl:items-start">
        {/* the match score first on phones and tablets (on wide screens it is in the side column) */}
        <div className="xl:hidden">
          <SafeSection name="Match score"><ScoreCard job={job} onScored={setJob} /></SafeSection>
        </div>
        {/* main */}
        <Card padded={false} className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-border px-3 sm:px-4">
            {/* phones: every tab visible in a grid (a sideways scroll hid Cover letter and Interview prep) */}
            <div className="-mb-px grid flex-1 auto-cols-fr grid-flow-col sm:flex sm:flex-none sm:overflow-x-auto sm:[scrollbar-width:none] sm:[&::-webkit-scrollbar]:hidden">
              <TabButton active={tab === "overview"} onClick={() => setTab("overview")}>
                <FileText className="h-4 w-4" /> Overview
              </TabButton>
              <TabButton active={tab === "resume"} onClick={() => setTab("resume")}>
                <FilePenLine className="h-4 w-4" /> Resume
                {job.tailored_resume && <span className="h-1.5 w-1.5 rounded-full bg-foreground" title="Ready" />}
              </TabButton>
              <TabButton active={tab === "email"} onClick={() => setTab("email")}>
                <Mail className="h-4 w-4" /> Outreach
                {job.hr_email && <span className="h-1.5 w-1.5 rounded-full bg-foreground" title="Ready" />}
              </TabButton>
              <TabButton active={tab === "cover"} onClick={() => setTab("cover")}>
                <ScrollText className="h-4 w-4" /> <span className="sm:hidden">Letter</span>
                <span className="hidden sm:inline">Cover letter</span>
                {job.cover_letter && <span className="h-1.5 w-1.5 rounded-full bg-foreground" title="Ready" />}
              </TabButton>
              <TabButton active={tab === "interview"} onClick={() => setTab("interview")}>
                <MessagesSquare className="h-4 w-4" /> <span className="sm:hidden">Interview</span>
                <span className="hidden sm:inline">Interview prep</span>
                {interviewPrepEnabled ? (
                  job.interview_prep && <span className="h-1.5 w-1.5 rounded-full bg-foreground" title="Saved" />
                ) : (
                  <span className="hidden rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted sm:inline">Soon</span>
                )}
              </TabButton>
              {/* Older jobs may still have an all-in-one "kit" from before it was split into the documents above. */}
              {job.kit && (
                <TabButton active={tab === "kit"} onClick={() => setTab("kit")}>
                  <Sparkles className="h-4 w-4" /> Old kit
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

          <div className="p-5 sm:p-6">
            {tab === "overview" ? (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-2/50 p-4">
                  <div>
                    <p className="text-sm font-semibold">Next step: tailor &amp; reach out</p>
                    <p className="text-xs text-muted">
                      Rewrite your resume for this role&apos;s keywords, or find recruiters &amp; alumni to message.
                    </p>
                    <CoinHint />
                  </div>
                  {/* phones: one full-width button per row instead of three ragged widths */}
                  <div className="grid gap-2 sm:flex sm:flex-wrap">
                    {(!job.tailored_resume || !job.hr_email) && (
                      <Button
                        variant="primary"
                        size="sm"
                        loading={bundling}
                        disabled={!!creating}
                        onClick={prepareBundle}
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Prepare Resume + Mail
                      </Button>
                    )}
                    <Button
                      variant={job.tailored_resume && job.hr_email ? "primary" : "secondary"}
                      size="sm"
                      loading={creating === "resume"}
                      disabled={bundling}
                      onClick={() => (job.tailored_resume ? setTab("resume") : createDoc("resume"))}
                    >
                      <FilePenLine className="h-3.5 w-3.5" />
                      {job.tailored_resume ? "View tailored resume" : "Tailor resume"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setTab("email")}>
                      <Mail className="h-3.5 w-3.5" /> Outreach &amp; referrals
                    </Button>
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
                  <p className="mb-2.5 text-xs font-semibold tracking-wide text-muted uppercase">Job description</p>
                  <p className="text-sm leading-relaxed whitespace-pre-line text-foreground/85">
                    {job.description || "No description available."}
                  </p>
                </div>
              </div>
            ) : tab === "resume" ? (
              <SafeSection name="Tailored resume">
                <JobResumePanel
                  jobId={jobId}
                  resume={job.tailored_resume ?? null}
                  creating={creating === "resume"}
                  onCreate={() => createDoc("resume")}
                  costNote={costNote}
                  onSaved={(r) => setJob((j) => (j ? { ...j, tailored_resume: r } : j))}
                />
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
              <div className="space-y-8">
                <div>
                  <SectionTitle icon={<Mail className="h-4 w-4" />}>Message to recruiter</SectionTitle>
                  <SafeSection name="Recruiter email">
                    <MailPanel
                      jobId={jobId}
                      email={job.hr_email ?? null}
                      defaultTo={hiringEmails(job.description)[0] ?? ""}
                      creating={creating === "email"}
                      onCreate={() => createDoc("email")}
                      onSaved={(m) => setJob((j) => (j ? { ...j, hr_email: m } : j))}
                    />
                  </SafeSection>
                </div>
                <div className="border-t border-border pt-6">
                  <SectionTitle>Who to contact &amp; referrals</SectionTitle>
                  <SafeSection name="Recruiters"><RecruiterCard job={job} /></SafeSection>
                </div>
              </div>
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
        </Card>

        {/* sidebar */}
        <aside className="space-y-6">
          <div className="hidden xl:block">
            <SafeSection name="Match score"><ScoreCard job={job} onScored={setJob} /></SafeSection>
          </div>

          {/* the header already shows the trust badge (and a banner for scam/ghost): details and "report" fold away */}
          <details className="card group px-5 py-4" open={job.trust?.level === "scam" || job.trust?.level === "ghost" || job.trust?.level === "caution"}>
            <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold">
              Is this hiring real?
              <ChevronDown className="h-4 w-4 text-muted transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3">
              <SafeSection name="Scam check"><TrustPanel job={job} onChange={setJob} /></SafeSection>
            </div>
          </details>

          <SafeSection name="Applications sent" quiet>
            <ApplicationsSent jobId={job.id} status={job.status} />
          </SafeSection>

          <Card>
            <SectionTitle>Application status</SectionTitle>
            <select
              value={job.status}
              onChange={(e) => changeStatus(e.target.value as JobStatus)}
              aria-label="Application status"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm capitalize"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s} className="capitalize">
                  {s}
                </option>
              ))}
            </select>
            {job.status_at && (
              <p className="mt-2.5 text-xs text-muted">Updated {new Date(job.status_at).toLocaleString()}</p>
            )}

            <div className="mt-4 border-t border-border pt-4">
              <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Notes</p>
              {job.notes?.trim() && (
                <div className="mb-3 max-h-32 space-y-1 overflow-y-auto rounded-xl bg-surface-2/80 p-2.5 text-xs leading-relaxed whitespace-pre-line text-foreground/85">
                  {job.notes.trim()}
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
        </aside>
      </div>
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
      <div className="gradient-accent mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg shadow-neutral-500/30 [&_svg]:h-6 [&_svg]:w-6">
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
    what === "cover letter"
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
  defaultTo,
}: {
  jobId: number;
  email: HrEmail | null;
  defaultTo: string; // the hiring email written in the job post, if any
  creating: boolean;
  onCreate: () => void;
  onSaved: (m: HrEmail) => void;
}) {
  const [draft, setDraft] = useState<HrEmail>(email ?? { subject: "", body: "" });
  const [to, setTo] = useState(defaultTo);
  const toast = useToast();
  const { queue, label } = useAutosave<HrEmail>(async (m) => onSaved((await api.saveHrEmail(jobId, m)).hr_email));
  useEffect(() => setDraft(email ?? { subject: "", body: "" }), [email]);

  if (creating) return <Writing what="mail" />;
  if (email === null)
    return (
      <EmptyDoc
        icon={<Mail />}
        title="A short mail to the recruiter"
        body="Subject and message to send with your resume. Open it straight in your email app, or copy it into LinkedIn."
        action="Write Mail"
        onCreate={onCreate}
      />
    );

  const update = (m: HrEmail) => {
    setDraft(m);
    queue(m);
  };
  const mailto = `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;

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
            onClick={() => navigator.clipboard.writeText(`Subject: ${draft.subject}

${draft.body}`).then(() => toast("Copied to clipboard"))}
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
          <a href={mailto} className={buttonClass("primary", "sm")}>
            <Mail className="h-3.5 w-3.5" /> Open in email app
          </a>
        </div>
      </div>
      <input
        className={`${EDITOR} h-11 py-0`}
        type="email"
        placeholder="To: recruiter's email (optional, if the job post lists one)"
        value={to}
        onChange={(e) => setTo(e.target.value)}
      />
      <input
        className={`${EDITOR} h-11 py-0 font-medium`}
        placeholder="Subject"
        value={draft.subject}
        onChange={(e) => update({ ...draft, subject: e.target.value })}
      />
      <textarea className={`${EDITOR} min-h-[260px]`} value={draft.body} onChange={(e) => update({ ...draft, body: e.target.value })} />
      <p className="text-xs text-muted">Attach your Job Resume PDF before sending.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ tailored resume tab */
function JobResumePanel({
  jobId,
  resume,
  creating,
  onCreate,
  costNote,
  onSaved,
}: {
  jobId: number;
  resume: TailoredResume | null;
  creating: boolean;
  onCreate: () => void;
  costNote: string | null;
  onSaved: (r: TailoredResume) => void;
}) {
  const [draft, setDraft] = useState<TailoredResume | null>(resume);
  const [template, setTemplate] = useState<ResumeTemplate>("classic");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [inlineEdit, setInlineEdit] = useState(false);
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
        <div className="gradient-accent mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg shadow-neutral-500/30">
          <FilePenLine className="h-6 w-6" />
        </div>
        <h3 className="text-[15px] font-semibold">A complete resume made for this job</h3>
        <p className="mt-1.5 max-w-md text-sm text-muted">
          AI rewrites your whole resume around this job&apos;s skills: summary, skills order, and every bullet point.
          It only uses facts from your resume. You can edit anything, then download a PDF.
        </p>
        <Button variant="primary" size="lg" className="mt-6" onClick={onCreate}>
          <FilePenLine className="h-4 w-4" /> Create Job Resume
        </Button>
      </div>
    );
  }

  const n = draft.notes;
  const previewEditUrl = `/print/resume/${jobId}?template=${template}&mode=edit`;
  const pdfUrl = `/print/resume/${jobId}?template=${template}`;
  const tplLabel = RESUME_TEMPLATES.find((t) => t.id === template)?.name ?? "Classic ATS";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">
          {inlineEdit ? (
            <>
              Click any text to edit it.{" "}
              {saving === "saving" ? "Saving..." : saving === "saved" ? "All changes saved." : saving === "error" ? "Could not save, try again." : ""}
            </>
          ) : (
            "Compact A4 preview below. Open in a new tab to inspect properly or edit & add details."
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value as ResumeTemplate)}
            aria-label="Resume template"
            className="focus-ring h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-medium"
          >
            {RESUME_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <Button size="sm" variant="ghost" onClick={onCreate}>
            <RefreshCw className="h-3.5 w-3.5" /> Create again
          </Button>
          <a href={previewEditUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>
            <ExternalLink className="h-3.5 w-3.5" /> Preview in new tab
          </a>
          <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
            <Download className="h-3.5 w-3.5" /> Download PDF
          </a>
        </div>
      </div>

      {(n.keywords_used.length > 0 || n.not_claimed.length > 0 || n.changes) && (
        <div className="grid gap-3 rounded-xl bg-surface-2 p-4 text-sm sm:grid-cols-2">
          {n.changes && <p className="text-muted sm:col-span-2">{n.changes}</p>}
          {n.keywords_used.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted uppercase">Job keywords used</p>
              <div className="flex flex-wrap gap-1.5">
                {n.keywords_used.map((k) => <Chip key={k} tone="good">{k}</Chip>)}
              </div>
            </div>
          )}
          {n.not_claimed.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted uppercase">Job asks, your resume doesn&apos;t show</p>
              <div className="flex flex-wrap gap-1.5">
                {n.not_claimed.map((k) => <Chip key={k} tone="bad">{k}</Chip>)}
              </div>
              <p className="mt-1.5 text-xs text-muted">Not added, so your resume stays honest. Add them only if they are true.</p>
            </div>
          )}
        </div>
      )}

      {inlineEdit ? (
        <div className="space-y-3">
          <div className="space-y-2.5 rounded-xl border border-border bg-surface-2 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted">Editing inline — click any text on the sheet or hover an item to remove/add lines.</span>
              <div className="flex items-center gap-2">
                <a href={previewEditUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open full view
                </a>
                <Button size="sm" variant="ghost" onClick={() => setInlineEdit(false)}>
                  Compact box view
                </Button>
              </div>
            </div>
            <ResumeAddControls resume={draft} onChange={change} compact />
          </div>
          <div className="overflow-x-auto rounded-xl border border-border bg-neutral-100 p-3 sm:p-6">
            <div className="shadow-md">
              <ResumeDocument resume={draft} onChange={change} template={template} />
            </div>
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-4 rounded-2xl border border-border bg-surface-2/60 p-3.5 md:grid-cols-[290px_1fr]">
          <div className="rounded-xl border border-border bg-surface p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-muted">
              <span className="truncate font-medium text-foreground">{tplLabel}</span>
              <a
                href={previewEditUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:border-foreground/50"
                title="Open full A4 preview & editor in new tab"
              >
                <ExternalLink className="h-3 w-3" /> New tab
              </a>
            </div>
            <div className="relative h-[360px] overflow-hidden rounded-lg">
              <ScaledA4Preview resume={draft} template={template} className="h-full max-h-full" />
              <a
                href={previewEditUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open full preview & edit in new tab"
                aria-label="Open full preview and edit in new tab"
                className="focus-ring absolute right-2.5 bottom-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition hover:scale-105 hover:bg-surface-2"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          </div>

          <div className="flex h-full flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4">
            <div className="space-y-2.5">
              <div>
                <p className="text-sm font-semibold text-foreground">{draft.name || "Tailored Resume"}</p>
                {draft.headline && <p className="mt-0.5 text-xs text-muted">{draft.headline}</p>}
              </div>
              <p className="text-xs leading-relaxed text-muted">
                Open full A4 preview in a new tab to check every line clearly, edit text directly on the page, or add new skills, experience, projects, or sections before downloading PDF.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] text-muted">
                <span className="rounded-md border border-border bg-surface-2 px-2 py-0.5">
                  {draft.experience.length} experience
                </span>
                <span className="rounded-md border border-border bg-surface-2 px-2 py-0.5">
                  {draft.projects.length} projects
                </span>
                <span className="rounded-md border border-border bg-surface-2 px-2 py-0.5">
                  {draft.skills.length} skill groups
                </span>
                {draft.education.length > 0 && (
                  <span className="rounded-md border border-border bg-surface-2 px-2 py-0.5">
                    {draft.education.length} education
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <a href={previewEditUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
                <ExternalLink className="h-3.5 w-3.5" /> Full preview &amp; add/edit
              </a>
              <Button size="sm" variant="secondary" onClick={() => setInlineEdit(true)}>
                <Pencil className="h-3.5 w-3.5" /> Edit inline here
              </Button>
            </div>
          </div>
        </div>
      )}
      {costNote && <p className="text-xs text-muted">{costNote}</p>}
    </div>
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
      onClick={onClick}
      className={`-mb-px flex shrink-0 flex-col items-center justify-center gap-1 border-b-2 px-1 py-2.5 text-center text-xs font-medium transition sm:flex-row sm:gap-1.5 sm:px-2.5 sm:py-4 sm:text-sm sm:whitespace-nowrap ${
        active ? "border-accent text-foreground" : "border-transparent text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function SkillList({
  title,
  skills,
  tone,
  icon,
}: {
  title: string;
  skills: string[];
  tone: "good" | "bad";
  icon: React.ReactNode;
}) {
  return (
    <div className="mt-5 border-t border-border pt-4">
      <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {skills.map((s) => (
          <Chip key={s} tone={tone}>
            {icon} {s}
          </Chip>
        ))}
      </div>
    </div>
  );
}


function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-4 w-28" />
      <div className="card flex gap-5 p-6">
        <Skeleton className="h-16 w-16 !rounded-xl" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Skeleton className="h-80 !rounded-2xl" />
        <Skeleton className="h-80 !rounded-2xl" />
      </div>
    </div>
  );
}

/* An unscored job (added by hand, or not reached by a run): score just this one. Counts toward the daily AI limit. */
function ScoreCard({ job, onScored }: { job: Job; onScored: (j: Job) => void }) {
  return (
    <Card>
      <div className="flex flex-col items-center text-center">
        <ScoreRing score={job.score} size={104} />
        <p className="mt-3 text-sm font-medium">AI match score</p>
        {job.reason ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">{job.reason}</p>
        ) : (
          <ScoreNow jobId={job.id} onScored={onScored} />
        )}
      </div>
      {job.matching.length > 0 && (
        <SkillList title="You have" tone="good" icon={<Check className="h-3 w-3" />} skills={job.matching} />
      )}
      {job.missing.length > 0 && (
        <SkillList title="Missing" tone="bad" icon={<X className="h-3 w-3" />} skills={job.missing} />
      )}
    </Card>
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
    <p className="mt-2 text-xs text-foreground/80">
      Tailored resume {r.resume} · cover letter {r.cover_letter} · email {r.email} coins. You have{" "}
      <b>{c.balance.toLocaleString("en-IN")}</b>.{" "}
      {low && (
        <Link href="/account#coins" className="font-medium underline">
          Get more coins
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
      <div className="mt-5 flex items-start gap-3 rounded-xl border-2 border-foreground px-4 py-3 text-sm">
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
        <CheckCircle2 className="h-3.5 w-3.5 text-foreground" />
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
