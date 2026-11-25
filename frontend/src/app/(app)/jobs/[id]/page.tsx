"use client";

import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  Copy,
  FileText,
  Globe,
  MapPin,
  RefreshCw,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { useToast } from "@/components/Toast";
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
import { STATUSES, type Job, type JobStatus } from "@/lib/types";

export default function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const jobId = Number(id);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [costNote, setCostNote] = useState<string | null>(null);
  const [tab, setTab] = useState<"kit" | "description">("kit");
  const toast = useToast();

  useEffect(() => {
    api.job(jobId).then(setJob).catch((e) => setError(e.message));
  }, [jobId]);

  async function generate() {
    setGenerating(true);
    setError(null);
    setTab("kit");
    try {
      const res = await api.generateKit(jobId);
      setCostNote(res.cost_summary);
      setJob(await api.job(jobId));
      toast("Application kit is ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate");
    } finally {
      setGenerating(false);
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
              <Meta icon={<Globe />}>via {job.source}</Meta>
            </div>
          </div>
          <a href={job.url} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "lg")}>
            Apply now <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
      </Card>

      <ErrorBox message={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* main */}
        <Card padded={false} className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 sm:px-6">
            <div className="flex">
              <TabButton active={tab === "kit"} onClick={() => setTab("kit")}>
                <Sparkles className="h-4 w-4" /> Application kit
              </TabButton>
              <TabButton active={tab === "description"} onClick={() => setTab("description")}>
                <FileText className="h-4 w-4" /> Job description
              </TabButton>
            </div>
            {tab === "kit" && job.kit && (
              <div className="hidden gap-2 sm:flex">
                <Button size="sm" onClick={copyKit}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
                <Button size="sm" variant="ghost" onClick={generate} loading={generating}>
                  <RefreshCw className="h-3.5 w-3.5" /> Regenerate
                </Button>
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6">
            {tab === "description" ? (
              <p className="text-sm leading-relaxed whitespace-pre-line text-foreground/85">
                {job.description || "No description available."}
              </p>
            ) : generating ? (
              <GeneratingState />
            ) : job.kit ? (
              <>
                <article className="prose-kit text-sm">
                  <ReactMarkdown>{job.kit}</ReactMarkdown>
                </article>
                {costNote && <p className="mt-6 border-t border-border pt-3 text-xs text-muted">{costNote}</p>}
              </>
            ) : (
              <div className="flex flex-col items-center py-10 text-center">
                <div className="gradient-accent mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg shadow-indigo-500/30">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="text-[15px] font-semibold">Get ready to apply in one click</h3>
                <p className="mt-1.5 max-w-md text-sm text-muted">
                  AI writes tailored resume bullet points, a cover letter, a message for HR, and tips for your skill gaps.
                  It only uses facts from your resume.
                </p>
                <ul className="mt-5 grid gap-2 text-left text-sm sm:grid-cols-2">
                  {["Resume tweaks", "Cover letter", "HR / LinkedIn message", "Interview gap tips"].map((x) => (
                    <li key={x} className="flex items-center gap-2 text-muted">
                      <Check className="h-4 w-4 text-emerald-500" /> {x}
                    </li>
                  ))}
                </ul>
                <Button variant="primary" size="lg" className="mt-6" onClick={generate}>
                  <Sparkles className="h-4 w-4" /> Generate with AI
                </Button>
              </div>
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
                <p className="mt-2 text-sm text-muted">Not scored yet. Run the agent with AI scoring on.</p>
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
      className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-4 text-sm font-medium transition ${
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

function GeneratingState() {
  return (
    <div className="space-y-6 py-2">
      <div className="flex items-center gap-3 text-sm text-accent">
        <Sparkles className="h-4 w-4 animate-pulse" /> AI is writing your application kit. This takes 30-60 seconds...
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ))}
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
