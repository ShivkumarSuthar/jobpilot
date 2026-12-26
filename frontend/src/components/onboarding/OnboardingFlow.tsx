"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudUpload,
  FileText,
  Gift,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { useToast } from "@/components/Toast";
import { api, openVerifyModal } from "@/lib/api";
import type { AppConfig, ApplyProfile, Stats, User, YesNo } from "@/lib/types";

const ROLE_CHIPS = [
  "Frontend Developer",
  "Backend Developer",
  "Full Stack Developer",
  "Data Analyst",
  "Product Manager",
  "UI/UX Designer",
  "QA / SDET",
  "DevOps Engineer",
];

const CITY_CHIPS = ["Bengaluru", "Pune", "Hyderabad", "Delhi NCR", "Mumbai", "Chennai"];

const EXP_LEVELS = [
  { id: "fresher", label: "Fresher", sub: "0 yrs / Intern", years: 0 },
  { id: "junior", label: "Junior", sub: "1–2 yrs", years: 2 },
  { id: "mid", label: "Mid-level", sub: "3–5 yrs", years: 4 },
  { id: "senior", label: "Senior", sub: "5+ yrs", years: 7 },
] as const;

const NOTICE_OPTIONS = [
  { label: "Immediate", days: 0 },
  { label: "15 days", days: 15 },
  { label: "30 days", days: 30 },
  { label: "60 days", days: 60 },
  { label: "90 days", days: 90 },
] as const;

type Step = 1 | 2 | 3;

export function onboardingSkipKey(userId: number) {
  return `aa_onboarding_skip:${userId}`;
}

function emptyApplyProfile(): ApplyProfile {
  return {
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    city: "",
    state: "",
    postal_code: "",
    address_line: "",
    country: "India",
    linkedin: "",
    github: "",
    portfolio: "",
    current_company: "",
    current_title: "",
    experience_years: "",
    notice_period_days: "",
    current_ctc_lpa: "",
    expected_ctc_lpa: "",
    relocate: "",
    degree: "",
    college: "",
    graduation_year: "",
    graduation_month: "",
    work_authorized: "",
    needs_sponsorship: "",
    office_ok: "",
    shifts_ok: "",
    has_laptop: "",
    bond_ok: "",
    skill_years: [],
  };
}

function mergeProfile(base: ApplyProfile, suggested: ApplyProfile): ApplyProfile {
  const out: ApplyProfile = { ...base, skill_years: base.skill_years ?? [] };
  (Object.keys(out) as (keyof ApplyProfile)[]).forEach((k) => {
    if (k === "skill_years") return;
    const cur = out[k];
    const sug = suggested[k];
    if ((cur === "" || cur === undefined || cur === null) && sug !== "" && sug !== undefined && sug !== null) {
      // @ts-expect-error key-correlated assignment across ApplyProfile scalars
      out[k] = sug;
    }
  });
  if ((!out.skill_years || out.skill_years.length === 0) && Array.isArray(suggested.skill_years)) {
    out.skill_years = suggested.skill_years.slice(0, 6);
  }
  return out;
}

function expIdFromYears(y: number | "" | null | undefined): (typeof EXP_LEVELS)[number]["id"] {
  if (y === "" || y === null || y === undefined) return "junior";
  if (y <= 0) return "fresher";
  if (y <= 2) return "junior";
  if (y <= 5) return "mid";
  return "senior";
}

function YesNoPills({
  label,
  value,
  onChange,
}: {
  label: string;
  value: YesNo;
  onChange: (v: YesNo) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[13px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
      <span className="text-[13.5px] font-semibold text-[var(--ink)]">{label}</span>
      <div className="inline-flex shrink-0 gap-1.5">
        {(["yes", "no"] as const).map((opt) => {
          const active = value === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(active ? "" : opt)}
              className={`focus-ring rounded-full px-3 py-1 text-[12px] font-bold capitalize transition ${
                active
                  ? "bg-[var(--deep)] text-[var(--mint)]"
                  : "border border-[var(--line)] bg-[var(--background)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OnboardingFlow() {
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>(1);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profile, setProfile] = useState<ApplyProfile>(emptyApplyProfile);
  const [suggestedFromResume, setSuggestedFromResume] = useState(false);

  // Step 1: resume
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pastedText, setPastedText] = useState("");
  const [resumeUploaded, setResumeUploaded] = useState(false);
  const [resumeName, setResumeName] = useState("");

  // Step 2: targeting
  const [roles, setRoles] = useState<string[]>([]);
  const [roleDraft, setRoleDraft] = useState("");
  const [expLevel, setExpLevel] = useState<(typeof EXP_LEVELS)[number]["id"]>("junior");
  const [cities, setCities] = useState<string[]>([]);
  const [cityDraft, setCityDraft] = useState("");
  const [remoteOk, setRemoteOk] = useState(true);

  // Step 3: skill years draft
  const [skillName, setSkillName] = useState("");
  const [skillYears, setSkillYears] = useState("");
  const [saving, setSaving] = useState(false);

  const hydrate = useCallback(async () => {
    try {
      const [meRes, statsRes, cfgRes, profRes] = await Promise.all([
        api.me(),
        api.stats(),
        api.config(),
        api.applyProfile().catch(() => null),
      ]);
      setUser(meRes);
      setStats(statsRes);
      setConfig(cfgRes);
      setResumeUploaded(!!statsRes.resume_found);
      if (statsRes.resume_found) setResumeName("Current resume on file");

      const kw = (cfgRes.search?.keywords ?? []).filter(Boolean);
      const locs = (cfgRes.search?.locations ?? []).filter(Boolean);
      setRoles(kw);
      setCities(locs);
      setRemoteOk(cfgRes.search?.remote_ok ?? true);
      setSuggestedFromResume(!!cfgRes.meta?.from_resume);

      if (profRes) {
        const merged = mergeProfile(profRes.profile ?? emptyApplyProfile(), profRes.suggested ?? emptyApplyProfile());
        if (!merged.email && meRes.email) merged.email = meRes.email;
        setProfile(merged);
        const y = merged.experience_years !== "" ? merged.experience_years : cfgRes.profile?.experience_years;
        setExpLevel(expIdFromYears(y));
      } else {
        setExpLevel(expIdFromYears(cfgRes.profile?.experience_years));
        setProfile((prev) => ({ ...prev, email: prev.email || meRes.email }));
      }
    } catch {
      /* AccessGate handles auth errors */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const extractedTags = useMemo(() => {
    const tags: string[] = [];
    if (profile.current_title) tags.push(profile.current_title);
    else if (roles[0]) tags.push(roles[0]);
    if (profile.experience_years !== "") tags.push(`${profile.experience_years} yrs exp`);
    for (const s of profile.skill_years ?? []) {
      if (s.skill) tags.push(s.skill);
      if (tags.length >= 6) break;
    }
    if (profile.city && tags.length < 7) tags.push(profile.city);
    return tags.length > 0 ? tags : ["Frontend Dev", "2 yrs exp", "React", "TypeScript", "Bengaluru"];
  }, [profile, roles]);

  async function refreshAfterResume(fileLabel: string, personalizedKeywords?: string[]) {
    setResumeUploaded(true);
    setResumeName(fileLabel);
    if (personalizedKeywords && personalizedKeywords.length > 0) {
      setRoles(personalizedKeywords.slice(0, 5));
      setSuggestedFromResume(true);
    }
    try {
      const [cfgRes, profRes, statsRes] = await Promise.all([
        api.config(),
        api.applyProfile(),
        api.stats(),
      ]);
      setConfig(cfgRes);
      setStats(statsRes);
      if (!personalizedKeywords?.length && cfgRes.search?.keywords?.length) {
        setRoles(cfgRes.search.keywords.slice(0, 5));
        setSuggestedFromResume(!!cfgRes.meta?.from_resume);
      }
      if (cfgRes.search?.locations?.length && cities.length === 0) {
        setCities(cfgRes.search.locations.slice(0, 5));
      }
      const merged = mergeProfile(profRes.profile, profRes.suggested);
      setProfile(merged);
      if (merged.experience_years !== "") setExpLevel(expIdFromYears(merged.experience_years));
    } catch {
      /* keep current local state */
    }
  }

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("Resume file must be under 5 MB.", "error");
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadResume(file);
      await refreshAfterResume(file.name, res.personalized?.keywords);
      toast(
        res.personalized?.keywords?.length
          ? `Resume read — suggested: ${res.personalized.keywords.join(", ")}`
          : "Resume uploaded — details extracted",
      );
      setStep(2);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not upload resume", "error");
    } finally {
      setUploading(false);
    }
  }

  async function handleSavePasted() {
    if (pastedText.trim().length < 50) {
      toast("Paste at least 50 characters from your resume.", "error");
      return;
    }
    setUploading(true);
    try {
      const res = await api.saveResumeText(pastedText.trim());
      await refreshAfterResume("Pasted resume", res.personalized?.keywords);
      setPasteMode(false);
      toast("Resume saved — details extracted");
      setStep(2);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save resume", "error");
    } finally {
      setUploading(false);
    }
  }

  function toggleItem(list: string[], setList: (v: string[]) => void, value: string) {
    const clean = value.trim();
    if (!clean) return;
    const exists = list.some((x) => x.toLowerCase() === clean.toLowerCase());
    setList(exists ? list.filter((x) => x.toLowerCase() !== clean.toLowerCase()) : [...list, clean]);
  }

  function addDraft(draft: string, setDraft: (s: string) => void, list: string[], setList: (v: string[]) => void) {
    const clean = draft.trim().replace(/,+$/, "");
    if (!clean) return;
    if (!list.some((x) => x.toLowerCase() === clean.toLowerCase())) setList([...list, clean]);
    setDraft("");
  }

  function skipOnboarding() {
    try {
      if (user?.id) localStorage.setItem(onboardingSkipKey(user.id), String(Date.now()));
    } catch {
      /* ignore storage errors */
    }
    router.replace("/dashboard");
  }

  function setField<K extends keyof ApplyProfile>(key: K, val: ApplyProfile[K]) {
    setProfile((prev) => ({ ...prev, [key]: val }));
  }

  function addSkillYear() {
    const clean = skillName.trim();
    const yrs = Number(skillYears);
    if (!clean || !Number.isFinite(yrs) || yrs < 0 || yrs > 50) {
      toast("Enter a skill name and valid years (0–50).", "error");
      return;
    }
    const existing = (profile.skill_years ?? []).filter((s) => s.skill.toLowerCase() !== clean.toLowerCase());
    setField("skill_years", [...existing, { skill: clean, years: yrs }].slice(0, 12));
    setSkillName("");
    setSkillYears("");
  }

  async function savePreferencesAndFinish(startScan: boolean) {
    if (roles.length === 0) {
      toast("Pick at least one target job role.", "error");
      setStep(2);
      return;
    }
    setSaving(true);
    try {
      const chosenExp = EXP_LEVELS.find((l) => l.id === expLevel);
      const expYrs =
        profile.experience_years !== "" && expIdFromYears(profile.experience_years) === expLevel
          ? profile.experience_years
          : (chosenExp?.years ?? 2);

      // 1) Save search targeting (role, cities, remote, seniority filter)
      const freshCfg = config ?? (await api.config());
      await api.saveConfig({
        ...freshCfg,
        profile: {
          ...freshCfg.profile,
          experience_years: Number(expYrs),
          min_salary_lpa: profile.expected_ctc_lpa !== "" ? Number(profile.expected_ctc_lpa) : freshCfg.profile.min_salary_lpa,
        },
        search: {
          ...freshCfg.search,
          keywords: roles,
          locations: cities,
          remote_ok: remoteOk,
          seniority_filter: true,
        },
      });

      // 2) Save full ApplyProfile (notice, CTC, work auth, sponsorship, relocate, links, skill_years)
      const profPayload: ApplyProfile = {
        ...profile,
        city: profile.city || cities[0] || "",
        experience_years: expYrs,
      };
      await api.saveApplyProfile(profPayload);

      try {
        if (user?.id) localStorage.setItem(onboardingSkipKey(user.id), String(Date.now()));
      } catch {
        /* ignore */
      }

      // 3) Kick off first live scan immediately when the account is already verified.
      if (startScan && user && !user.next_step) {
        api.startRun(false).catch(() => {});
        toast("Profile saved — finding matching jobs for you!");
      } else {
        toast("Profile saved — welcome to ApplyAlter!");
      }
      router.replace("/dashboard");
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save your setup", "error");
    } finally {
      setSaving(false);
    }
  }

  function handleVerifyClick() {
    openVerifyModal({
      step: user?.next_step ?? "verify_email",
      autoRuns: false,
      onVerified: async () => {
        try {
          const fresh = await api.me();
          setUser(fresh);
          const freshStats = await api.stats();
          setStats(freshStats);
          toast("Verified! Your free welcome Sparks are unlocked.");
        } catch {
          /* ignore */
        }
      },
    });
  }

  const isVerified = !!user && !user.next_step;
  const chosenLevelObj = EXP_LEVELS.find((l) => l.id === expLevel) ?? EXP_LEVELS[1];

  const stepsMeta = [
    { id: 1 as Step, label: "Resume" },
    { id: 2 as Step, label: "Role & Cities" },
    { id: 3 as Step, label: "Auto-Apply & Sparks" },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Minimal focused top bar */}
      <header className="sticky top-0 z-20 flex h-[70px] items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--surface)]/95 px-4 backdrop-blur sm:px-8 lg:px-12">
        <Link href="/dashboard" className="focus-ring inline-flex shrink-0 items-center rounded-md">
          <BrandLockup iconSize={28} textClassName="text-[17px]" />
        </Link>

        <nav aria-label="Setup steps" className="hidden items-center gap-3 md:flex">
          {stepsMeta.map((s, idx) => {
            const done = step > s.id;
            const active = step === s.id;
            return (
              <div key={s.id} className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`focus-ring inline-flex items-center gap-2 rounded-full px-2 py-1 text-[13px] font-bold transition ${
                    active ? "text-[var(--ink)]" : done ? "text-[var(--accent)]" : "text-[var(--muted)]"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-extrabold ${
                      active
                        ? "bg-[var(--deep)] text-[var(--mint)]"
                        : done
                          ? "bg-[var(--green)] text-white"
                          : "bg-[var(--surface-2)] text-[var(--muted)]"
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : s.id}
                  </span>
                  {s.label}
                </button>
                {idx < stepsMeta.length - 1 && (
                  <span className={`h-0.5 w-8 rounded-full ${step > s.id ? "bg-[var(--green)]" : "bg-[var(--line)]"}`} />
                )}
              </div>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-semibold text-[var(--muted)] md:hidden">Step {step} of 3</span>
          <button
            type="button"
            onClick={skipOnboarding}
            className="focus-ring rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-semibold text-[var(--muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
          >
            Skip for now
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1180px] flex-1 items-center px-4 py-8 sm:px-6 lg:px-8">
        {loading ? (
          <div className="grid w-full gap-6 lg:grid-cols-[1.42fr_0.86fr]">
            <div className="h-[520px] animate-pulse rounded-[24px] border border-[var(--line)] bg-[var(--surface)]" />
            <div className="hidden h-[520px] animate-pulse rounded-[24px] bg-[var(--surface-2)] lg:block" />
          </div>
        ) : (
          <div className="grid w-full gap-6 lg:grid-cols-[1.42fr_0.86fr] lg:items-stretch">
            {/* ------------------------------------------------------------------ STEP 1: RESUME */}
            {step === 1 && (
              <>
                <section className="flex flex-col rounded-[26px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-9 lg:p-10">
                  <span className="inline-flex w-fit items-center rounded-full bg-[var(--mint)] px-3 py-1 text-[12px] font-bold text-[var(--ink)]">
                    Onboarding · Step 1 of 3 (~20 sec)
                  </span>
                  <h1 className="mt-3.5 text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[36px]">
                    Start with your resume
                  </h1>
                  <p className="mt-2.5 max-w-[540px] text-[15px] leading-[1.5] text-[var(--muted)]">
                    We read your skills, experience level, and contact links so your matches and autofill profile are
                    ready from minute one — no random Senior or Lead roles.
                  </p>

                  {resumeUploaded && !pasteMode ? (
                    <div className="mt-6 flex items-center justify-between gap-4 rounded-[18px] border border-[var(--green)]/30 bg-[var(--success-soft)]/60 p-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--green)] text-white">
                          <Check className="h-5 w-5" />
                        </span>
                        <div>
                          <b className="block text-[14.5px] text-[var(--ink)]">{resumeName || "Resume ready"}</b>
                          <span className="text-[12.5px] text-[var(--muted)]">
                            Extracted fields pre-filled in Steps 2 &amp; 3.
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="focus-ring rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--ink)]"
                      >
                        Replace
                      </button>
                    </div>
                  ) : null}

                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    onChange={(e) => void handleFile(e.target.files?.[0])}
                  />

                  {!pasteMode ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(true);
                      }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOver(false);
                        void handleFile(e.dataTransfer.files?.[0]);
                      }}
                      className={`mt-6 flex flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed px-6 py-11 text-center transition ${
                        dragOver
                          ? "border-[var(--green)] bg-[var(--accent-soft)]"
                          : "border-[var(--green)]/70 bg-[var(--accent-soft)]/45"
                      }`}
                    >
                      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--green)] text-[var(--mint)]">
                        <CloudUpload className="h-7 w-7" />
                      </span>
                      <div>
                        <b className="block text-[17.5px] text-[var(--ink)]">Drop your resume PDF or DOCX here</b>
                        <span className="mt-1 block text-[13.5px] text-[var(--muted)]">
                          Max 5 MB · Single-column ATS resumes work best
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileRef.current?.click()}
                        className="focus-ring mt-1 inline-flex h-10 items-center rounded-[12px] bg-[var(--deep)] px-5 text-[14px] font-bold text-[var(--off)] transition hover:bg-[var(--deep-hover)] disabled:opacity-60"
                      >
                        {uploading ? "Reading resume…" : "Choose file"}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-6 rounded-[18px] border border-[var(--line)] bg-[var(--background)] p-4">
                      <label htmlFor="ob-paste" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                        Paste your resume text
                      </label>
                      <textarea
                        id="ob-paste"
                        rows={7}
                        value={pastedText}
                        onChange={(e) => setPastedText(e.target.value)}
                        placeholder="Paste your LinkedIn About / Resume experience, education, and skills here…"
                        className="focus-ring w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3 text-[13.5px] leading-[1.45]"
                      />
                      <div className="mt-3 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPasteMode(false)}
                          className="focus-ring rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-semibold text-[var(--muted)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => void handleSavePasted()}
                          className="focus-ring rounded-[10px] bg-[var(--green)] px-4 py-2 text-[13px] font-bold text-white disabled:opacity-60"
                        >
                          {uploading ? "Saving…" : "Save & continue"}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setPasteMode((v) => !v)}
                      className="focus-ring flex items-center gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--background)] px-4 py-3 text-left transition hover:border-[var(--border-strong)]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-2)] text-[var(--ink)]">
                        <FileText className="h-4 w-4" />
                      </span>
                      <span>
                        <b className="block text-[13.5px] text-[var(--ink)]">Paste resume text</b>
                        <span className="text-[12px] text-[var(--muted)]">Copy-paste from Word or LinkedIn</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="focus-ring flex items-center gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--background)] px-4 py-3 text-left transition hover:border-[var(--border-strong)]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-2)] text-[var(--ink)]">
                        <Sparkles className="h-4 w-4" />
                      </span>
                      <span>
                        <b className="block text-[13.5px] text-[var(--ink)]">Build one later</b>
                        <span className="text-[12px] text-[var(--muted)]">Pick role &amp; details manually first</span>
                      </span>
                    </button>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                    <span className="text-[12.5px] font-medium text-[var(--muted)]">
                      You can replace or edit your resume anytime.
                    </span>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="focus-ring inline-flex h-11 items-center gap-2 rounded-[12px] bg-[var(--green)] px-6 text-[14.5px] font-bold text-white transition hover:opacity-95"
                    >
                      Continue to preferences <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>

                <aside className="flex flex-col justify-between rounded-[26px] bg-[var(--deep)] p-8 text-[var(--off)] lg:p-9">
                  <div>
                    <p className="text-[11.5px] font-bold tracking-[0.06em] text-[var(--mint)] uppercase">
                      Why we ask first
                    </p>
                    <h2 className="mt-2.5 text-[25px] leading-[1.2] font-semibold tracking-[-0.02em] text-white">
                      Better details = real % match scores
                    </h2>
                    <ul className="mt-6 space-y-4">
                      {[
                        ["Auto-fills your search", "Extracts title, skills, and years of experience in seconds."],
                        ["Real facts only", "Never invents skills, degrees, or fake projects when tailoring."],
                        ["Filters wrong seniority", "Freshers won't see “Software Engineer III” or “Lead” roles."],
                        ["Powers Chrome extension", "Reuses your saved profile for 1-click career-page autofill."],
                      ].map(([t, d]) => (
                        <li key={t} className="flex items-start gap-3">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[var(--mint)]">
                            <Check className="h-3.5 w-3.5" />
                          </span>
                          <div>
                            <b className="block text-[14.5px] text-white">{t}</b>
                            <span className="text-[13px] leading-[1.4] text-[var(--on-deep-muted)]">{d}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 rounded-[16px] border border-white/15 bg-white/5 p-4">
                    <p className="text-[11px] font-bold tracking-[0.05em] text-[var(--mint)] uppercase">
                      {resumeUploaded ? "Extracted from your profile" : "Example extracted tags"}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {extractedTags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[var(--mint)]/15 px-2.5 py-1 text-[12px] font-semibold text-[var(--on-deep-faint)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </aside>
              </>
            )}

            {/* ------------------------------------------------------------------ STEP 2: TARGETING */}
            {step === 2 && (
              <>
                <section className="flex flex-col rounded-[26px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-9">
                  <span className="inline-flex w-fit items-center rounded-full bg-[var(--mint)] px-3 py-1 text-[12px] font-bold text-[var(--ink)]">
                    Onboarding · Step 2 of 3 (~15 sec)
                  </span>
                  <h1 className="mt-3 text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                    What jobs should we find?
                  </h1>
                  <p className="mt-2 text-[14.5px] text-[var(--muted)]">
                    Pick your target roles, experience level, and preferred cities — tweak anything anytime.
                  </p>

                  {/* Roles */}
                  <div className="mt-6">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label htmlFor="ob-role" className="text-[13.5px] font-bold text-[var(--ink)]">
                        Target role(s)
                      </label>
                      {suggestedFromResume && (
                        <span className="rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--success)]">
                          ✓ Suggested from resume
                        </span>
                      )}
                    </div>
                    <div className="flex min-h-[46px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2">
                      {roles.map((r) => (
                        <span
                          key={r}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--deep)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--mint)]"
                        >
                          {r}
                          <button
                            type="button"
                            aria-label={`Remove ${r}`}
                            onClick={() => setRoles((prev) => prev.filter((x) => x !== r))}
                            className="hover:opacity-75"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                      <input
                        id="ob-role"
                        value={roleDraft}
                        onChange={(e) => setRoleDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            addDraft(roleDraft, setRoleDraft, roles, setRoles);
                          }
                        }}
                        onBlur={() => addDraft(roleDraft, setRoleDraft, roles, setRoles)}
                        placeholder={roles.length ? "Add another…" : "e.g. Frontend Developer"}
                        className="min-w-[140px] flex-1 bg-transparent text-[14px] outline-none"
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {ROLE_CHIPS.map((r) => {
                        const on = roles.some((x) => x.toLowerCase() === r.toLowerCase());
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() => toggleItem(roles, setRoles, r)}
                            className={`focus-ring rounded-full border px-3 py-1 text-[12.5px] font-semibold transition ${
                              on
                                ? "border-[var(--green)] bg-[var(--mint)] text-[var(--ink)]"
                                : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                            }`}
                          >
                            {r}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Experience level */}
                  <div className="mt-5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-bold text-[var(--ink)]">Experience level</span>
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                        Filters wrong seniority
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {EXP_LEVELS.map((lvl) => {
                        const on = expLevel === lvl.id;
                        return (
                          <button
                            key={lvl.id}
                            type="button"
                            onClick={() => {
                              setExpLevel(lvl.id);
                              setField("experience_years", lvl.years);
                            }}
                            className={`focus-ring rounded-[13px] border px-3 py-3 text-center transition ${
                              on
                                ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                                : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
                            }`}
                          >
                            <b className="block text-[14px]">{lvl.label}</b>
                            <span className={`text-[11.5px] ${on ? "font-semibold text-[var(--mint)]" : "text-[var(--muted)]"}`}>
                              {lvl.sub}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cities + Remote */}
                  <div className="mt-5">
                    <label htmlFor="ob-city" className="mb-2 block text-[13.5px] font-bold text-[var(--ink)]">
                      Preferred cities
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {CITY_CHIPS.map((c) => {
                        const on = cities.some((x) => x.toLowerCase() === c.toLowerCase());
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => toggleItem(cities, setCities, c)}
                            className={`focus-ring rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition ${
                              on
                                ? "border-[var(--green)] bg-[var(--mint)] text-[var(--ink)]"
                                : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                            }`}
                          >
                            {c}
                          </button>
                        );
                      })}
                      <input
                        id="ob-city"
                        value={cityDraft}
                        onChange={(e) => setCityDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            addDraft(cityDraft, setCityDraft, cities, setCities);
                          }
                        }}
                        onBlur={() => addDraft(cityDraft, setCityDraft, cities, setCities)}
                        placeholder="+ Other city"
                        className="focus-ring h-8 w-[124px] rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-[12.5px]"
                      />
                    </div>
                    {cities.filter((c) => !CITY_CHIPS.includes(c)).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {cities
                          .filter((c) => !CITY_CHIPS.includes(c))
                          .map((c) => (
                            <span
                              key={c}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--ink)]"
                            >
                              {c}
                              <button
                                type="button"
                                onClick={() => setCities((prev) => prev.filter((x) => x !== c))}
                                aria-label={`Remove ${c}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                      </div>
                    )}

                    <button
                      type="button"
                      role="switch"
                      aria-checked={remoteOk}
                      onClick={() => setRemoteOk((v) => !v)}
                      className="focus-ring mt-3 flex w-full items-center justify-between rounded-[13px] border border-[var(--line)] bg-[var(--background)] px-4 py-2.5 text-left"
                    >
                      <span>
                        <b className="text-[13.5px] text-[var(--ink)]">Include Remote jobs</b>
                        <span className="ml-2 text-[12px] text-[var(--muted)]">India-friendly remote roles</span>
                      </span>
                      <span
                        className={`relative h-6 w-11 rounded-full transition ${
                          remoteOk ? "bg-[var(--green)]" : "bg-[var(--line)]"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                            remoteOk ? "left-[22px]" : "left-0.5"
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="focus-ring inline-flex h-11 items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 text-[14px] font-semibold text-[var(--ink)]"
                    >
                      <ArrowLeft className="h-4 w-4" /> Back
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (roles.length === 0) {
                          toast("Pick or type at least one target role.", "error");
                          return;
                        }
                        setStep(3);
                      }}
                      className="focus-ring inline-flex h-11 items-center gap-2 rounded-[12px] bg-[var(--green)] px-6 text-[14.5px] font-bold text-white transition hover:opacity-95"
                    >
                      Next: Auto-apply details <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>

                <aside className="flex flex-col justify-between rounded-[26px] border border-[var(--mint-mid)] bg-[var(--mint)] p-8 text-[var(--ink)]">
                  <div>
                    <p className="text-[11.5px] font-extrabold tracking-[0.06em] uppercase opacity-75">
                      Live search preview
                    </p>
                    <h2 className="mt-2 text-[24px] leading-[1.2] font-semibold tracking-[-0.02em]">
                      Your feed will look sharp on Day 1
                    </h2>
                    <p className="mt-1.5 text-[13.5px] opacity-80">
                      No more “Set role · Remote” or random unrelated domains.
                    </p>
                    <div className="mt-5 rounded-[18px] bg-[var(--deep)] p-4 text-[var(--off)]">
                      {[
                        ["Roles", roles.length ? roles.slice(0, 2).join(" · ") : "Pick a role"],
                        ["Level", `${chosenLevelObj.label} (${chosenLevelObj.sub})`],
                        [
                          "Locations",
                          [...cities.slice(0, 2), remoteOk ? "Remote" : ""].filter(Boolean).join(", ") || "Any India",
                        ],
                        ["Scam filter", "ON (Auto-blocked)"],
                      ].map(([k, v], i, arr) => (
                        <div
                          key={k}
                          className={`flex items-center justify-between gap-2 py-2 text-[13px] ${
                            i < arr.length - 1 ? "border-b border-white/10" : ""
                          }`}
                        >
                          <span className="text-[var(--on-deep-muted)]">{k}</span>
                          <b className="text-right text-[var(--mint)]">{v}</b>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 rounded-[16px] border border-[var(--deep)]/10 bg-[var(--surface)]/80 p-4">
                    <b className="block text-[13px] text-[var(--ink)]">Automatically filtered OUT:</b>
                    <ul className="mt-2 space-y-1 text-[12.5px] font-medium text-[var(--danger)] line-through">
                      {expLevel === "fresher" || expLevel === "junior" ? (
                        <>
                          <li>✕ Lead / Staff / Architect roles (8+ yrs)</li>
                          <li>✕ Senior MLOps / unrelated domains</li>
                        </>
                      ) : (
                        <li>✕ Unrelated domains &amp; expired roles</li>
                      )}
                      <li>✕ Unverified / fee-charging postings</li>
                    </ul>
                    <p className="mt-2.5 text-[12.5px] font-bold text-[var(--success)]">
                      ✓ Only matching jobs ranked against your resume
                    </p>
                  </div>
                </aside>
              </>
            )}

            {/* ------------------------------------------------------------------ STEP 3: AUTO-APPLY + SPARKS */}
            {step === 3 && (
              <>
                <section className="flex flex-col rounded-[26px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8 lg:p-9">
                  <span className="inline-flex w-fit items-center rounded-full bg-[var(--mint)] px-3 py-1 text-[12px] font-bold text-[var(--ink)]">
                    Onboarding · Step 3 of 3 — Auto-apply &amp; Sparks
                  </span>
                  <h1 className="mt-3 text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                    Complete your apply profile
                  </h1>
                  <p className="mt-1.5 text-[14px] text-[var(--muted)]">
                    These fields aren’t on your resume, so saving them once lets the extension autofill forms cleanly.
                  </p>

                  {/* Notice Period chips */}
                  <div className="mt-5">
                    <label className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                      Notice period (days)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {NOTICE_OPTIONS.map((opt) => {
                        const active = profile.notice_period_days === opt.days;
                        return (
                          <button
                            key={opt.days}
                            type="button"
                            onClick={() => setField("notice_period_days", opt.days)}
                            className={`focus-ring rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition ${
                              active
                                ? "border-[var(--deep)] bg-[var(--deep)] text-[var(--mint)]"
                                : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                      <input
                        type="number"
                        min={0}
                        max={365}
                        value={profile.notice_period_days}
                        onChange={(e) =>
                          setField("notice_period_days", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))
                        }
                        placeholder="Days"
                        className="focus-ring h-8 w-[84px] rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-[12.5px]"
                      />
                    </div>
                  </div>

                  {/* CTC */}
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ob-cctc" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">
                        Current CTC (LPA)
                      </label>
                      <input
                        id="ob-cctc"
                        type="number"
                        step="0.5"
                        min={0}
                        max={1000}
                        value={profile.current_ctc_lpa}
                        onChange={(e) =>
                          setField("current_ctc_lpa", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))
                        }
                        placeholder="e.g. 6 (0 for fresher)"
                        className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ob-ectc" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">
                        Expected CTC (LPA)
                      </label>
                      <input
                        id="ob-ectc"
                        type="number"
                        step="0.5"
                        min={0}
                        max={1000}
                        value={profile.expected_ctc_lpa}
                        onChange={(e) =>
                          setField("expected_ctc_lpa", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))
                        }
                        placeholder="e.g. 10"
                        className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                      />
                    </div>
                  </div>

                  {/* Eligibility Yes/No */}
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <YesNoPills
                      label="Authorized to work in India"
                      value={profile.work_authorized}
                      onChange={(v) => setField("work_authorized", v)}
                    />
                    <YesNoPills
                      label="Need visa sponsorship"
                      value={profile.needs_sponsorship}
                      onChange={(v) => setField("needs_sponsorship", v)}
                    />
                    <YesNoPills
                      label="Willing to relocate"
                      value={profile.relocate}
                      onChange={(v) => setField("relocate", v)}
                    />
                    <YesNoPills
                      label="OK with office / hybrid"
                      value={profile.office_ok}
                      onChange={(v) => setField("office_ok", v)}
                    />
                  </div>

                  {/* Phone & Profile Links */}
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ob-phone" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">
                        Phone
                      </label>
                      <input
                        id="ob-phone"
                        type="tel"
                        value={profile.phone}
                        onChange={(e) => setField("phone", e.target.value)}
                        placeholder="+91 98765 43210"
                        className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ob-linkedin" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">
                        LinkedIn URL
                      </label>
                      <input
                        id="ob-linkedin"
                        type="url"
                        value={profile.linkedin}
                        onChange={(e) => setField("linkedin", e.target.value)}
                        placeholder="https://linkedin.com/in/..."
                        className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ob-github" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">
                        GitHub (optional)
                      </label>
                      <input
                        id="ob-github"
                        type="url"
                        value={profile.github}
                        onChange={(e) => setField("github", e.target.value)}
                        placeholder="https://github.com/..."
                        className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ob-port" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">
                        Portfolio / website (optional)
                      </label>
                      <input
                        id="ob-port"
                        type="url"
                        value={profile.portfolio}
                        onChange={(e) => setField("portfolio", e.target.value)}
                        placeholder="https://..."
                        className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                      />
                    </div>
                  </div>

                  {/* Skill years */}
                  <div className="mt-4 rounded-[14px] border border-[var(--line)] bg-[var(--background)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-[var(--ink)]">
                        Years per key skill <span className="font-normal text-[var(--muted)]">(for ATS questions)</span>
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input
                        value={skillName}
                        onChange={(e) => setSkillName(e.target.value)}
                        placeholder="Skill (e.g. React)"
                        className="focus-ring h-9 min-w-[140px] flex-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]"
                      />
                      <input
                        type="number"
                        min={0}
                        max={50}
                        step="0.5"
                        value={skillYears}
                        onChange={(e) => setSkillYears(e.target.value)}
                        placeholder="Years"
                        className="focus-ring h-9 w-[86px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]"
                      />
                      <button
                        type="button"
                        onClick={addSkillYear}
                        className="focus-ring inline-flex h-9 items-center gap-1 rounded-[10px] bg-[var(--deep)] px-3 text-[12.5px] font-bold text-[var(--mint)]"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                    {(profile.skill_years ?? []).length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {(profile.skill_years ?? []).map((sy) => (
                          <span
                            key={sy.skill}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)]"
                          >
                            {sy.skill}: <b>{sy.years}y</b>
                            <button
                              type="button"
                              aria-label={`Remove ${sy.skill}`}
                              onClick={() =>
                                setField(
                                  "skill_years",
                                  (profile.skill_years ?? []).filter((x) => x.skill !== sy.skill),
                                )
                              }
                            >
                              <Trash2 className="h-3 w-3 text-[var(--muted)] hover:text-[var(--danger)]" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-[var(--muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" />
                    Never asks or stores gender, caste, disability, DOB, Aadhaar or PAN.
                  </p>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="focus-ring inline-flex h-11 items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 text-[14px] font-semibold text-[var(--ink)]"
                    >
                      <ArrowLeft className="h-4 w-4" /> Back
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void savePreferencesAndFinish(true)}
                      className="focus-ring inline-flex h-11 items-center gap-2 rounded-[12px] bg-[var(--green)] px-6 text-[14.5px] font-bold text-white transition hover:opacity-95 disabled:opacity-60"
                    >
                      {saving ? "Saving…" : "Save & open dashboard"} <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>

                {/* Right: Welcome Sparks + Readiness Checklist */}
                <aside className="flex flex-col gap-5 rounded-[26px] border border-[var(--line)] bg-[var(--surface)] p-7">
                  <div className="rounded-[20px] bg-[var(--deep)] p-5 text-[var(--off)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--ink)]">
                        <Gift className="h-3 w-3" /> FREE WELCOME BONUS
                      </span>
                      <b className="text-[22px] font-extrabold text-[var(--mint)] tabular-nums">+100 Sparks</b>
                    </div>
                    <p className="mt-2.5 text-[13.5px] leading-[1.45] text-[var(--on-deep-muted)]">
                      {isVerified
                        ? "You're verified! Your welcome Sparks are unlocked and ready for AI match scores & tailored resumes."
                        : "Verify once to unlock AI match scores, tailored ATS resumes, cover letters, and daily morning job lists."}
                    </p>
                    {isVerified ? (
                      <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-3 py-1.5 text-[12.5px] font-bold text-[var(--success)]">
                        <Check className="h-4 w-4" /> Verified · Ready to scan
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleVerifyClick}
                        className="focus-ring mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[11px] bg-[var(--green)] px-4 text-[13.5px] font-bold text-white transition hover:opacity-95"
                      >
                        Verify &amp; claim 100 Sparks <ArrowRight className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div>
                    <h2 className="text-[16px] font-bold text-[var(--ink)]">Your readiness checklist</h2>
                    <ul className="mt-3 space-y-2">
                      {[
                        ["Resume uploaded", resumeUploaded || !!stats?.resume_found],
                        ["Target role & level set", roles.length > 0],
                        ["Notice period saved", profile.notice_period_days !== ""],
                        ["CTC range added", profile.expected_ctc_lpa !== ""],
                        [
                          "Work auth & relocation",
                          profile.work_authorized !== "" && profile.relocate !== "",
                        ],
                        ["LinkedIn / phone added", !!profile.phone || !!profile.linkedin],
                      ].map(([label, ok]) => (
                        <li
                          key={label as string}
                          className="flex items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--background)] px-3.5 py-2.5 text-[13px]"
                        >
                          <span className="font-semibold text-[var(--ink)]">{label as string}</span>
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${
                              ok ? "bg-[var(--green)] text-white" : "border border-[var(--border-strong)] bg-[var(--surface)]"
                            }`}
                          >
                            {ok ? <Check className="h-3 w-3" /> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-auto rounded-[14px] bg-[var(--accent-soft)]/70 p-3.5 text-[12.5px] leading-[1.45] font-medium text-[var(--ink)]">
                    Tip: Everything you skip can be added later in <b>Settings → Auto-fill profile</b> — or saved
                    automatically when you answer a new question on a job form.
                  </div>
                </aside>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
