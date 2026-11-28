"use client";

import { AlarmClock, Bot, Check, CloudUpload, CreditCard, Database, FileText, Search, Settings2, Sliders, User, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AccountDataCard } from "@/components/AccountDataCard";
import { PlanCard } from "@/components/PlanCard";
import { ResumeCheck } from "@/components/ResumeCheck";
import { ApiKeysCard } from "@/components/ApiKeysCard";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AiProvider, AppConfig, Stats } from "@/lib/types";

const MODELS = [
  { id: "claude-haiku-5-5", name: "Haiku 5.5", tag: "Cheapest", price: "$0.10 / $0.50", note: "Great for scoring jobs" },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5", tag: "Balanced", price: "$2 / $10", note: "Good quality, mid cost" },
  { id: "claude-opus-5-5", name: "Opus 5.5", tag: "Best", price: "$4 / $20", note: "Best writing quality" },
];

type SettingsTab = "profile" | "search" | "billing" | "advanced";

const TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "profile", label: "Profile & Resume", icon: <User className="h-4 w-4" /> },
  { id: "search", label: "Job Search", icon: <Search className="h-4 w-4" /> },
  { id: "billing", label: "Plan & Usage", icon: <CreditCard className="h-4 w-4" /> },
  { id: "advanced", label: "Advanced", icon: <Sliders className="h-4 w-4" /> },
];

export default function SettingsPage() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [companies, setCompanies] = useState<{ count: number; companies: string[] } | null>(null);
  const [resumeVersion, setResumeVersion] = useState(0); // re-runs the resume check after an upload
  const [tab, setTab] = useState<SettingsTab>("profile");
  const toast = useToast();

  useEffect(() => {
    api.config().then(setCfg).catch((e) => setError(e.message));
    api.stats().then(setStats).catch(() => {});
    api.builtinCompanies().then(setCompanies).catch(() => {});
  }, []);

  useEffect(() => {
    const syncHash = () => {
      const h = window.location.hash;
      if (h === "#keys" || h === "#advanced" || h === "#sources") setTab("advanced");
      else if (h === "#billing") setTab("billing");
      else if (h === "#search") setTab("search");
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  useEffect(() => {
    if (!cfg || !window.location.hash) return;
    const id = window.location.hash.slice(1);
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 150);
    return () => clearTimeout(t);
  }, [cfg !== null, tab]); // eslint-disable-line react-hooks/exhaustive-deps -- scroll once tab content renders

  function update<S extends keyof AppConfig>(section: S, key: keyof AppConfig[S], value: unknown) {
    setCfg((c) => (c ? { ...c, [section]: { ...c[section], [key]: value } } : c));
    setDirty(true);
  }

  function setSchedule(key: "daily_run" | "email_digest", value: boolean) {
    setCfg((c) => (c ? { ...c, schedule: { daily_run: true, email_digest: true, ...c.schedule, [key]: value } } : c));
    setDirty(true);
  }

  async function save() {
    if (!cfg) return;
    setSaving(true);
    setError(null);
    try {
      setCfg(await api.saveConfig(cfg));
      setDirty(false);
      toast("Settings saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (!cfg) {
    return error ? (
      <ErrorBox message={error} />
    ) : (
      <div className="space-y-6">
        <Skeleton className="h-8 w-40" />
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-48 !rounded-2xl" />)}
      </div>
    );
  }

  const enabledRemoteCount = [
    cfg.sources.remotive,
    cfg.sources.remoteok,
    cfg.sources.jobicy,
    cfg.sources.himalayas,
    cfg.sources.weworkremotely,
    cfg.sources.arbeitnow,
  ].filter(Boolean).length;
  const enabledCityCount = [cfg.sources.adzuna.enabled, cfg.sources.jooble, cfg.sources.jsearch].filter(Boolean).length;
  const companyCount =
    (cfg.sources.company_list ? companies?.count ?? 29 : 0) +
    cfg.sources.greenhouse_companies.length +
    cfg.sources.lever_companies.length +
    (cfg.sources.ashby_companies?.length ?? 0) +
    (cfg.sources.recruitee_companies?.length ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Manage your resume, job preferences, plan, and account." />
      <ErrorBox message={error} />

      <div className="-mx-1 flex gap-1.5 overflow-x-auto border-b border-border px-1 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`focus-ring flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                active ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          );
        })}
      </div>

      {!cfg.meta?.search_reviewed && (
        <div className="rounded-2xl border border-accent/30 bg-accent-soft/60 p-4 text-sm">
          {cfg.meta?.from_resume ? (
            <>
              <b>Your search was filled from your resume</b> (role, skills and experience). Check it under{" "}
              <button type="button" onClick={() => setTab("search")} className="font-semibold underline">
                Job Search
              </button>
              , add your cities, and press <b>Save</b>.
            </>
          ) : (
            <>
              <b>These are starter settings.</b> Upload your resume below to auto-fill your role and skills, or adjust them
              under{" "}
              <button type="button" onClick={() => setTab("search")} className="font-semibold underline">
                Job Search
              </button>{" "}
              and press <b>Save</b>.
            </>
          )}
        </div>
      )}

      {tab === "profile" && (
        <div className="space-y-6">
          <ResumeCard
            refreshKey={resumeVersion}
            onUploaded={(personalized) => {
              setResumeVersion((n) => n + 1);
              if (personalized) {
                api.config().then(setCfg).catch(() => {});
                toast(`Search set from your resume: ${personalized.keywords.join(", ")}. Review under Job Search and save.`);
              }
            }}
          />
          <ResumeCheck refreshKey={resumeVersion} onResumeUpdated={() => setResumeVersion((n) => n + 1)} />

          <Section icon={<User />} title="Profile" desc="Used by the AI to judge fit and write in your voice.">
            <Grid>
              <Field label="Full name">
                <TextInput value={cfg.profile.name} onChange={(v) => update("profile", "name", v)} />
              </Field>
              <Field label="Experience" hint="years">
                <TextInput
                  type="number"
                  value={cfg.profile.experience_years ?? ""}
                  placeholder="Not set (AI reads it from your resume)"
                  onChange={(v) => update("profile", "experience_years", v === "" ? null : Number(v))}
                />
              </Field>
              <Field label="Minimum salary" hint="LPA">
                <TextInput
                  type="number"
                  value={cfg.profile.min_salary_lpa ?? ""}
                  placeholder="Not set"
                  onChange={(v) => update("profile", "min_salary_lpa", v === "" ? null : Number(v))}
                />
              </Field>
              <Field label="Notes for the AI">
                <TextInput value={cfg.profile.notes ?? ""} onChange={(v) => update("profile", "notes", v)} placeholder="e.g. open to relocation" />
              </Field>
            </Grid>
            <div className="mt-6 border-t border-border pt-5">
              <p className="text-sm font-semibold">For referrals</p>
              <p className="mb-4 text-sm text-muted">
                On each job, JobPilot looks for alumni from your college and ex-colleagues who work there now.
              </p>
              <Grid>
                <Field label="Your colleges">
                  <TagInput
                    value={cfg.profile.colleges ?? []}
                    onChange={(v) => update("profile", "colleges", v.slice(0, 5))}
                    placeholder="e.g. IIT Delhi"
                  />
                  <SuggestColleges
                    current={cfg.profile.colleges ?? []}
                    onAdd={(names) => update("profile", "colleges", [...(cfg.profile.colleges ?? []), ...names].slice(0, 5))}
                  />
                </Field>
                <Field label="Past companies">
                  <TagInput
                    value={cfg.profile.past_companies ?? []}
                    onChange={(v) => update("profile", "past_companies", v.slice(0, 5))}
                    placeholder="e.g. Infosys"
                  />
                </Field>
              </Grid>
            </div>
          </Section>
        </div>
      )}

      {tab === "search" && (
        <div className="space-y-6">
          {cfg.search.keywords.length === 0 && cfg.search.skills.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-surface p-4 sm:p-5">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Your search is empty</p>
                <p className="mt-0.5 text-sm text-muted">
                  Upload your resume and JobPilot fills your role, skills and experience from it. Or type them below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab("profile")}
                className="focus-ring btn-press btn-press-fill inline-flex h-10 items-center rounded-xl px-4 text-sm font-bold"
              >
                Upload resume
              </button>
            </div>
          )}
          <Section icon={<Search />} title="What to search" desc="Type and press Enter to add. Click × to remove.">
            <div className="space-y-5">
              <Field label="Search keywords">
                <TagInput value={cfg.search.keywords} onChange={(v) => update("search", "keywords", v)} placeholder="e.g. frontend developer" />
              </Field>
              <Field label="Your skills" hint="jobs mentioning more of these rank higher">
                <TagInput value={cfg.search.skills} onChange={(v) => update("search", "skills", v)} placeholder="e.g. react, sql, excel" />
              </Field>
              <Field label="Cities">
                <TagInput value={cfg.search.locations} onChange={(v) => update("search", "locations", v)} placeholder="e.g. Jaipur (empty = anywhere)" />
              </Field>
              <Grid>
                <Field label="Title must include one of" hint="leave empty to use your keywords">
                  <TagInput value={cfg.search.title_must_include} onChange={(v) => update("search", "title_must_include", v)} placeholder="e.g. developer, analyst" />
                </Field>
                <Field label="Skip titles containing">
                  <TagInput value={cfg.search.title_exclude} onChange={(v) => update("search", "title_exclude", v)} tone="bad" />
                </Field>
              </Grid>
              <Grid>
                <Field label="Only jobs posted in the last" hint="days">
                  <TextInput type="number" value={cfg.search.max_job_age_days} onChange={(v) => update("search", "max_job_age_days", Number(v))} />
                </Field>
                <div className="flex flex-col justify-end gap-3 pb-2">
                  <Switch label="Include remote jobs" checked={cfg.search.remote_ok} onChange={(v) => update("search", "remote_ok", v)} />
                  <Switch
                    label="Hide jobs above my experience"
                    checked={cfg.search.seniority_filter ?? true}
                    onChange={(v) => update("search", "seniority_filter", v)}
                  />
                </div>
              </Grid>
              {(cfg.search.seniority_filter ?? true) && cfg.profile.experience_years == null && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Add your years of experience under Profile &amp; Resume so Senior and Staff roles can be filtered accurately.
                </p>
              )}
            </div>
          </Section>

          <Section icon={<AlarmClock />} title="Daily search" desc="Your agent searches automatically every morning.">
            <div className="space-y-4">
              <Switch
                label="Search for new jobs every morning"
                checked={cfg.schedule?.daily_run ?? true}
                onChange={(v) => setSchedule("daily_run", v)}
              />
              <Switch
                label="Email me when it finds good new matches"
                checked={cfg.schedule?.email_digest ?? true}
                onChange={(v) => setSchedule("email_digest", v)}
              />
              <p className="text-xs text-muted">Accounts not opened for 14 days are paused automatically until you log in again.</p>
            </div>
          </Section>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-[15px] font-semibold">Where JobPilot searches</h2>
                <p className="mt-1 text-sm text-muted">
                  Active: {enabledRemoteCount} remote boards, {enabledCityCount} city job sources, and {companyCount} company career pages.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setTab("advanced")}>
                Customize sources
              </Button>
            </div>
          </Card>
        </div>
      )}

      {tab === "billing" && (
        <div id="billing" className="space-y-6">
          <PlanCard />
          <UsageCard stats={stats} onGoKeys={() => setTab("advanced")} />
        </div>
      )}

      {tab === "advanced" && (
        <div id="advanced" className="space-y-6">
          <Section
            icon={<Database />}
            title="Job sources"
            desc="Public job APIs and career pages only. Results are shared and cached across users."
          >
            <p className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Remote job boards</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <SourceToggle name="Remotive" desc="Remote jobs" checked={cfg.sources.remotive} onChange={(v) => update("sources", "remotive", v)} />
              <SourceToggle name="RemoteOK" desc="Remote tech jobs" checked={!!cfg.sources.remoteok} onChange={(v) => update("sources", "remoteok", v)} />
              <SourceToggle name="Jobicy" desc="Remote jobs" checked={!!cfg.sources.jobicy} onChange={(v) => update("sources", "jobicy", v)} />
              <SourceToggle name="Himalayas" desc="Remote jobs, many open to India" checked={!!cfg.sources.himalayas} onChange={(v) => update("sources", "himalayas", v)} />
              <SourceToggle name="We Work Remotely" desc="Remote developer jobs" checked={!!cfg.sources.weworkremotely} onChange={(v) => update("sources", "weworkremotely", v)} />
              <SourceToggle name="Arbeitnow" desc="Mostly Europe" checked={!!cfg.sources.arbeitnow} onChange={(v) => update("sources", "arbeitnow", v)} />
            </div>
            {!cfg.search.remote_ok && (
              <p className="mt-2 text-xs text-muted">Remote boards are skipped while &quot;Include remote jobs&quot; is off.</p>
            )}

            <p className="mt-6 mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Jobs in your cities</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <SourceToggle
                name="Adzuna"
                desc="India city jobs (your keys or the platform's)"
                checked={cfg.sources.adzuna.enabled}
                onChange={(v) => update("sources", "adzuna", { ...cfg.sources.adzuna, enabled: v })}
              />
              <SourceToggle name="Jooble" desc="Aggregator (broad India results)" checked={!!cfg.sources.jooble} onChange={(v) => update("sources", "jooble", v)} />
              <SourceToggle
                name="Google Jobs"
                desc="LinkedIn, Indeed, Glassdoor & more via Google for Jobs"
                checked={!!cfg.sources.jsearch}
                onChange={(v) => update("sources", "jsearch", v)}
              />
            </div>
            <p className="mt-2 text-xs text-muted">Jooble and Google Jobs run only when the admin has added platform keys.</p>

            <p className="mt-6 mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Company career pages</p>
            <SourceToggle
              name={`Built-in company list${companies ? ` (${companies.count} companies)` : ""}`}
              desc={
                companies
                  ? `Career pages with open roles in India: ${companies.companies.join(", ")}`
                  : "Loading the list..."
              }
              checked={!!cfg.sources.company_list}
              onChange={(v) => update("sources", "company_list", v)}
            />
            <Grid className="mt-5">
              <Field label="Greenhouse boards" hint="boards.greenhouse.io/<name>">
                <TagInput value={cfg.sources.greenhouse_companies} onChange={(v) => update("sources", "greenhouse_companies", v)} placeholder="company-name" />
              </Field>
              <Field label="Lever boards" hint="jobs.lever.co/<name>">
                <TagInput value={cfg.sources.lever_companies} onChange={(v) => update("sources", "lever_companies", v)} placeholder="company-name" />
              </Field>
              <Field label="Ashby boards" hint="jobs.ashbyhq.com/<name>">
                <TagInput value={cfg.sources.ashby_companies ?? []} onChange={(v) => update("sources", "ashby_companies", v)} placeholder="company-name" />
              </Field>
              <Field label="Recruitee boards" hint="<name>.recruitee.com">
                <TagInput value={cfg.sources.recruitee_companies ?? []} onChange={(v) => update("sources", "recruitee_companies", v)} placeholder="company-name" />
              </Field>
            </Grid>
          </Section>

          <ApiKeysCard />

          <Section icon={<Bot />} title="AI provider & model" desc="Choose who runs the AI. Every run shows its exact cost.">
            <div className="space-y-5">
              <ProviderPicker value={cfg.ai.provider ?? "gemini"} onChange={(v) => update("ai", "provider", v)} />
              {(cfg.ai.provider ?? "gemini") === "gemini" ? (
                <GeminiModels
                  scoring={cfg.ai.gemini_scoring_model ?? ""}
                  writing={cfg.ai.gemini_writing_model ?? ""}
                  onScoring={(v) => update("ai", "gemini_scoring_model", v)}
                  onWriting={(v) => update("ai", "gemini_writing_model", v)}
                />
              ) : (
                <>
                  <p className="text-xs text-muted">Prices per 1M tokens (input / output).</p>
                  <Field label="Model for scoring jobs">
                    <ModelPicker value={cfg.ai.scoring_model} onChange={(v) => update("ai", "scoring_model", v)} />
                  </Field>
                  <Field label="Model for cover letters">
                    <ModelPicker value={cfg.ai.writing_model} onChange={(v) => update("ai", "writing_model", v)} />
                  </Field>
                </>
              )}
            </div>
          </Section>

          <Section icon={<Settings2 />} title="Cost limits" desc="Lower numbers mean fewer AI calls per run.">
            <Grid>
              <Field label="Max jobs AI scores per run">
                <TextInput type="number" value={cfg.ai.max_jobs_to_score_per_run} onChange={(v) => update("ai", "max_jobs_to_score_per_run", Number(v))} />
              </Field>
              <Field label="Min skill matches before AI looks">
                <TextInput type="number" value={cfg.ai.min_skill_matches} onChange={(v) => update("ai", "min_skill_matches", Number(v))} />
              </Field>
              <Field label="Show jobs scoring at least">
                <TextInput type="number" value={cfg.ai.show_min_score} onChange={(v) => update("ai", "show_min_score", Number(v))} />
              </Field>
              <Field label="Max job description length" hint="characters">
                <TextInput type="number" value={cfg.ai.max_description_chars} onChange={(v) => update("ai", "max_description_chars", Number(v))} />
              </Field>
            </Grid>
          </Section>

          <AccountDataCard />
        </div>
      )}

      {/* sticky save bar */}
      <div
        className={`sticky bottom-20 z-10 transition-all lg:bottom-6 ${dirty ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"}`}
      >
        <div className="card mx-auto flex max-w-xl items-center justify-between gap-4 px-5 py-3" style={{ boxShadow: "var(--shadow-lg)" }}>
          <span className="text-sm text-muted">You have unsaved changes</span>
          <Button variant="primary" onClick={save} loading={saving}>
            <Check className="h-4 w-4" /> Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}

function UsageCard({ stats, onGoKeys }: { stats: Stats | null; onGoKeys: () => void }) {
  if (!stats) return <Skeleton className="h-36 !rounded-2xl" />;
  const lim = stats.limits;
  const billingLabel =
    stats.ai_billing === "own"
      ? "Your own API key (unlimited)"
      : stats.ai_billing === "platform"
        ? "Included with your account"
        : "Not configured yet";

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold">AI allowance &amp; usage</h2>
          <p className="mt-1 text-sm text-muted">Billing mode: {billingLabel}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onGoKeys}>
          Manage API keys
        </Button>
      </div>

      {lim.applies ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <QuotaBar label="AI job searches today" used={lim.runs_today} limit={lim.run_limit} />
          <QuotaBar label="AI resumes & letters today" used={lim.kits_today} limit={lim.kit_limit} />
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">
          {stats.ai_billing === "own"
            ? "You're using your own API key, so daily platform limits don't apply."
            : stats.ai_blocked_reason ?? "No daily limits apply to your account."}
        </p>
      )}
    </Card>
  );
}

function QuotaBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, (used / Math.max(1, limit)) * 100);
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted">{label}</span>
        <span className="font-semibold tabular-nums">
          {used} / {limit}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="gradient-accent h-full rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */
type Personalized = Awaited<ReturnType<typeof api.uploadResume>>["personalized"];

function ResumeCard({
  refreshKey = 0,
  onUploaded,
}: {
  refreshKey?: number;
  onUploaded?: (personalized: Personalized) => void;
}) {
  const [status, setStatus] = useState<{ found: boolean; name: string | null } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [editingText, setEditingText] = useState(false);
  const [resumeText, setResumeText] = useState("");
  const [savingText, setSavingText] = useState(false);
  const [info, setInfo] = useState<{ name: string; chars: number; preview: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .resume()
      .then((r) => {
        setStatus({ found: r.characters > 0, name: r.name });
        setResumeText(r.text || "");
      })
      .catch(() => {});
  }, [refreshKey]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const r = await api.uploadResume(file);
      setInfo({ name: r.saved_as, chars: r.characters, preview: r.preview });
      setStatus({ found: true, name: r.saved_as });
      setEditingText(false);
      if (!r.personalized) toast("Resume uploaded");
      onUploaded?.(r.personalized);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  }

  async function saveText() {
    if (resumeText.trim().length < 50) {
      toast("Resume text must be at least 50 characters", "error");
      return;
    }
    setSavingText(true);
    try {
      const r = await api.saveResumeText(resumeText);
      setInfo({ name: r.saved_as, chars: r.characters, preview: r.preview });
      setStatus({ found: true, name: r.saved_as });
      setEditingText(false);
      if (!r.personalized) toast("Resume text saved");
      onUploaded?.(r.personalized);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSavingText(false);
    }
  }

  return (
    <Section icon={<FileText />} title="Resume" desc="Upload a file (PDF, TXT, MD) or edit your master resume text directly.">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {status && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-500/10 px-3 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300">
            {status.found ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
            {status.found ? `Loaded: ${status.name ?? "resume"}` : "No resume yet"}
          </span>
        )}
        <Button size="sm" variant="secondary" onClick={() => setEditingText((v) => !v)}>
          {editingText ? "Back to file upload" : status?.found ? "Edit resume text" : "Paste resume text"}
        </Button>
      </div>

      {editingText ? (
        <div className="space-y-3">
          <textarea
            value={resumeText}
            onChange={(e) => setResumeText(e.target.value)}
            rows={12}
            placeholder="Paste or edit your master resume text here..."
            className="focus-ring w-full rounded-xl border border-border bg-background p-3.5 font-mono text-xs leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted">{resumeText.trim().length.toLocaleString()} characters</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditingText(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" loading={savingText} onClick={saveText}>
                Save resume text
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) upload(f);
          }}
          onClick={() => inputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
            drag ? "border-accent bg-accent-soft" : "border-border hover:border-accent/50 hover:bg-surface-2"
          }`}
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <CloudUpload className={`h-6 w-6 ${uploading ? "animate-bounce" : ""}`} />
          </div>
          <p className="text-sm font-medium">{uploading ? "Uploading..." : "Drop your resume here, or click to browse"}</p>
          <p className="mt-1 text-xs text-muted">Uploading a new file replaces the current one.</p>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.txt,.md"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
        </div>
      )}
      {info && !editingText && (
        <div className="mt-4 rounded-xl bg-surface-2 p-4">
          <p className="text-xs font-medium text-muted">
            {info.name} · {info.chars.toLocaleString()} characters read
          </p>
          <p className="mt-2 line-clamp-4 text-xs leading-relaxed whitespace-pre-line">{info.preview}</p>
        </div>
      )}
    </Section>
  );
}

function Section({ icon, title, desc, children }: { icon: ReactNode; title: string; desc?: string; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-5 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent [&_svg]:h-[18px] [&_svg]:w-[18px]">
          {icon}
        </span>
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {desc && <p className="text-sm text-muted">{desc}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

function Grid({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`grid gap-5 sm:grid-cols-2 ${className}`}>{children}</div>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  // A real <label>, so the input inside is announced with its name (screen readers, Lighthouse).
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium">
        {label} {hint && <span className="font-normal text-muted">({hint})</span>}
      </span>
      {children}
    </label>
  );
}

const inputCls =
  "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3.5 text-sm transition placeholder:text-muted/70 focus:border-accent";

function TextInput({
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  value: string | number;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return <input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} />;
}

function TagInput({
  value,
  onChange,
  placeholder = "Add...",
  tone = "accent",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  tone?: "accent" | "bad";
}) {
  const [text, setText] = useState("");

  function add(raw: string) {
    const items = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const i of items) if (!next.some((v) => v.toLowerCase() === i.toLowerCase())) next.push(i);
    if (next.length !== value.length) onChange(next);
    setText("");
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.key === "Enter" || e.key === ",") && text.trim()) {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  const chip =
    tone === "bad"
      ? "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300"
      : "bg-accent-soft text-accent";

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background px-2 py-1.5 transition focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--ring)]">
      {value.map((v) => (
        <span key={v} className={`inline-flex items-center gap-1 rounded-lg py-0.5 pr-1 pl-2.5 text-xs font-medium ${chip}`}>
          {v}
          <button
            type="button"
            onClick={() => onChange(value.filter((x) => x !== v))}
            className="rounded p-0.5 opacity-60 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
            aria-label={`Remove ${v}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => text.trim() && add(text)}
        placeholder={value.length ? "" : placeholder}
        className="h-7 min-w-24 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted/70"
      />
    </div>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm">
      <span className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${checked ? "gradient-accent" : "bg-border"}`}>
        <span className={`inline-block h-5 w-5 rounded-full bg-surface shadow transition ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`} />
      </span>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function SourceToggle({
  name,
  desc,
  checked,
  onChange,
}: {
  name: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`focus-ring flex items-center gap-3 rounded-xl border p-4 text-left transition ${
        checked ? "border-accent/50 bg-accent-soft/50" : "border-border hover:bg-surface-2"
      }`}
    >
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
          checked ? "gradient-accent border-transparent text-white" : "border-border"
        }`}
      >
        {checked && <Check className="h-3.5 w-3.5" />}
      </span>
      <span>
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">{desc}</span>
      </span>
    </button>
  );
}

const PROVIDERS: { id: AiProvider; name: string; tag: string; note: string }[] = [
  { id: "gemini", name: "Google Gemini", tag: "Free", note: "Free key from Google AI Studio. Daily limits." },
  { id: "claude", name: "Anthropic Claude", tag: "Paid", note: "Best quality. Pay only for what you use." },
];

function ProviderPicker({ value, onChange }: { value: AiProvider; onChange: (v: AiProvider) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {PROVIDERS.map((p) => {
        const active = value === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onChange(p.id)}
            className={`focus-ring rounded-xl border p-4 text-left transition ${
              active ? "border-accent bg-accent-soft/50 ring-1 ring-accent" : "border-border hover:bg-surface-2"
            }`}
          >
            <span className="flex items-center justify-between">
              <span className="text-sm font-semibold">{p.name}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  p.tag === "Free"
                    ? "bg-neutral-500/15 text-neutral-700 dark:text-neutral-300"
                    : active
                      ? "gradient-accent text-white"
                      : "bg-surface-2 text-muted"
                }`}
              >
                {p.tag}
              </span>
            </span>
            <span className="mt-1.5 block text-xs text-muted">{p.note}</span>
          </button>
        );
      })}
    </div>
  );
}

function GeminiModels({
  scoring,
  writing,
  onScoring,
  onWriting,
}: {
  scoring: string;
  writing: string;
  onScoring: (v: string) => void;
  onWriting: (v: string) => void;
}) {
  const [data, setData] = useState<{ models: string[]; auto_scoring: string | null; auto_writing: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.geminiModels().then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Skeleton className="h-20 !rounded-xl" />;
  if (data.models.length === 0) {
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
        Add your free Gemini key in <a href="#keys" className="font-medium text-accent hover:underline">API keys</a> above to
        choose a model. Until then the best free model is picked automatically.
      </p>
    );
  }

  const select = (value: string, onChange: (v: string) => void, auto: string | null) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="">Automatic{auto ? ` (${auto})` : ""}</option>
      {data.models.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );

  return (
    <Grid>
      <Field label="Model for scoring jobs" hint="Flash-Lite has the highest free limits">
        {select(scoring, onScoring, data.auto_scoring)}
      </Field>
      <Field label="Model for cover letters">{select(writing, onWriting, data.auto_writing)}</Field>
    </Grid>
  );
}

function ModelPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {MODELS.map((m) => {
        const active = value === m.id;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onChange(m.id)}
            className={`focus-ring relative rounded-xl border p-4 text-left transition ${
              active ? "border-accent bg-accent-soft/50 ring-1 ring-accent" : "border-border hover:bg-surface-2"
            }`}
          >
            <span className="flex items-center justify-between">
              <span className="text-sm font-semibold">{m.name}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  active ? "gradient-accent text-white" : "bg-surface-2 text-muted"
                }`}
              >
                {m.tag}
              </span>
            </span>
            <span className="mt-2 block font-mono text-xs text-muted">{m.price}</span>
            <span className="mt-1 block text-xs text-muted">{m.note}</span>
          </button>
        );
      })}
    </div>
  );
}

/* College names found in the resume, offered as one-click additions (the user decides). */
function SuggestColleges({ current, onAdd }: { current: string[]; onAdd: (names: string[]) => void }) {
  const [found, setFound] = useState<string[] | null>(null);
  useEffect(() => {
    api
      .suggestColleges()
      .then((r) => setFound(r.colleges))
      .catch(() => setFound([]));
  }, []);
  const fresh = (found ?? []).filter((c) => !current.some((x) => x.toLowerCase() === c.toLowerCase()));
  if (!fresh.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      From your resume:
      {fresh.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onAdd([c])}
          className="focus-ring rounded-full border border-border px-2 py-0.5 font-medium text-foreground hover:border-foreground"
        >
          + {c}
        </button>
      ))}
    </p>
  );
}
