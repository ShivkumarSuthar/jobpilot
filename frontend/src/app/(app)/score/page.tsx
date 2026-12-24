"use client";

import { FilePenLine, FileText, Gauge, Megaphone, Sparkles, Upload, Download } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { LiveProgress } from "@/components/LiveProgress";
import { MarketScoreView } from "@/components/MarketScoreView";
import { ResumeSkeleton } from "@/components/PageSkeletons";
import { ResumeBuilder } from "@/components/ResumeBuilder";
import { ResumeCheck } from "@/components/ResumeCheck";
import { ResumeFileCard } from "@/components/ResumeFileCard";
import { GetFound } from "@/components/GetFound";
import { ScaledA4Preview } from "@/components/ResumeDocument";
import { SafeSection } from "@/components/SafeSection";
import { SkillGaps } from "@/components/SkillGaps";
import { useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { Job, MarketScore, ResumeCheckResult, ResumeTemplateId, TailoredResume } from "@/lib/types";

type TabId = "overview" | "builder" | "score" | "found";

function hasBuilderContent(r: TailoredResume | null | undefined): r is TailoredResume {
  if (!r) return false;
  return Boolean(
    r.name.trim() ||
      r.summary.trim() ||
      r.experience.some((e) => e.title.trim() || e.company.trim() || e.bullets.some((b) => b.trim())) ||
      r.skills.some((g) => g.items.some((i) => i.trim())),
  );
}

function relativeTime(iso?: string | null): string {
  if (!iso) return "recent";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "recent";
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return "today";
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return "today";
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

function ScorePageContent() {
  const router = useRouter();
  const params = useSearchParams();
  const rawTab = params.get("tab");
  const urlTab: TabId = rawTab === "builder" || rawTab === "score" || rawTab === "found" ? rawTab : "overview";

  const [tab, setTab] = useState<TabId>(urlTab);
  const [s, setS] = useState<MarketScore | null>(null);
  const [resume, setResume] = useState<{ name: string | null; characters: number; preview: string; text?: string } | null>(null);
  const [checks, setChecks] = useState<ResumeCheckResult | null>(null);
  const [builderResume, setBuilderResume] = useState<TailoredResume | null>(null);
  const [builderTemplate, setBuilderTemplate] = useState<ResumeTemplateId>("classic");
  const [tailoredJobs, setTailoredJobs] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Each part of the page waits only for its own answer. `loading`: the resume itself (first visit only; a
  // reload keeps what is on screen until the new answer comes).
  const [loading, setLoading] = useState(true);
  const [checksLoading, setChecksLoading] = useState(true);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // phone: the sheet starts cropped so health and fixes stay near the top
  const [sheetOpen, setSheetOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  const loadAll = useCallback(() => {
    setError(null);
    setS(null); // the resume may have changed: show "analyzing" until the new score comes
    Promise.all([api.resume().catch(() => null), api.resumeBuilder().catch(() => null)])
      .then(([resMeta, builderRes]) => {
        if (resMeta) setResume(resMeta);
        if (builderRes) {
          setBuilderResume(builderRes.resume);
          setBuilderTemplate(builderRes.template || "classic");
        }
      })
      .finally(() => setLoading(false));
    // The market score is the slow one: nothing else waits for it.
    api.marketScore().then(setS, (e) => {
      if (e instanceof Error && !/no resume/i.test(e.message)) setError(e.message);
    });
    api
      .resumeCheck()
      .then(setChecks, () => setChecks(null))
      .finally(() => setChecksLoading(false));
    // Only the few tailored jobs this card shows, not the whole job list (the filter stays as a safety net).
    api
      .jobs({ tailored: true, limit: 6 })
      .then((jobs: Job[]) => setTailoredJobs(jobs.filter((j) => j.has_tailored_resume).slice(0, 6)), () => {})
      .finally(() => setJobsLoading(false));
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, version]);

  function switchTab(next: TabId) {
    setTab(next);
    router.replace(next === "overview" ? "/score" : `/score?tab=${next}`, { scroll: false });
  }

  async function onUploadFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const r = await api.uploadResume(file);
      toast(`Using ${r.saved_as} now. Scoring it again.`);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function downloadPdf() {
    if (!hasBuilderContent(builderResume)) {
      toast("Open in builder once so we can format your PDF cleanly.", "info");
      switchTab("builder");
      return;
    }
    setDownloading(true);
    try {
      const { blob, filename } = await api.downloadResumePdf(builderResume, builderTemplate);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not download PDF", "error");
    } finally {
      setDownloading(false);
    }
  }

  const scoreNum = s?.total ?? null;
  const filledSegs = scoreNum === null ? 0 : Math.max(1, Math.min(10, Math.round((scoreNum / 100) * 10)));
  const checkItems = checks?.checks.items ?? [];
  const topMissingSkill = s?.market.demand.find((d) => !d.have);
  const rawLines = (resume?.text || resume?.preview || "").trim();

  return (
    <div className="space-y-5">
      {/* Header matching 11_App_Resume */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 text-[13px] text-[var(--grey)] sm:text-[16px]">Your main resume and every tailored version</p>
          <h1 className="mt-0.5 text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--ink)] sm:text-[30px] lg:text-[32px] min-[1440px]:text-[36px]">Resume</h1>
        </div>
        <div className="flex w-full flex-wrap items-center gap-[10px] sm:w-auto">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && onUploadFile(e.target.files[0])}
          />
          <Button
            variant="secondary"
            loading={uploading}
            onClick={() => fileRef.current?.click()}
            className="flex-1 justify-center rounded-[12px] px-3.5 py-[10px] text-[14px] font-bold sm:flex-none sm:px-4 sm:py-[11px]"
          >
            {!uploading && <Upload className="h-4 w-4" />} Upload new
          </Button>
          <Button
            variant="secondary"
            onClick={() => switchTab(tab === "builder" ? "overview" : "builder")}
            className="hidden rounded-[12px] px-4 py-[11px] text-[14px] font-bold sm:inline-flex"
          >
            <FilePenLine className="h-4 w-4" /> {tab === "builder" ? "Back to preview" : "Open in builder"}
          </Button>
          <Button
            variant="primary"
            loading={downloading}
            onClick={downloadPdf}
            className="flex-1 justify-center rounded-[12px] px-3.5 py-[10px] text-[14px] font-bold sm:flex-none sm:px-4 sm:py-[11px]"
          >
            {!downloading && <Download className="h-4 w-4" />} Download PDF
          </Button>
        </div>
      </div>

      {/* Sub-view pill bar matching Soft Finance .tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-[12px] bg-[var(--surface-2)] p-[3px] dark:bg-[var(--surface-2)]" role="tablist" aria-label="Resume sections">
          {(
            [
              { id: "overview", label: "Overview", icon: FileText },
              { id: "builder", label: "Resume Builder", icon: FilePenLine },
              { id: "score", label: "Market score & AI review", icon: Gauge },
              { id: "found", label: "Get found", icon: Megaphone },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(t.id)}
                className={`focus-ring inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] transition ${
                  active
                    ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        {resume?.name && (
          <span className="text-[13px] text-[var(--grey)]">
            Active file: <b className="text-[var(--ink)]">{resume.name}</b>
          </span>
        )}
      </div>

      <LiveProgress
        active={uploading}
        compact
        title="Uploading & reading your resume"
        steps={["Reading document", "Extracting text", "Scoring against market"]}
        intervalMs={1600}
      />
      <ErrorBox message={error} />

      {/* OVERVIEW BENTO — exact 11_App_Resume */}
      {tab === "overview" && (
        <div className="grid grid-cols-12 gap-[14px]">
          {/* The resume file itself: replace, drop a new one, paste or edit the text, preview (was in Settings) */}
          <div className="order-first col-span-12 sm:order-none">
            <SafeSection name="Resume file">
              <ResumeFileCard
                refreshKey={version}
                onUploaded={(personalized) => {
                  setVersion((v) => v + 1);
                  if (personalized) {
                    toast(`Search set from your resume: ${personalized.keywords.join(", ")}. Check it in Settings → Job Search.`);
                  }
                }}
              />
            </SafeSection>
          </div>
          {/* Left s7: A4 stage (var(--surface-2) rounded-[22px] p-3 sm:p-7) */}
          <div className="order-2 col-span-12 self-start rounded-[20px] bg-[var(--surface-2)] p-3 sm:order-none sm:rounded-[22px] sm:p-6 dark:bg-[var(--surface-2)] lg:col-span-7 lg:p-7">
            <div className={`relative ${!sheetOpen && !loading && (hasBuilderContent(builderResume) || rawLines) ? "max-sm:max-h-[300px] max-sm:overflow-hidden" : ""}`}>
            {loading ? (
              <Skeleton className="h-[620px] !rounded-[6px]" />
            ) : hasBuilderContent(builderResume) ? (
              <div className="mx-auto w-full max-w-[680px] overflow-hidden rounded-[6px] bg-white shadow-[0_10px_30px_rgba(36,65,74,0.12),0_0_0_1px_var(--line)]">
                <ScaledA4Preview resume={builderResume} template={builderTemplate} className="w-full" />
              </div>
            ) : rawLines ? (
              <div className="rounded-[6px] bg-white px-5 py-6 text-[12px] leading-[1.55] text-[var(--ink)] shadow-[0_10px_30px_rgba(36,65,74,0.12),0_0_0_1px_var(--line)] sm:px-9 sm:py-8">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--deep)]">
                    {resume?.name || "Uploaded resume"}
                  </span>
                  <button
                    type="button"
                    onClick={() => switchTab("builder")}
                    className="text-[12px] font-semibold text-[var(--gdark)] hover:underline"
                  >
                    Import into A4 builder →
                  </button>
                </div>
                <pre className="whitespace-pre-wrap break-words font-sans text-[12.5px] leading-[1.6] text-[var(--ink)]">
                  {rawLines}
                </pre>
              </div>
            ) : (
              <div className="rounded-[6px] bg-white px-6 py-12 text-center text-[var(--ink)] shadow-[0_10px_30px_rgba(36,65,74,0.12),0_0_0_1px_var(--line)]">
                <p className="text-[17px] font-semibold text-[var(--deep)]">No resume uploaded yet</p>
                <p className="mx-auto mt-2 max-w-md text-[14px] text-[var(--grey)]">
                  Upload a PDF/TXT resume or start fresh in the Resume Builder to see your live A4 document and health score here.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <Button variant="primary" onClick={() => fileRef.current?.click()}>
                    <Upload className="h-4 w-4" /> Upload resume
                  </Button>
                  <Button variant="secondary" onClick={() => switchTab("builder")}>
                    <Sparkles className="h-4 w-4" /> Build from scratch
                  </Button>
                </div>
              </div>
            )}
            {!sheetOpen && !loading && (hasBuilderContent(builderResume) || rawLines) && (
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="absolute inset-x-0 bottom-0 flex h-[90px] items-end justify-center bg-gradient-to-b from-white/0 via-white/90 to-white pb-3.5 text-[13px] font-bold text-[var(--deep)] sm:hidden"
              >
                Tap to open full resume
              </button>
            )}
            </div>
          </div>

          {/* Right s5: Resume health + Tailored versions. Tablet: side by side. Phone: health first, sheet, then versions */}
          <div className="col-span-12 flex flex-col gap-[14px] max-sm:contents sm:grid sm:grid-cols-2 sm:items-start lg:col-span-5 lg:flex lg:flex-col lg:items-stretch">
            {/* Resume health card */}
            <section className="order-1 col-span-12 rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:order-none sm:rounded-[22px] sm:p-5">
              <div className="flex items-baseline justify-between gap-2.5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[17px] lg:text-[16px] min-[1440px]:text-[17px]">Resume health</h2>
                <span className="text-[13px] text-[var(--grey)]">
                  {s ? "Checked today" : resume?.name ? "Calculating" : "Waiting"}
                </span>
              </div>
              <p className="mt-2.5 text-[38px] font-light leading-none tracking-[-0.04em] text-[var(--ink)] tabular-nums sm:text-[46px] lg:text-[54px]">
                {scoreNum ?? "—"}
                <span className="text-[20px] font-normal tracking-normal text-[var(--grey)]"> / 100</span>
              </p>

              {/* 10-segment bar */}
              <div className="mt-3 flex gap-1" aria-hidden="true">
                {Array.from({ length: 10 }, (_, idx) => (
                  <span
                    key={idx}
                    className={`h-2 flex-1 rounded-[4px] ${
                      idx < filledSegs ? "bg-[var(--green)]" : "bg-[var(--border)] dark:bg-[var(--surface-2)]"
                    }`}
                  />
                ))}
              </div>

              {/* Health checks */}
              <div className="mt-3">
                {checksLoading && checkItems.length === 0 ? (
                  <Skeleton className="h-32" />
                ) : checkItems.length > 0 ? (
                  <>
                    {checkItems.slice(0, 5).map((item, idx) => (
                      <div
                        key={item.id}
                        className={`grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-[10px] py-[11px] text-[13.5px] sm:text-[14px] ${
                          idx > 0 ? "border-t border-[var(--line)]" : ""
                        }`}
                      >
                        <span
                          className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-[12px] font-bold ${
                            item.ok
                              ? "bg-success text-[var(--background)]"
                              : "border-[1.5px] border-dashed border-[var(--border-strong)] text-[var(--grey)]"
                          }`}
                          aria-hidden="true"
                        >
                          {item.ok ? "✓" : "!"}
                        </span>
                        <span className="min-w-0 text-[var(--ink)]">{item.text}</span>
                        {!item.ok ? (
                          <button
                            type="button"
                            onClick={() => switchTab("builder")}
                            className="shrink-0 text-[13px] font-semibold text-[var(--deep)] hover:underline dark:text-[var(--mint)]"
                          >
                            Fix
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    ))}
                    {topMissingSkill && (
                      <div className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-[10px] border-t border-[var(--line)] py-[11px] text-[13.5px] sm:text-[14px]">
                        <span
                          className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] border-dashed border-[var(--border-strong)] text-[12px] font-bold text-[var(--grey)]"
                          aria-hidden="true"
                        >
                          !
                        </span>
                        <span className="min-w-0 text-[var(--ink)]">
                          {topMissingSkill.skill} asked in {topMissingSkill.pct}% of your matches
                        </span>
                        <button
                          type="button"
                          onClick={() => switchTab("builder")}
                          className="shrink-0 text-[13px] font-semibold text-[var(--deep)] hover:underline dark:text-[var(--mint)]"
                        >
                          Add if true
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="py-3 text-[13px] text-[var(--grey)]">
                    Upload your resume or fill in the Builder to run ATS and bullet impact checks.
                  </p>
                )}
              </div>

              {s && (
                <div className="mt-2 border-t border-[var(--line)] pt-3">
                  <button
                    type="button"
                    onClick={() => switchTab("score")}
                    className="text-[13px] font-semibold text-[var(--deep)] hover:underline dark:text-[var(--mint)]"
                  >
                    See full market breakdown &amp; AI deep review →
                  </button>
                </div>
              )}
            </section>

            {/* Tailored versions card */}
            <section className="order-3 col-span-12 rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:order-none sm:rounded-[22px] sm:p-5">
              <div className="flex items-baseline justify-between gap-2.5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[17px] lg:text-[16px] min-[1440px]:text-[17px]">Tailored versions</h2>
                <span className="text-[13px] text-[var(--grey)] tabular-nums">{tailoredJobs.length}</span>
              </div>

              {jobsLoading && tailoredJobs.length === 0 ? (
                <Skeleton className="mt-3 h-36" />
              ) : tailoredJobs.length > 0 ? (
                <div className="mt-2">
                  {tailoredJobs.map((job, idx) => {
                    const beforeScore = s?.total ?? job.score ?? 0;
                    const afterScore = job.score ?? beforeScore;
                    return (
                      <div
                        key={job.id}
                        className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3.5 py-3.5 ${
                          idx > 0 ? "border-t border-[var(--line)]" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <b className="block truncate text-[14px] font-semibold text-[var(--ink)]">{job.company || "Company"}</b>
                          <div className="truncate text-[13px] text-[var(--grey)]">
                            {job.title} · {relativeTime(job.status_at || job.fetched_at)}
                          </div>
                        </div>
                        <span className="text-[20px] font-light tracking-[-0.03em] text-[var(--gdark)] tabular-nums">
                          {job.score != null
                            ? beforeScore > 0 && beforeScore < afterScore
                              ? `${beforeScore}→${afterScore}`
                              : `${afterScore}%`
                            : "Ready"}
                        </span>
                        <Link
                          href={`/jobs/${job.id}`}
                          className="text-[13px] font-semibold text-[var(--deep)] hover:underline dark:text-[var(--mint)]"
                        >
                          Open
                        </Link>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3 rounded-[14px] bg-[var(--panel)] p-4 text-[13px] text-[var(--grey)]">
                  No tailored versions yet. Open any job in{" "}
                  <Link href="/jobs" className="font-semibold text-[var(--deep)] underline dark:text-[var(--mint)]">
                    Jobs
                  </Link>{" "}
                  and generate a tailored resume in one click.
                </div>
              )}
            </section>
          </div>
          <div className="order-3 col-span-12">
            <SafeSection name="Skill gaps"><SkillGaps /></SafeSection>
          </div>
        </div>
      )}

      {/* BUILDER VIEW */}
      {tab === "found" && (
        <SafeSection name="Get found">
          <GetFound />
        </SafeSection>
      )}

      {tab === "builder" && (
        <SafeSection name="Resume Builder">
          <ResumeBuilder
            mode="app"
            refreshKey={version}
            onSaved={() => setVersion((v) => v + 1)}
            onOpenScore={() => switchTab("score")}
          />
        </SafeSection>
      )}

      {/* MARKET SCORE & AI DEEP REVIEW VIEW */}
      {tab === "score" && (
        <div className="space-y-6">
          {!resume?.name && !loading ? (
            <div className="rounded-[22px] bg-[var(--surface)] p-6 shadow-[0_0_0_1px_var(--line)]">
              <p className="font-semibold text-[var(--ink)]">Add a resume first to get your market score.</p>
              <p className="mt-1 text-[14px] text-[var(--grey)]">
                Upload your resume using the button above, or build one directly in the Resume Builder.
              </p>
            </div>
          ) : !s ? (
            <div className="space-y-4">
              <LiveProgress
                active
                title="Analyzing your market score"
                steps={[
                  "Reading your current resume",
                  "Analyzing recent jobs in your target market",
                  "Comparing required skills & seniority",
                  "Generating score & prioritized fixes",
                ]}
                intervalMs={2000}
              />
              <Skeleton className="h-72 !rounded-[22px]" />
            </div>
          ) : (
            <MarketScoreView
              s={s}
              extra={
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => switchTab("builder")}>
                    <FilePenLine className="h-3.5 w-3.5" /> Edit in Resume Builder
                  </Button>
                  <Link
                    href="/settings"
                    className="inline-flex min-h-[34px] items-center rounded-[10px] px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--panel)]"
                  >
                    Change role or experience
                  </Link>
                </div>
              }
            />
          )}

          {resume?.name && (
            <SafeSection name="Resume mistakes">
              <ResumeCheck
                refreshKey={version}
                defaultOpen
                onScorePage
                onResumeUpdated={() => setVersion((v) => v + 1)}
              />
            </SafeSection>
          )}

          {s && (
            <p className="text-[12px] text-[var(--grey)]">
              Role comes from your job-search keywords ({s.role || "not set"}) and experience from your profile. The
              &quot;market&quot; is recent jobs ApplyAlter has seen in the last 60 days; each company counts at most 3
              times so one large hirer cannot skew results.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function ScorePage() {
  return (
    <Suspense fallback={<ResumeSkeleton />}>
      <ScorePageContent />
    </Suspense>
  );
}
