"use client";

import { AlarmClock, Check, ClipboardList, CloudUpload, ExternalLink, FileText, Radar, RotateCcw, Search, User, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ApplyProfileCard } from "@/components/ApplyProfileCard";
import { SavedAnswersCard } from "@/components/SavedAnswersCard";
import { ResumeCheck } from "@/components/ResumeCheck";
import { SourcesPanel } from "@/components/SourcesPanel";
import { swalConfirm, useToast } from "@/components/Toast";
import { Accordion } from "@/components/Accordion";
import { Button, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AppConfig } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

type SettingsTab = "profile" | "apply" | "search";

const TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "profile", label: "Profile & Resume", icon: <User className="h-4 w-4" /> },
  { id: "apply", label: "Apply profile", icon: <ClipboardList className="h-4 w-4" /> },
  { id: "search", label: "Job Search", icon: <Search className="h-4 w-4" /> },
];

export default function SettingsPage() {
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

  useEffect(() => {
    const syncHash = () => {
      const h = window.location.hash;
      if (h === "#apply") setTab("apply");
      else if (h === "#sources") setTab("search");
      else if (h === "#billing") window.location.replace("/account#coins"); // coins and payments moved to Account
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
    return error ? (
      <ErrorBox message={error} />
    ) : (
      <div className="space-y-6">
        <Skeleton className="h-8 w-40" />
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-48 !rounded-2xl" />)}
      </div>
    );
  }

  const setSources = (patch: Partial<AppConfig["sources"]>) =>
    (Object.entries(patch) as [keyof AppConfig["sources"], unknown][]).forEach(([k, v]) => update("sources", k, v));

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Manage your resume and job preferences." />
      <ErrorBox message={error} />

      {/* every tab visible: two by two on phones, one row from sm up */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-border pb-3 sm:flex sm:flex-wrap">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`focus-ring flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center text-sm font-medium transition sm:min-h-0 sm:justify-start sm:px-3.5 ${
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
            <div className="mt-6 border-t border-border pt-5">
              <p className="text-sm font-semibold">For referrals</p>
              <p className="mb-4 text-sm text-muted">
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
        <div className="space-y-6">
          {cfg.search.keywords.length === 0 && cfg.search.skills.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-surface p-4 sm:p-5">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Your search is empty</p>
                <p className="mt-0.5 text-sm text-muted">
                  Upload your resume and ApplyAlter fills your role, skills and experience from it. Or type them below.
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
          <Section defaultOpen icon={<Search />} title="What to search" desc="Roles, cities and filters for your daily search">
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

          <Section defaultOpen icon={<AlarmClock />} title="Daily search" desc="Your agent searches automatically every morning.">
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

          <div>
            <Section
              id="sources"
              icon={<Radar />}
              title="Where your jobs come from"
              desc="Every site ApplyAlter searches for you, with a link to each, and the sites it can't search. Open a group to see more."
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
          </div>
        </div>
      )}

      {tab === "apply" && (
        <div className="space-y-6">
          <SafeSection name="Apply profile">
            <ApplyProfileCard />
          </SafeSection>
          <SafeSection name="Saved answers">
            <SavedAnswersCard />
          </SafeSection>
        </div>
      )}

      {/* sticky save bar */}
      <div
        className={`fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 transition-all lg:right-8 lg:bottom-6 lg:left-[calc(16rem+2rem)] ${dirty ? "translate-y-0 opacity-100" : "pointer-events-none invisible translate-y-4 opacity-0"}`}
      >
        <div className="card mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 px-5 py-3" style={{ boxShadow: "var(--shadow-lg)" }}>
          <span className="text-sm text-muted">You have unsaved changes</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={discard} disabled={saving}>
              <RotateCcw className="h-3.5 w-3.5" /> Discard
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

  return (
    <Section
      icon={<FileText />}
      title="Resume"
      desc={!status ? "Upload a PDF, TXT or MD file, or paste the text" : status.found ? `Saved${status.name ? `: ${status.name}` : ""}` : "No resume yet: upload one to get matched"}
      defaultOpen={!!status && !status.found}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {status &&
          (status.found ? (
            <a
              href={viewHref}
              target="_blank"
              rel="noopener noreferrer"
              title="Open uploaded resume in a new tab"
              className="focus-ring inline-flex max-w-full items-center gap-1.5 rounded-full bg-neutral-500/10 px-3 py-1 text-xs font-medium text-neutral-700 transition hover:bg-neutral-500/20 hover:underline dark:text-neutral-300"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Loaded: {status.name ?? "resume"}</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
            </a>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-500/10 px-3 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300">
              <X className="h-3.5 w-3.5" />
              No resume yet
            </span>
          ))}
        <div className="flex flex-wrap gap-2">
          {status?.found && (
            <a
              href={viewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-surface-2"
            >
              <ExternalLink className="h-3.5 w-3.5" /> View resume
            </a>
          )}
          <Link href="/score?tab=builder" className="focus-ring inline-flex h-8 items-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-surface-2">
            Open Resume Builder
          </Link>
          <Button size="sm" variant="secondary" onClick={() => setEditingText((v) => !v)}>
            {editingText ? "Back to file upload" : status?.found ? "Edit resume text" : "Paste resume text"}
          </Button>
        </div>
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
          <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted">
            <a
              href={viewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex items-center gap-1 text-foreground underline hover:opacity-80"
              title="Open resume in a new tab"
            >
              {info.name} <ExternalLink className="h-3 w-3" />
            </a>
            <span>· {info.chars.toLocaleString()} characters read</span>
          </p>
          <p className="mt-2 line-clamp-4 text-xs leading-relaxed whitespace-pre-line">{info.preview}</p>
        </div>
      )}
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
