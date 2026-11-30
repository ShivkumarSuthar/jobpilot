"use client";

import { FilePenLine, FileText, Gauge, RefreshCw, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LiveProgress } from "@/components/LiveProgress";
import { MarketScoreView } from "@/components/MarketScoreView";
import { ResumeBuilder } from "@/components/ResumeBuilder";
import { ResumeCheck } from "@/components/ResumeCheck";
import { SafeSection } from "@/components/SafeSection";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, Card, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { MarketScore } from "@/lib/types";

type ResumeTab = "builder" | "score";

/* Unified Resume workspace: build an ATS-ready resume with 3 popular templates and check its Market Score +
   AI deep review in one place. Both tabs share the same master resume. */
export default function ScorePage() {
  const [tab, setTab] = useState<ResumeTab>("builder");
  const [s, setS] = useState<MarketScore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resume, setResume] = useState<{ name: string | null; characters: number } | null>(null);
  const [scoreVersion, setScoreVersion] = useState(0);
  const [builderVersion, setBuilderVersion] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q === "score" || q === "builder") setTab(q);
  }, []);

  function switchTab(next: ResumeTab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState({}, "", url.toString());
  }

  const loadScore = useCallback(async () => {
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
    loadScore();
  }, [loadScore, scoreVersion]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume Builder & Score"
        subtitle="Build your resume using 3 ATS-safe templates, download PDFs, and check how it scores against real jobs."
        actions={
          tab === "score" &&
          s && (
            <Button variant="secondary" size="sm" loading={busy} onClick={loadScore}>
              {!busy && <RefreshCw className="h-3.5 w-3.5" />} Recalculate
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => switchTab("builder")}
          className={`focus-ring inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
            tab === "builder" ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
          }`}
        >
          <FilePenLine className="h-4 w-4" />
          Resume Builder
        </button>
        <button
          type="button"
          onClick={() => switchTab("score")}
          className={`focus-ring inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
            tab === "score" ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
          }`}
        >
          <Gauge className="h-4 w-4" />
          Resume Score
          {s && (
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                tab === "score" ? "bg-background/20 text-background" : "bg-surface-2 text-foreground"
              }`}
            >
              {s.total}/100
            </span>
          )}
        </button>
      </div>

      {tab === "builder" ? (
        <SafeSection name="Resume Builder">
          <ResumeBuilder
            refreshKey={builderVersion}
            onSaved={() => setScoreVersion((n) => n + 1)}
            onOpenScore={() => switchTab("score")}
          />
        </SafeSection>
      ) : (
        <div className="space-y-6">
          <ResumeUsed
            resume={resume}
            onUploaded={() => {
              setScoreVersion((n) => n + 1);
              setBuilderVersion((n) => n + 1);
            }}
            onOpenBuilder={() => switchTab("builder")}
          />

          {error ? (
            <Card>
              <ErrorBox message={error} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="primary" size="md" onClick={() => switchTab("builder")}>
                  <FilePenLine className="h-4 w-4" /> Build resume now
                </Button>
                <Link href="/settings" className={buttonClass("secondary", "md")}>
                  Go to Settings
                </Link>
              </div>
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
                  <Button variant="secondary" size="sm" onClick={() => switchTab("builder")}>
                    <FilePenLine className="h-3.5 w-3.5" /> Edit in Resume Builder
                  </Button>
                  <Link href="/settings" className={buttonClass("ghost", "sm")}>
                    Change role or years of experience
                  </Link>
                </div>
              }
            />
          )}
          {resume?.name && (
            <SafeSection name="Resume mistakes">
              <ResumeCheck
                refreshKey={scoreVersion}
                defaultOpen
                onScorePage
                onResumeUpdated={() => {
                  setScoreVersion((n) => n + 1);
                  setBuilderVersion((n) => n + 1);
                }}
              />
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
      )}
    </div>
  );
}

/* Which resume is being scored (the one used everywhere: scores, tailored resumes, letters), and a new one in a
   click: upload it here and the score and checks run again. */
function ResumeUsed({
  resume,
  onUploaded,
  onOpenBuilder,
}: {
  resume: { name: string | null; characters: number } | null;
  onUploaded: () => void;
  onOpenBuilder: () => void;
}) {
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
        <div className="flex flex-wrap gap-2">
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
          <Button variant="secondary" size="sm" onClick={onOpenBuilder}>
            <FilePenLine className="h-3.5 w-3.5" /> Open in Builder
          </Button>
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
