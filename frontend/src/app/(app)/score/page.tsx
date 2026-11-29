"use client";

import { FileText, RefreshCw, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LiveProgress } from "@/components/LiveProgress";
import { MarketScoreView } from "@/components/MarketScoreView";
import { ResumeCheck } from "@/components/ResumeCheck";
import { SafeSection } from "@/components/SafeSection";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, Card, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { MarketScore } from "@/lib/types";

/* "How does my resume compare with what employers want from someone like me?" Role comes from the job-search
   keywords, years from the profile (or the resume's dates). Recomputed on every visit; history kept. */
export default function ScorePage() {
  const [s, setS] = useState<MarketScore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resume, setResume] = useState<{ name: string | null; characters: number } | null>(null);
  const [version, setVersion] = useState(0); // a new resume: score and checks run again

  const load = useCallback(async () => {
    setBusy(true);
    api.resume().then(setResume).catch(() => setResume(null));
    try {
      setS(await api.marketScore());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't score your resume");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, version]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume score"
        subtitle="Your resume compared with what real, recent job posts ask of someone with your role and experience."
        actions={
          s && (
            <Button variant="secondary" size="sm" loading={busy} onClick={load}>
              {!busy && <RefreshCw className="h-3.5 w-3.5" />} Recalculate
            </Button>
          )
        }
      />
      <ResumeUsed resume={resume} onUploaded={() => setVersion((n) => n + 1)} />

      {error ? (
        <Card>
          <ErrorBox message={error} />
          <Link href="/settings" className={buttonClass("primary", "md", "mt-3")}>
            Go to Settings
          </Link>
        </Card>
      ) : !s ? (
        <div className="space-y-4">
          <LiveProgress
            active
            title={busy ? "Computing your market score" : "Loading your market score"}
            steps={[
              "Reading your current resume",
              "Analyzing recent jobs in your target market",
              "Comparing required skills & seniority",
              "Generating score & prioritized fixes",
            ]}
            intervalMs={2000}
          />
          <Skeleton className="h-72 !rounded-2xl" />
        </div>
      ) : (
        <MarketScoreView
          s={s}
          extra={
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/settings" className={buttonClass("ghost", "sm")}>
                Change role or years of experience
              </Link>
            </div>
          }
        />
      )}
      {resume?.name && (
        <SafeSection name="Resume mistakes">
          <ResumeCheck refreshKey={version} defaultOpen onScorePage onResumeUpdated={() => setVersion((n) => n + 1)} />
        </SafeSection>
      )}

      {s && (
        <p className="text-xs text-muted">
          The role comes from your job-search keywords ({s.role || "not set"}) and your years of experience from your
          profile. The &quot;market&quot; is the jobs ApplyAlter has seen in the last 60 days; each company counts at most 3
          times so one big hirer can&apos;t skew it. It&apos;s a guide, not a recruiter&apos;s verdict.
        </p>
      )}
    </div>
  );
}

/* Which resume is being scored (the one used everywhere: scores, tailored resumes, letters), and a new one in a
   click: upload it here and the score and checks run again. */
function ResumeUsed({ resume, onUploaded }: { resume: { name: string | null; characters: number } | null; onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const r = await api.uploadResume(file);
      toast(`Using ${r.saved_as} now. Scoring it again.`);
      onUploaded();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2">
          <FileText className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">Resume being scored</p>
          <p className="truncate text-[15px] font-semibold">
            {resume?.name ? resume.name : "No resume uploaded yet"}
            {resume?.name ? <span className="ml-2 text-xs font-normal text-muted">{resume.characters.toLocaleString("en-IN")} characters</span> : null}
          </p>
          <p className="text-xs text-muted">The same resume is used for match scores, tailored resumes and letters.</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept=".pdf,.txt,.md"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <Button variant="primary" size="sm" loading={busy} onClick={() => input.current?.click()}>
            {!busy && <Upload className="h-3.5 w-3.5" />} {resume?.name ? "Upload a new version" : "Upload resume"}
          </Button>
          {resume?.name && (
            <Link href="/settings" className={buttonClass("ghost", "sm")}>
              Edit text
            </Link>
          )}
        </div>
      </div>
      <LiveProgress
        active={busy}
        compact
        className="mt-3"
        title="Uploading & reading your resume"
        steps={["Reading document", "Extracting text", "Updating your profile"]}
        intervalMs={1600}
      />
      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}
    </Card>
  );
}
