"use client";

import { Check, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { LiveProgress } from "@/components/LiveProgress";
import { ResumeSkeleton } from "@/components/PageSkeletons";
import { ResumeBuilder, type BuilderSection } from "@/components/ResumeBuilder";
import { ResumeFileCard } from "@/components/ResumeFileCard";
import { GetFound } from "@/components/GetFound";
import { ScaledA4Preview } from "@/components/ResumeDocument";
import { SafeSection } from "@/components/SafeSection";
import { ScoreTab } from "@/components/ScoreTab";
import { SkillGaps } from "@/components/SkillGaps";
import { useToast } from "@/components/Toast";
import { Button, buttonClass, EmptyState, ErrorBox, Skeleton } from "@/components/ui";
import { isKept, useKept } from "@/lib/kept";
import { api } from "@/lib/api";
import { useOpened } from "@/lib/settingsNav";
import type { Job, MarketScore, ResumeCheckResult, ResumeTemplateId, TailoredResume } from "@/lib/types";

type TabId = "overview" | "builder" | "score" | "found";

const NO_JOBS: Job[] = [];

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

/** The server's checks (resume_check.checks) in words: [when it is fine, when it needs fixing]. */
const CHECK_WORDS: Record<string, [string, string]> = {
  email: ["email", "No email address"],
  phone: ["phone", "No phone number"],
  linkedin: ["LinkedIn link", "No LinkedIn link"],
  github: ["portfolio link", "No GitHub or portfolio link"],
  sections: ["section headings", "Section headings aren't clear"],
  numbers: ["results with numbers", "Few results with numbers"],
  weak_starts: ["strong first words", "Weak first words"],
  length: ["length", "Length"],
  first_person: ["no “I” or “my”", "Too many “I” and “my”"],
};

/** Where in the builder a check is fixed. */
const CHECK_PLACE: Record<string, BuilderSection> = { email: "contact", phone: "contact", linkedin: "contact", github: "contact" };

function ScorePageContent() {
  const params = useSearchParams();
  const rawTab = params.get("tab");
  const urlTab: TabId = rawTab === "builder" || rawTab === "score" || rawTab === "found" ? rawTab : "overview";

  const [tab, setTab] = useState<TabId>(urlTab);
  const [s, setS] = useKept<MarketScore | null>("score:s", null);
  const [resume, setResume] = useKept<{ name: string | null; characters: number; preview: string; text?: string } | null>("score:resume", null);
  const [checks, setChecks] = useKept<ResumeCheckResult | null>("score:checks", null);
  const [builderResume, setBuilderResume] = useKept<TailoredResume | null>("score:builderResume", null);
  const [builderTemplate, setBuilderTemplate] = useKept<ResumeTemplateId>("score:template", "classic");
  const [tailoredJobs, setTailoredJobs] = useKept<Job[]>("score:tailored", NO_JOBS);
  const [error, setError] = useState<string | null>(null);
  // Each part of the page waits only for its own answer. `loading`: the resume itself (first visit only; a
  // reload keeps what is on screen until the new answer comes).
  const [loading, setLoading] = useState(() => !isKept("score:resume"));
  const [checksLoading, setChecksLoading] = useState(() => !isKept("score:checks"));
  const [jobsLoading, setJobsLoading] = useState(() => !isKept("score:tailored"));
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // phone: the sheet starts cropped so health and fixes stay near the top
  const [sheetOpen, setSheetOpen] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [version, setVersion] = useState(0);
  // The builder reads the resume again only when it was changed outside of it (its own Save must not redraw it).
  const [fileVersion, setFileVersion] = useState(0);
  const [goTo, setGoTo] = useState<{ section: BuilderSection } | null>(null);
  const [builderActions, setBuilderActions] = useState<HTMLElement | null>(null);
  const [scoreFailed, setScoreFailed] = useState(false);
  const opened = useOpened(tab);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  const loadAll = useCallback(() => {
    setError(null);
    setScoreFailed(false); // the last score stays on screen until the new one is there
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
      if (e instanceof Error && !/no resume/i.test(e.message)) {
        setError(e.message);
        setScoreFailed(true);
      }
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
  }, [setBuilderResume, setBuilderTemplate, setChecks, setResume, setS, setTailoredJobs]);

  useEffect(() => {
    loadAll();
  }, [loadAll, version]);

  function switchTab(next: TabId) {
    setTab(next);
    // Only the address, at once: router.replace asked the server first, so the tab opened and the address followed later.
    window.history.replaceState(window.history.state, "", next === "overview" ? "/score" : `/score?tab=${next}`);
  }

  function fixIn(section: BuilderSection) {
    setGoTo({ section });
    switchTab("builder");
    window.scrollTo({ top: 0 });
  }

  function resumeChanged() {
    setVersion((v) => v + 1);
    setFileVersion((v) => v + 1);
  }

  async function onUploadFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const r = await api.uploadResume(file);
      toast(`Using ${r.saved_as} now. Scoring it again.`);
      resumeChanged();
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
  const checkItems = checks?.checks.items ?? [];
  const toFix = checkItems.filter((i) => !i.ok);
  const fine = checkItems.filter((i) => i.ok);
  const topMissingSkill = s?.market.demand.find((d) => !d.have);
  const rawLines = (resume?.text || resume?.preview || "").trim();

  return (
    <div className="space-y-5">
      {/* Header matching 11_App_Resume */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">Resume</h1>
          <p className="mt-1.5 text-[14px] text-[var(--muted)]">
            {loading ? (
              "Loading your resume…"
            ) : resume?.name ? (
              <>
                {resume.name}
                {" · "}
                <button
                  type="button"
                  onClick={() => {
                    setFileOpen((v) => !v || tab !== "overview");
                    if (tab !== "overview") switchTab("overview");
                  }}
                  aria-expanded={fileOpen && tab === "overview"}
                  className="focus-ring rounded font-semibold text-[var(--ink)] hover:underline"
                >
                  {fileOpen && tab === "overview" ? "Close" : "Replace or edit the file"}
                </button>
              </>
            ) : (
              "Add your resume once; every job gets its own version of it."
            )}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-[10px] sm:w-auto">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && onUploadFile(e.target.files[0])}
          />
          {/* the builder puts its own here: it saves, fills in and downloads what is typed there */}
          <div ref={setBuilderActions} className={tab === "builder" ? "flex flex-wrap items-center gap-2" : "hidden"} />
          {tab !== "builder" && resume?.name && (
            <>
              <Button onClick={() => switchTab("builder")} className="flex-1 sm:flex-none">Edit</Button>
              <Button variant="primary" loading={downloading} onClick={downloadPdf} className="flex-1 sm:flex-none">Download PDF</Button>
            </>
          )}
        </div>
      </div>

      {/* Sub-view pill bar matching Soft Finance .tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[12px] [scrollbar-width:none] sm:gap-1 bg-[var(--surface-2)] p-[3px] dark:bg-[var(--surface-2)]" role="tablist" aria-label="Resume sections">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "builder", label: "Builder" },
              { id: "score", label: "Market score" },
              { id: "found", label: "Get found" },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(t.id)}
                className={`focus-ring inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-[12px] px-2 py-1.5 text-[13px] whitespace-nowrap transition sm:px-3 ${
                  active
                    ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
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
          {/* Open only when asked for, or while there is no resume: the file's name already stands under the title. */}
          {!loading && (fileOpen || !resume?.name) && (
          <div className="order-first col-span-12 sm:order-none">
            <SafeSection name="Resume file">
              <ResumeFileCard
                refreshKey={version}
                onUploaded={(personalized) => {
                  resumeChanged();
                  setFileOpen(false);
                  if (personalized) {
                    toast(`Search set from your resume: ${personalized.keywords.join(", ")}. Check it in Settings → Job Search.`);
                  }
                }}
              />
            </SafeSection>
          </div>
          )}
          {/* Left s7: A4 stage (var(--surface-2) rounded-[20px] p-3 sm:p-7) */}
          <div className="order-2 col-span-12 self-start rounded-[20px] bg-[var(--surface-2)] p-3 sm:order-none sm:rounded-[20px] sm:p-6 dark:bg-[var(--surface-2)] lg:col-span-7 lg:p-7">
            <div className={`relative ${!sheetOpen && !loading && (hasBuilderContent(builderResume) || rawLines) ? "max-sm:max-h-[300px] max-sm:overflow-hidden" : ""}`}>
            {loading ? (
              <Skeleton className="h-[620px] !rounded-[8px]" />
            ) : hasBuilderContent(builderResume) ? (
              <div className="mx-auto w-full max-w-[680px] overflow-hidden rounded-[8px] bg-white shadow-[0_10px_30px_rgba(36,65,74,0.12),0_0_0_1px_var(--line)]">
                <ScaledA4Preview resume={builderResume} template={builderTemplate} className="w-full lg:max-h-[820px]" />
              </div>
            ) : rawLines ? (
              <div className="rounded-[8px] bg-white px-5 py-6 text-[12px] leading-[1.55] text-[var(--ink)] shadow-[0_10px_30px_rgba(36,65,74,0.12),0_0_0_1px_var(--line)] sm:px-9 sm:py-8">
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
                <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-[1.6] text-[var(--ink)]">
                  {rawLines}
                </pre>
              </div>
            ) : (
              <div className="rounded-[8px] bg-white px-6 py-12 text-center text-[var(--ink)] shadow-[0_10px_30px_rgba(36,65,74,0.12),0_0_0_1px_var(--line)]">
                <p className="text-[16px] font-semibold text-[var(--deep)]">No resume uploaded yet</p>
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
            <section className="order-1 col-span-12 rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:order-none sm:rounded-[20px] sm:p-5">
              <div className="flex items-baseline justify-between gap-2.5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[16px] lg:text-[16px] min-[1440px]:text-[16px]">Resume health</h2>
                <span className="text-[13px] text-[var(--grey)]">
                  {s ? (toFix.length ? `${toFix.length} to fix` : "All checks fine") : resume?.name ? "Checking…" : "Needs a resume"}
                </span>
              </div>
              <p className="mt-2.5 text-[40px] font-semibold leading-none tracking-[-0.04em] text-[var(--ink)] tabular-nums sm:text-[48px] lg:text-[52px]">
                {scoreNum ?? "—"}
                <span className="text-[20px] font-normal tracking-normal text-[var(--grey)]"> / 100</span>
              </p>

              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden="true">
                <div className="h-full rounded-full bg-[var(--green)] transition-[width] duration-500" style={{ width: `${scoreNum ?? 0}%` }} />
              </div>

              {/* Health checks */}
              <div className="mt-3">
                {checksLoading && checkItems.length === 0 ? (
                  <Skeleton className="h-32" />
                ) : checkItems.length > 0 ? (
                  <>
                    {toFix.slice(0, 5).map((item, idx) => (
                      <div
                        key={item.id}
                        className={`grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-[10px] py-2 text-[14px] sm:text-[14px] ${
                          idx > 0 ? "border-t border-[var(--line)]" : ""
                        }`}
                      >
                        <span className="h-5 w-5 rounded-full border-[1.5px] border-[var(--border-strong)]" aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block text-[var(--ink)]">{CHECK_WORDS[item.id]?.[1] ?? item.text}</span>
                          <span className="block text-[13px] text-[var(--muted)]">{item.fix}</span>
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => fixIn(CHECK_PLACE[item.id] ?? "experience")}>
                          Fix
                        </Button>
                      </div>
                    ))}
                    {topMissingSkill && (
                      <div className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-[10px] border-t border-[var(--line)] py-2 text-[14px]">
                        <span className="h-5 w-5 rounded-full border-[1.5px] border-[var(--border-strong)]" aria-hidden="true" />
                        <span className="min-w-0 text-[var(--ink)]">
                          {topMissingSkill.skill} asked in {topMissingSkill.pct}% of your matches
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => fixIn("skills")}>
                          Add if true
                        </Button>
                      </div>
                    )}
                    {fine.length > 0 && (
                      <div className="grid grid-cols-[22px_minmax(0,1fr)] items-start gap-[10px] border-t border-[var(--line)] py-[11px] text-[14px]">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-success text-[var(--background)]" aria-hidden="true">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                        <span className="min-w-0 text-[var(--muted)]">
                          <span className="text-[var(--ink)]">Fine already:</span> {fine.map((x) => CHECK_WORDS[x.id]?.[0] ?? x.text).join(", ")}
                        </span>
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
                    className="text-[13px] font-semibold text-[var(--ink)] hover:underline"
                  >
                    See what the score is made of →
                  </button>
                </div>
              )}
            </section>

            <div className="order-3 col-span-12 sm:order-none">
              <SafeSection name="Skill gaps">
                <SkillGaps />
              </SafeSection>
            </div>

            {/* Tailored versions card */}
            <section className="order-4 col-span-12 rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:order-none sm:rounded-[20px] sm:p-5">
              <div className="flex items-baseline justify-between gap-2.5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[16px] lg:text-[16px] min-[1440px]:text-[16px]">Tailored versions</h2>
                <span className="text-[13px] text-[var(--grey)] tabular-nums">{tailoredJobs.length || ""}</span>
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
                        <span className="text-[20px] font-semibold tracking-[-0.03em] text-[var(--gdark)] tabular-nums">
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
                <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] text-[var(--muted)]">None yet. Each job you prepare adds one here.</p>
                  <Link href="/jobs" className={buttonClass("secondary", "sm")}>
                    Pick a job
                  </Link>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Opened parts stay drawn (hidden): what was typed or written there is still there on the way back. */}
      {opened("found") && (
        <div hidden={tab !== "found"}>
          <SafeSection name="Get found">
            <GetFound />
          </SafeSection>
        </div>
      )}

      {opened("builder") && (
        <div hidden={tab !== "builder"}>
          <SafeSection name="Resume Builder">
            <ResumeBuilder
              mode="app"
              refreshKey={fileVersion}
              goTo={goTo}
              actions={tab === "builder" ? builderActions : null}
              onSaved={() => setVersion((v) => v + 1)}
            />
          </SafeSection>
        </div>
      )}

      {opened("score") && (
        <div hidden={tab !== "score"}>
          {!resume?.name && !loading ? (
            <EmptyState
              title="Add your resume to see your score"
              action={<Button variant="primary" onClick={() => switchTab("overview")}>Add my resume</Button>}
            >
              We compare it with recent jobs for your role.
            </EmptyState>
          ) : s ? (
            <SafeSection name="Market score">
              <ScoreTab s={s} checks={checks} onFix={fixIn} onResumeUpdated={resumeChanged} />
            </SafeSection>
          ) : scoreFailed ? (
            <EmptyState title="Your score didn't load" action={<Button variant="primary" onClick={() => setVersion((v) => v + 1)}>Try again</Button>} />
          ) : (
            <div aria-busy="true" aria-label="Loading your score" className="grid items-start gap-[14px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
              <Skeleton className="h-[440px] !rounded-[20px] lg:order-2" />
              <Skeleton className="h-[440px] !rounded-[20px]" />
            </div>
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
