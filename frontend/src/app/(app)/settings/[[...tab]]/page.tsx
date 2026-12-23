"use client";

import { Check, ClipboardList, FileText, Radar, RotateCcw, Search, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ApplyProfileCard } from "@/components/ApplyProfileCard";
import { SettingsSkeleton } from "@/components/PageSkeletons";
import { SavedAnswersCard } from "@/components/SavedAnswersCard";
import { swalConfirm, useToast } from "@/components/Toast";
import { Accordion } from "@/components/Accordion";
import { Button, ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import type { AppConfig, DailyStatus } from "@/lib/types";
import { DailySearchCard, scheduleOf } from "@/components/DailySearchCard";
import { TipsSetting } from "@/components/TipsEmails";
import { SafeSection } from "@/components/SafeSection";
import { TagInput } from "@/components/TagInput";
import { displayName, useUser } from "@/components/Nav";

type SettingsTab = "profile" | "apply" | "search";

const isSettingsTab = (v: string): v is SettingsTab => v === "profile" || v === "apply" || v === "search";

const TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "profile", label: "Profile", icon: <User className="h-4 w-4" /> },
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
      if (hash === "#sources") return window.location.replace("/portals"); // job sources have their own page
      const seg = pathname.replace(/^\/settings\/?/, "").split("/")[0];
      const legacy: Record<string, SettingsTab> = { "#apply": "apply", "#search": "search" };
      const t: SettingsTab = isSettingsTab(seg) ? seg : legacy[hash] ?? "profile";
      const keepHash = legacy[hash] ? "" : hash;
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

  /* The daily-search card saves on its own (PUT /api/daily); copy what it saved into this form and its saved copy,
     so the form's Save neither undoes it nor counts it as an unsaved change. */
  function syncSchedule(s: DailyStatus) {
    const schedule = scheduleOf(s);
    setCfg((c) => (c ? { ...c, schedule } : c));
    setSavedCfg((c) => (c ? { ...c, schedule } : c));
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
              <b>These are starter settings.</b> Upload your resume on the{" "}
              <Link href="/score" className="font-semibold underline">
                Resume page
              </Link>{" "}
              to auto-fill your role and skills, or adjust them under{" "}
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
              <MovedCard
                icon={<FileText />}
                title="Your resume"
                desc="Upload, replace or edit your resume, and check it for mistakes, on the Resume page."
                href="/score"
                cta="Open Resume"
              />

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
                  <Link
                    href="/score"
                    className="focus-ring btn-press btn-press-fill inline-flex min-h-[40px] items-center rounded-[12px] px-4 text-[14px] font-bold"
                  >
                    Upload resume
                  </Link>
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
                  <DailySearchCard variant="settings" onChange={syncSchedule} />
                  <TipsSetting />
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

              {/* Job sources live on their own page (sites we search for you, sites to search yourself, alert emails) */}
              <MovedCard
                id="sources"
                icon={<Radar />}
                title="Where your jobs come from"
                desc="The sites ApplyAlter searches for you, the ones you can search yourself, and job-alert emails: all on Job sources."
                href="/portals"
                cta="Open Job sources"
              />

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
/** A short card pointing to the page where something now lives (one job, one place). */
function MovedCard({ id, icon, title, desc, href, cta }: { id?: string; icon: ReactNode; title: string; desc: string; href: string; cta: string }) {
  return (
    <section
      id={id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mint)] text-[var(--ink)] [&>svg]:h-4 [&>svg]:w-4">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="m-0 text-[15px] font-semibold text-[var(--ink)]">{title}</h2>
          <p className="mt-0.5 text-[13px] text-[var(--grey)]">{desc}</p>
        </div>
      </div>
      <Link href={href} className="focus-ring btn-press inline-flex min-h-[38px] items-center rounded-[12px] px-4 text-[14px] font-bold">
        {cta} →
      </Link>
    </section>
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
  "focus-ring h-11 w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] px-[13px] text-[15px] text-[var(--ink)] transition placeholder:text-[var(--grey)] focus:border-[var(--green)] dark:border-border";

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

function ToggleSwitch({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`focus-ring relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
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

