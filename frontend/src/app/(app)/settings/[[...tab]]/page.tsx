"use client";

import { Check, ClipboardList, CloudUpload, FileText, Pencil, Radar, RotateCcw, Search, User, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ApplyProfileCard } from "@/components/ApplyProfileCard";
import { FilePreview } from "@/components/FilePreview";
import { SettingsSkeleton } from "@/components/PageSkeletons";
import { SavedAnswersCard } from "@/components/SavedAnswersCard";
import { ResumeCheck } from "@/components/ResumeCheck";
import { SourcesPanel } from "@/components/SourcesPanel";
import { swalConfirm, useToast } from "@/components/Toast";
import { Accordion } from "@/components/Accordion";
import { Button, ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import type { AppConfig } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";
import { displayName, useUser } from "@/components/Nav";

type SettingsTab = "profile" | "apply" | "search";

const isSettingsTab = (v: string): v is SettingsTab => v === "profile" || v === "apply" || v === "search";

const TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "profile", label: "Profile & Resume", icon: <User className="h-4 w-4" /> },
  { id: "apply", label: "Apply profile", icon: <ClipboardList className="h-4 w-4" /> },
  { id: "search", label: "Job Search", icon: <Search className="h-4 w-4" /> },
];

export default function SettingsPage() {
  const me = useUser();
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [savedCfg, setSavedCfg] = useState<AppConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resumeVersion, setResumeVersion] = useState(0); // re-runs the resume check after an upload
  const [tab, setTab] = useState<SettingsTab>("profile");
  const toast = useToast();

  useEffect(() => {
    api
      .config()
      .then((c) => {
        setCfg(c);
        setSavedCfg(c);
      })
      .catch((e) => setError(e.message));
  }, []);

  // Every section has its own address (/settings/apply) so it can be shared, refreshed and reached with back/forward.
  // Old /settings#apply-style links are rewritten to the new address.
  useEffect(() => {
    const sync = () => {
      const { pathname, hash } = window.location;
      if (hash === "#billing") return window.location.replace("/account#coins"); // coins and payments moved to Account
      const seg = pathname.replace(/^\/settings\/?/, "").split("/")[0];
      const legacy: Record<string, SettingsTab> = { "#apply": "apply", "#search": "search", "#sources": "search" };
      const t: SettingsTab = isSettingsTab(seg) ? seg : legacy[hash] ?? "profile";
      const keepHash = legacy[hash] && hash !== "#sources" ? "" : hash; // #sources stays: it scrolls to the panel
      if (pathname !== `/settings/${t}` || keepHash !== hash) {
        window.history.replaceState(window.history.state, "", `/settings/${t}${keepHash}`);
      }
      setTab(t);
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  function openTab(t: SettingsTab) {
    setTab(t);
    if (window.location.pathname !== `/settings/${t}`) window.history.pushState(window.history.state, "", `/settings/${t}`);
  }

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
      const saved = await api.saveConfig(cfg);
      setCfg(saved);
      setSavedCfg(saved);
      setDirty(false);
      toast("Settings saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    if (!savedCfg) return;
    const ok = await swalConfirm({
      title: "Discard unsaved changes?",
      text: "Your unsaved edits will be reverted to the last saved settings.",
      confirmText: "Yes, discard",
      cancelText: "Keep editing",
      icon: "warning",
    });
    if (!ok) return;
    setCfg(savedCfg);
    setDirty(false);
    setError(null);
    toast("Changes discarded");
  }

  if (!cfg) {
    return error ? <ErrorBox message={error} /> : <SettingsSkeleton />;
  }

  const setSources = (patch: Partial<AppConfig["sources"]>) =>
    (Object.entries(patch) as [keyof AppConfig["sources"], unknown][]).forEach(([k, v]) => update("sources", k, v));

  const scoreMin = cfg.ai?.show_min_score ?? 60;

  return (
    <div className="space-y-5 pb-20">
      {/* Header matching 12_App_Settings */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="m-0 truncate text-[13px] text-[var(--grey)] sm:text-[16px]">
            {me
              ? [displayName(me.name, me.email), me.email].filter(Boolean).join(" · ")
              : cfg.profile.name || "Your profile"}
          </p>
          <h1 className="mt-0.5 text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--ink)] sm:text-[30px] lg:text-[32px] min-[1440px]:text-[36px]">Settings</h1>
        </div>
        {dirty && (
          <div className="flex items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick={discard} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" /> Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={save} loading={saving}>
              <Check className="h-3.5 w-3.5" /> Save changes
            </Button>
          </div>
        )}
      </div>

      <ErrorBox message={error} />

      {!cfg.meta?.search_reviewed && (
        <div className="rounded-[18px] border border-[var(--green)]/30 bg-[var(--mint)] p-4 text-[14px] text-[var(--ink)] dark:bg-accent-soft/60">
          {cfg.meta?.from_resume ? (
            <>
              <b>Your search was filled from your resume</b> (role, skills and experience). Check it under{" "}
              <button type="button" onClick={() => openTab("search")} className="font-semibold underline">
                Job Search
              </button>
              , add your cities, and press <b>Save changes</b>.
            </>
          ) : (
            <>
              <b>These are starter settings.</b> Upload your resume under Profile &amp; Resume to auto-fill your role and skills, or adjust them under{" "}
              <button type="button" onClick={() => openTab("search")} className="font-semibold underline">
                Job Search
              </button>{" "}
              and press <b>Save changes</b>.
            </>
          )}
        </div>
      )}

      {/* 12-col Bento matching 12_App_Settings */}
      <div className="grid grid-cols-12 gap-[14px]">
        {/* Left s3 navigation card */}
        <nav
          aria-label="Settings sections"
          className="col-span-12 flex gap-1.5 self-start overflow-x-auto rounded-[20px] bg-[var(--surface)] p-1.5 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-2 lg:sticky lg:top-0 lg:col-span-3 lg:block lg:p-5"
        >
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => openTab(t.id)}
                className={`focus-ring block w-auto shrink-0 rounded-[12px] px-3 py-2 text-left text-[14px] whitespace-nowrap sm:py-2.5 sm:text-[15px] transition lg:w-full ${
                  active
                    ? "bg-[var(--mint)] font-bold text-[var(--deep)] dark:bg-accent-soft dark:text-accent"
                    : "text-[var(--anav-text)] hover:bg-[var(--panel)] dark:text-[var(--grey)]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
          <Link
            href="/account#coins"
            className="focus-ring block w-auto shrink-0 rounded-[12px] px-3 py-2 text-[14px] whitespace-nowrap sm:py-2.5 sm:text-[15px] text-[var(--anav-text)] transition hover:bg-[var(--panel)] lg:w-full dark:text-[var(--grey)]"
          >
            Sparks &amp; billing
          </Link>
          <Link
            href="/account"
            className="focus-ring block w-auto shrink-0 rounded-[12px] px-3 py-2 text-[14px] whitespace-nowrap sm:py-2.5 sm:text-[15px] text-[var(--anav-text)] transition hover:bg-[var(--panel)] lg:w-full dark:text-[var(--grey)]"
          >
            Account &amp; data
          </Link>
        </nav>

        {/* Right s9 main column */}
        <div className="col-span-12 flex flex-col gap-[14px] lg:col-span-9">
          {tab === "profile" && (
            <div className="space-y-[14px]">
              <SafeSection name="Resume">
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
              </SafeSection>
              <ResumeCheck refreshKey={resumeVersion} onResumeUpdated={() => setResumeVersion((n) => n + 1)} />

              <Section defaultOpen icon={<User />} title="Profile" desc="Used by the AI to judge fit and write in your voice.">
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
                <div className="mt-6 border-t border-[var(--line)] pt-5">
                  <p className="text-[14px] font-semibold">For referrals</p>
                  <p className="mb-4 text-[13px] text-[var(--grey)]">
                    On each job, ApplyAlter looks for alumni from your college and ex-colleagues who work there now.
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
            <div className="space-y-[14px]">
              {cfg.search.keywords.length === 0 && cfg.search.skills.length === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-dashed border-[var(--line)] bg-[var(--surface)] p-5">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[var(--ink)]">Your search is empty</p>
                    <p className="mt-0.5 text-[13px] text-[var(--grey)]">
                      Upload your resume and ApplyAlter fills your role, skills and experience from it. Or type them below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openTab("profile")}
                    className="focus-ring btn-press btn-press-fill inline-flex min-h-[40px] items-center rounded-[12px] px-4 text-[14px] font-bold"
                  >
                    Upload resume
                  </button>
                </div>
              )}

              {/* Card 1: What you're looking for — exact 12_App_Settings */}
              <section className="rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[17px] lg:text-[16px] min-[1440px]:text-[17px]">What you&apos;re looking for</h2>
                <p className="mt-1 text-[13px] text-[var(--grey)]">Your daily search and match scores use these.</p>
                <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                  <div className="mt-3.5 flex flex-col gap-1.5">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">Roles &amp; search keywords</label>
                    <TagInput value={cfg.search.keywords} onChange={(v) => update("search", "keywords", v)} placeholder="e.g. Frontend Engineer, React Developer" />
                  </div>
                  <div className="mt-3.5 flex flex-col gap-1.5">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">Cities</label>
                    <TagInput value={cfg.search.locations} onChange={(v) => update("search", "locations", v)} placeholder="e.g. Bengaluru, Pune, Remote" />
                  </div>
                  <div className="mt-3.5 flex flex-col gap-1.5">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">Experience (years)</label>
                    <input
                      type="number"
                      value={cfg.profile.experience_years ?? ""}
                      placeholder="e.g. 4"
                      onChange={(e) => update("profile", "experience_years", e.target.value === "" ? null : Number(e.target.value))}
                      className={inputCls}
                    />
                  </div>
                  <div className="mt-3.5 flex flex-col gap-1.5">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">Minimum salary (LPA)</label>
                    <input
                      type="number"
                      value={cfg.profile.min_salary_lpa ?? ""}
                      placeholder="e.g. 26"
                      onChange={(e) => update("profile", "min_salary_lpa", e.target.value === "" ? null : Number(e.target.value))}
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="mt-4 grid gap-x-4 sm:grid-cols-2">
                  <div className="mt-2 flex flex-col gap-1.5 sm:col-span-2">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">
                      Your skills <span className="font-normal text-[var(--grey)]">(jobs mentioning more rank higher)</span>
                    </label>
                    <TagInput value={cfg.search.skills} onChange={(v) => update("search", "skills", v)} placeholder="e.g. react, typescript, nextjs" />
                  </div>
                  <div className="mt-3.5 flex flex-col gap-1.5">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">Title must include one of</label>
                    <TagInput value={cfg.search.title_must_include} onChange={(v) => update("search", "title_must_include", v)} placeholder="Leave empty to use roles" />
                  </div>
                  <div className="mt-3.5 flex flex-col gap-1.5">
                    <label className="text-[14px] font-semibold text-[var(--ink)]">Skip titles containing</label>
                    <TagInput value={cfg.search.title_exclude} onChange={(v) => update("search", "title_exclude", v)} tone="bad" />
                  </div>
                </div>

                {/* Custom Soft Finance range bar */}
                <div className="mt-5">
                  <div className="flex items-baseline justify-between gap-2.5">
                    <label htmlFor="min-match-range" className="text-[14px] font-semibold text-[var(--ink)]">
                      Show jobs above this match
                    </label>
                    <span className="text-[22px] font-light tracking-[-0.03em] text-[var(--gdark)] tabular-nums">{scoreMin}</span>
                  </div>
                  <div className="relative mt-3.5 h-2 rounded-[6px] bg-[var(--line)] dark:bg-[var(--surface-2)]">
                    <div className="absolute inset-y-0 left-0 rounded-[6px] bg-[var(--green)]" style={{ width: `${scoreMin}%` }} />
                    <div
                      className="pointer-events-none absolute top-[-7px] h-[22px] w-[22px] -ml-[11px] rounded-full bg-white shadow-[0_0_0_2px_var(--green)]"
                      style={{ left: `${scoreMin}%` }}
                    />
                    <input
                      id="min-match-range"
                      type="range"
                      min={0}
                      max={100}
                      value={scoreMin}
                      onChange={(e) => update("ai", "show_min_score", Number(e.target.value))}
                      className="absolute inset-0 h-6 -top-2 w-full cursor-pointer opacity-0"
                    />
                  </div>
                </div>
              </section>

              {/* Card 2: Daily search — exact 12_App_Settings */}
              <section className="rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[17px] lg:text-[16px] min-[1440px]:text-[17px]">Daily search</h2>
                <div className="mt-2">
                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <b className="block text-[15px] font-semibold text-[var(--ink)]">Run every morning</b>
                      <div className="text-[13px] text-[var(--grey)]">Fresh jobs ready when you wake up</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="rounded-full border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)]">
                        7:00 AM
                      </span>
                      <ToggleSwitch
                        label="Run every morning"
                        checked={cfg.schedule?.daily_run ?? true}
                        onChange={(v) => setSchedule("daily_run", v)}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-3.5">
                    <div>
                      <b className="block text-[15px] font-semibold text-[var(--ink)]">Include remote jobs</b>
                      <div className="text-[13px] text-[var(--grey)]">Remote listings matching your stack alongside city matches</div>
                    </div>
                    <ToggleSwitch
                      label="Include remote jobs"
                      checked={cfg.search.remote_ok}
                      onChange={(v) => update("search", "remote_ok", v)}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-3.5">
                    <div>
                      <b className="block text-[15px] font-semibold text-[var(--ink)]">Hide jobs above my experience</b>
                      <div className="text-[13px] text-[var(--grey)]">
                        Filters out senior/staff roles above your years{(cfg.search.seniority_filter ?? true) && cfg.profile.experience_years == null ? " (add years above for accuracy)" : ""}
                      </div>
                    </div>
                    <ToggleSwitch
                      label="Hide jobs above my experience"
                      checked={cfg.search.seniority_filter ?? true}
                      onChange={(v) => update("search", "seniority_filter", v)}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-3.5">
                    <div>
                      <b className="block text-[15px] font-semibold text-[var(--ink)]">Only recent job posts (days)</b>
                      <div className="text-[13px] text-[var(--grey)]">Skip stale listings older than this many days</div>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={cfg.search.max_job_age_days}
                      onChange={(e) => update("search", "max_job_age_days", Number(e.target.value))}
                      className="focus-ring h-10 w-24 rounded-[12px] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] px-3 text-center text-[15px] tabular-nums"
                    />
                  </div>
                </div>
              </section>

              {/* Card 3: Notifications — exact 12_App_Settings */}
              <section className="rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-5">
                <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)] sm:text-[17px] lg:text-[16px] min-[1440px]:text-[17px]">Notifications</h2>
                <div className="mt-2">
                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <b className="block text-[15px] font-semibold text-[var(--ink)]">Morning shortlist email</b>
                      <div className="text-[13px] text-[var(--grey)]">When ApplyAlter finds strong new matches for you</div>
                    </div>
                    <ToggleSwitch
                      label="Morning shortlist email"
                      checked={cfg.schedule?.email_digest ?? true}
                      onChange={(v) => setSchedule("email_digest", v)}
                    />
                  </div>
                  <p className="border-t border-[var(--line)] pt-3 text-[12px] text-[var(--grey)]">
                    Accounts not opened for 14 days are paused automatically until you log in again.
                  </p>
                </div>
              </section>

              {/* Job sources */}
              <Section
                id="sources"
                icon={<Radar />}
                title="Where your jobs come from"
                desc="Every site ApplyAlter searches for you, with a link to each, and the sites it can't search. Open to configure."
              >
                <SafeSection name="Job sources">
                  <SourcesPanel
                    cfg={cfg}
                    set={setSources}
                    tagInput={(value, onChange, placeholder) => (
                      <TagInput value={value} onChange={onChange} placeholder={placeholder} />
                    )}
                  />
                </SafeSection>
              </Section>

              {/* Bottom right actions */}
              <div className="flex justify-end gap-2.5 pt-1">
                <Button variant="secondary" onClick={discard} disabled={!dirty || saving}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={save} loading={saving} disabled={!dirty}>
                  Save changes
                </Button>
              </div>
            </div>
          )}

          {tab === "apply" && (
            <div className="space-y-[14px]">
              <SafeSection name="Apply profile">
                <ApplyProfileCard />
              </SafeSection>
              <SafeSection name="Saved answers">
                <SavedAnswersCard />
              </SafeSection>
            </div>
          )}
        </div>
      </div>

      {/* sticky save bar */}
      <div
        className={`fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 transition-all lg:right-8 lg:bottom-6 lg:left-[calc(6rem+2rem)] ${dirty ? "translate-y-0 opacity-100" : "pointer-events-none invisible translate-y-4 opacity-0"}`}
      >
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-[22px] bg-[var(--surface)] px-5 py-3 shadow-[0_12px_36px_rgba(36,65,74,0.16),0_0_0_1px_var(--line)]">
          <span className="text-[14px] text-[var(--grey)]">You have unsaved changes</span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={discard} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" /> Cancel
            </Button>
            <Button variant="primary" onClick={save} loading={saving}>
              <Check className="h-4 w-4" /> Save changes
            </Button>
          </div>
        </div>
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
  const [viewRev, setViewRev] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .resume()
      .then((r) => {
        const found = r.characters > 0;
        setStatus({ found, name: r.name });
        setResumeText(r.text || "");
        if (found) {
          setInfo({ name: r.name || "resume", chars: r.characters, preview: r.preview });
        }
      })
      .catch(() => {});
  }, [refreshKey]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const r = await api.uploadResume(file);
      setInfo({ name: r.saved_as, chars: r.characters, preview: r.preview });
      setStatus({ found: true, name: r.saved_as });
      setViewRev((v) => v + 1);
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
      setViewRev((v) => v + 1);
      setEditingText(false);
      if (!r.personalized) toast("Resume text saved");
      onUploaded?.(r.personalized);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSavingText(false);
    }
  }

  const viewHref = `/api/resume/view?v=${viewRev}`;
  const [preview, setPreview] = useState(false);

  return (
    <Section
      icon={<FileText />}
      title="Resume"
      desc={!status ? "Upload a PDF, TXT or MD file, or paste the text" : status.found ? `Saved${status.name ? `: ${status.name}` : ""}` : "No resume yet: upload one to get matched"}
      defaultOpen={!!status && !status.found}
    >
      {status?.found && info && !editingText ? (
        /* The saved file as one card: click it to preview here; drop a new file on it to replace it. */
        <div
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) upload(f);
          }}
          className={`flex flex-col gap-3 rounded-2xl border p-3 transition sm:flex-row sm:items-center ${
            drag ? "border-foreground bg-accent-soft" : "border-border"
          }`}
        >
          <button
            type="button"
            onClick={() => setPreview(true)}
            className="focus-ring group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 text-left"
            title="Preview resume"
          >
            <span className="flex h-12 w-10 shrink-0 flex-col items-center justify-end rounded-md border border-border bg-surface pb-1 shadow-[var(--shadow)]">
              <span className="rounded-sm bg-danger px-1 text-[9px] leading-3.5 font-bold text-[var(--background)] uppercase">{fileExt(info.name)}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold group-hover:underline">{uploading ? "Uploading..." : info.name}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                <Check className="h-3.5 w-3.5 text-success" /> Read {info.chars.toLocaleString()} characters · Click to preview
              </span>
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-2 border-t border-border pt-3 sm:border-0 sm:pt-0">
            <Button size="sm" variant="secondary" className="flex-1 sm:flex-none" loading={uploading} onClick={() => inputRef.current?.click()}>
              <CloudUpload className="h-3.5 w-3.5" /> Replace
            </Button>
            <Button size="sm" variant="ghost" className="flex-1 sm:flex-none" onClick={() => setEditingText(true)}>
              <Pencil className="h-3.5 w-3.5" /> Edit text
            </Button>
          </div>
        </div>
      ) : editingText ? (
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
          <p className="mt-1 text-xs text-muted">PDF, TXT or MD</p>
          <button
            type="button"
            onClick={(e) => (e.stopPropagation(), setEditingText(true))}
            className="mt-3 text-xs font-medium text-muted underline hover:text-foreground"
          >
            or paste the text instead
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // picking the same file again still uploads
          if (f) upload(f);
        }}
      />

      {!editingText && (
        <p className="mt-3 text-xs text-muted">
          Want a cleaner resume?{" "}
          <Link href="/score?tab=builder" className="font-medium text-foreground underline">
            Open the Resume Builder
          </Link>
        </p>
      )}

      {preview && info && <FilePreview src={viewHref} name={info.name} onClose={() => setPreview(false)} />}
    </Section>
  );
}

/** Every settings block is an accordion row: the page is a short list of headings, open the one you need. */
function Section({
  icon,
  title,
  desc,
  id,
  defaultOpen = false,
  children,
}: {
  icon: ReactNode;
  title: string;
  desc?: string;
  id?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Accordion id={id} icon={icon} title={title} desc={desc} defaultOpen={defaultOpen}>
      {children}
    </Accordion>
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
  "focus-ring h-11 w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] px-[13px] text-[15px] text-[var(--ink)] transition placeholder:text-[var(--grey)]/70 focus:border-[var(--green)] dark:border-border";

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
      ? "bg-surface-2 text-foreground"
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

function ToggleSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`focus-ring relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors ${
        checked ? "bg-[var(--green)]" : "bg-[var(--border-strong)] dark:bg-[var(--border)]"
      }`}
    >
      <span
        className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-all ${
          checked ? "left-[21px]" : "left-[3px]"
        }`}
      />
    </button>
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

/** "resume.pdf" -> "PDF" for the little file icon. */
function fileExt(name: string) {
  const m = /\.([a-z0-9]{1,4})$/i.exec(name);
  return m ? m[1] : "file";
}
