"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  CircleHelp,
  CircleSlash,
  Copy,
  Download,
  FilePenLine,
  FileText,
  Mail,
  MessagesSquare,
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
import { ResumeDocument } from "@/components/ResumeDocument";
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
  StatusBadge,
} from "@/components/ui";
import { api } from "@/lib/api";
import { STATUSES, type HrEmail, type Job, type JobStatus, type LiveCheck, type TailoredResume } from "@/lib/types";

type DocKind = "resume" | "cover" | "email";
type Tab = DocKind | "kit" | "description" | "interview";

export default function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const jobId = Number(id);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [costNote, setCostNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("resume");
  const [creating, setCreating] = useState<DocKind | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.job(jobId).then(setJob).catch((e) => setError(e.message));
  }, [jobId]);

  // Links like /jobs/12?tab=interview (from the Tracker) open that tab.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "interview") setTab("interview");
  }, []);

  /** Create one AI document (tailored resume, cover letter or HR mail) and open its tab. */
  async function createDoc(kind: DocKind) {
    setCreating(kind);
    setError(null);
    setTab(kind);
    try {
      if (kind === "resume") {
        const res = await api.createJobResume(jobId);
        setJob((j) => (j ? { ...j, tailored_resume: res.tailored_resume } : j));
        setCostNote(res.cost_summary);
        toast("Your resume is tailored to this job");
      } else if (kind === "cover") {
        const res = await api.createCoverLetter(jobId);
        setJob((j) => (j ? { ...j, cover_letter: res.cover_letter } : j));
        setCostNote(res.cost_summary);
        toast("Cover letter is ready");
      } else {
        const res = await api.createHrEmail(jobId);
        setJob((j) => (j ? { ...j, hr_email: res.hr_email } : j));
        setCostNote(res.cost_summary);
        toast("Mail is ready");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create");
    } finally {
      setCreating(null);
    }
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
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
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
                    ? "Posted by the JobPilot team"
                    : job.source === "alert"
                      ? "From your job-alert email"
                      : `via ${job.source}`}</Meta>
              <TrustBadge job={job} full />
            </div>
          </div>
          <a href={job.url} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "lg")}>
            Apply now <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
        <StillOpen job={job} />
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
        <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          {(
            [
              { kind: "resume", label: "Job Resume", icon: <FilePenLine className="h-4 w-4" />, has: !!job.tailored_resume },
              { kind: "email", label: "Mail", icon: <Mail className="h-4 w-4" />, has: !!job.hr_email },
            ] as const
          ).map((d) =>
            d.has ? (
              <Button key={d.kind} onClick={() => setTab(d.kind)}>
                {d.icon} View {d.label}
              </Button>
            ) : (
              <Button key={d.kind} variant="soft" onClick={() => createDoc(d.kind)} loading={creating === d.kind} disabled={!!creating}>
                {creating !== d.kind && d.icon}
                {creating === d.kind ? "Creating..." : d.kind === "email" ? "Write Mail" : `Create ${d.label}`}
              </Button>
            ),
          )}
          {/* Most Indian tech jobs don't ask for one: offered, not pushed. */}
          {job.cover_letter ? (
            <Button variant="ghost" onClick={() => setTab("cover")}>
              <ScrollText className="h-4 w-4" /> View cover letter
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => createDoc("cover")} loading={creating === "cover"} disabled={!!creating}>
              {creating !== "cover" && <ScrollText className="h-4 w-4" />}
              {creating === "cover" ? "Creating..." : "Cover letter (optional)"}
            </Button>
          )}
        </div>
      </Card>

      <ErrorBox message={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* main */}
        <Card padded={false} className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-border px-3 sm:px-4">
            <div className="-mb-px flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <TabButton active={tab === "resume"} onClick={() => setTab("resume")}>
                <FilePenLine className="h-4 w-4" /> Resume
              </TabButton>
              <TabButton active={tab === "email"} onClick={() => setTab("email")}>
                <Mail className="h-4 w-4" /> Mail
              </TabButton>
              <TabButton active={tab === "interview"} onClick={() => setTab("interview")}>
                <MessagesSquare className="h-4 w-4" /> Interview prep
              </TabButton>
              <TabButton active={tab === "description"} onClick={() => setTab("description")}>
                <FileText className="h-4 w-4" /> Description
              </TabButton>
              <TabButton active={tab === "cover"} onClick={() => setTab("cover")}>
                <ScrollText className="h-4 w-4" /> Cover letter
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
            {tab === "resume" ? (
              <JobResumePanel
                jobId={jobId}
                resume={job.tailored_resume ?? null}
                creating={creating === "resume"}
                onCreate={() => createDoc("resume")}
                costNote={costNote}
                onSaved={(r) => setJob((j) => (j ? { ...j, tailored_resume: r } : j))}
              />
            ) : tab === "cover" ? (
              <CoverLetterPanel
                jobId={jobId}
                text={job.cover_letter ?? null}
                creating={creating === "cover"}
                onCreate={() => createDoc("cover")}
                onSaved={(t) => setJob((j) => (j ? { ...j, cover_letter: t } : j))}
              />
            ) : tab === "email" ? (
              <MailPanel
                jobId={jobId}
                email={job.hr_email ?? null}
                defaultTo={hiringEmails(job.description)[0] ?? ""}
                creating={creating === "email"}
                onCreate={() => createDoc("email")}
                onSaved={(m) => setJob((j) => (j ? { ...j, hr_email: m } : j))}
              />
            ) : tab === "interview" ? (
              <InterviewPrep jobId={jobId} />
            ) : tab === "description" ? (
              <p className="text-sm leading-relaxed whitespace-pre-line text-foreground/85">
                {job.description || "No description available."}
              </p>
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
          <Card>
            <div className="flex flex-col items-center text-center">
              <ScoreRing score={job.score} size={104} />
              <p className="mt-3 text-sm font-medium">AI match score</p>
              {job.reason ? (
                <p className="mt-2 text-sm leading-relaxed text-muted">{job.reason}</p>
              ) : (
                <ScoreNow jobId={job.id} onScored={setJob} />
              )}
            </div>

            {job.matching.length > 0 && (
              <SkillList title="You have" tone="good" icon={<Check className="h-3 w-3" />} skills={job.matching} />
            )}
            {job.missing.length > 0 && (
              <SkillList title="Missing" tone="bad" icon={<X className="h-3 w-3" />} skills={job.missing} />
            )}
          </Card>

          <Card>
            <SectionTitle>Reach the recruiter</SectionTitle>
            <RecruiterCard job={job} />
          </Card>

          <Card>
            <SectionTitle>Is this hiring real?</SectionTitle>
            <TrustPanel job={job} onChange={setJob} />
          </Card>

          <Card>
            <SectionTitle aside={<StatusBadge status={job.status} />}>Application status</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              {STATUSES.filter((s) => s !== "new").map((s) => (
                <button
                  key={s}
                  onClick={() => changeStatus(s)}
                  className={`focus-ring rounded-lg border px-3 py-2 text-sm capitalize transition ${
                    job.status === s
                      ? "border-accent bg-accent-soft font-medium text-accent"
                      : "border-border text-muted hover:border-accent/40 hover:text-foreground"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            {job.status_at && (
              <p className="mt-3 text-xs text-muted">Updated {new Date(job.status_at).toLocaleString()}</p>
            )}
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
  return (
    <div className="space-y-4 py-2">
      <div className="flex items-center gap-3 text-sm text-accent">
        <Sparkles className="h-4 w-4 animate-pulse" /> AI is writing your {what}. This takes 20-60 seconds...
      </div>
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
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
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
        <div className="flex items-center gap-3 text-sm text-accent">
          <Sparkles className="h-4 w-4 animate-pulse" /> AI is tailoring your full resume to this job. This takes 30-90 seconds...
        </div>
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
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">
          Click any text to edit it.{" "}
          {saving === "saving" ? "Saving..." : saving === "saved" ? "All changes saved." : saving === "error" ? "Could not save, try again." : ""}
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCreate}>
            <RefreshCw className="h-3.5 w-3.5" /> Create again
          </Button>
          <a href={`/print/resume/${jobId}`} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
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

      <div className="overflow-x-auto rounded-xl border border-border bg-neutral-100 p-3 sm:p-6">
        <div className="shadow-md">
          <ResumeDocument resume={draft} onChange={change} />
        </div>
      </div>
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
      className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 whitespace-nowrap py-4 text-sm font-medium transition ${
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
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Skeleton className="h-80 !rounded-2xl" />
        <Skeleton className="h-80 !rounded-2xl" />
      </div>
    </div>
  );
}

/* An unscored job (added by hand, or not reached by a run): score just this one. Counts toward the daily AI limit. */
function ScoreNow({ jobId, onScored }: { jobId: number; onScored: (j: Job) => void }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const toast = useToast();

  async function score() {
    setBusy(true);
    setWhy(null);
    try {
      onScored(await api.scoreJob(jobId));
      toast("Scored");
    } catch (e) {
      setWhy(e instanceof Error ? e.message : "Couldn't score this job");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <p className="text-sm text-muted">Not scored yet.</p>
      <Button variant="secondary" size="sm" loading={busy} onClick={score}>
        Score this job
      </Button>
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
