"use client";

import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CloudUpload,
  FileText,
  GraduationCap,
  Layers,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import type { AppConfig, ApplyProfile, Stats, User, YesNo } from "@/lib/types";

const ROLE_SUGGESTIONS = [
  "Frontend Developer",
  "Backend Developer",
  "Full Stack Developer",
  "Data Analyst",
  "Product Manager",
  "UI/UX Designer",
  "QA / SDET",
  "DevOps Engineer",
];

const EXCLUDE_SUGGESTIONS = ["Sales", "BPO", "Telecaller", "Customer Support", "Architect", "Staff", "Director"];

const CITY_CHIPS = ["Bengaluru", "Pune", "Hyderabad", "Delhi NCR", "Mumbai", "Chennai"];

const EXP_LEVELS = [
  { id: "fresher", label: "Fresher", sub: "0 yrs / Intern", years: 0 },
  { id: "early", label: "Early", sub: "1–2 yrs", years: 2 },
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

type SectionId = "resume" | "roles" | "experience" | "skills" | "education" | "review";

const SECTIONS: { id: SectionId; num: number; label: string; icon: typeof FileText }[] = [
  { id: "resume", num: 1, label: "Upload resume", icon: FileText },
  { id: "roles", num: 2, label: "Target roles & cities", icon: Briefcase },
  { id: "experience", num: 3, label: "Experience & CTC", icon: Layers },
  { id: "skills", num: 4, label: "Skills & years", icon: Layers },
  { id: "education", num: 5, label: "Education & contact", icon: GraduationCap },
  { id: "review", num: 6, label: "Verify & finish", icon: ShieldCheck },
];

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
  const out: ApplyProfile = { ...base, skill_years: Array.isArray(base.skill_years) ? [...base.skill_years] : [] };
  (Object.keys(out) as (keyof ApplyProfile)[]).forEach((k) => {
    if (k === "skill_years") return;
    const cur = out[k];
    const sug = suggested[k];
    if ((cur === "" || cur === undefined || cur === null) && sug !== "" && sug !== undefined && sug !== null) {
      // @ts-expect-error key-correlated assignment across ApplyProfile scalars
      out[k] = sug;
    }
  });
  if (out.skill_years.length === 0 && Array.isArray(suggested.skill_years)) {
    out.skill_years = suggested.skill_years.slice(0, 12);
  }
  return out;
}

function expIdFromYears(y: number | "" | null | undefined): (typeof EXP_LEVELS)[number]["id"] {
  if (y === "" || y === null || y === undefined) return "early";
  if (y <= 0) return "fresher";
  if (y <= 2) return "early";
  if (y <= 5) return "mid";
  return "senior";
}

function YesNoRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: YesNo;
  onChange: (v: YesNo) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--off)] px-3.5 py-2.5">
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
                  ? "border border-[var(--deep)] bg-[var(--deep)] text-[var(--mint)]"
                  : "border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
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

function AutoBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--success)]">
      Auto-filled · verify
    </span>
  );
}

export function OnboardingFlow() {
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [active, setActive] = useState<SectionId>("resume");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profile, setProfile] = useState<ApplyProfile>(emptyApplyProfile);
  const [autoFilledFromResume, setAutoFilledFromResume] = useState(false);
  const [resumeUploaded, setResumeUploaded] = useState(false);
  const [resumeFileName, setResumeFileName] = useState("");
  const [verifiedSections, setVerifiedSections] = useState<Set<SectionId>>(new Set());

  // Section 2: roles, exclusions, level, cities
  const [keywords, setKeywords] = useState<string[]>([]);
  const [roleDraft, setRoleDraft] = useState("");
  const [titleExclude, setTitleExclude] = useState<string[]>([]);
  const [excludeDraft, setExcludeDraft] = useState("");
  const [expLevel, setExpLevel] = useState<(typeof EXP_LEVELS)[number]["id"]>("early");
  const [locations, setLocations] = useState<string[]>([]);
  const [cityDraft, setCityDraft] = useState("");
  const [remoteOk, setRemoteOk] = useState(true);

  // Section 4: skills + years
  const [skills, setSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState("");
  const [syName, setSyName] = useState("");
  const [syYears, setSyYears] = useState("");

  // Section 6: past/current companies (referral finder + awareness)
  const [pastCompanies, setPastCompanies] = useState<string[]>([]);
  const [companyDraft, setCompanyDraft] = useState("");

  const applyServerState = useCallback(
    (meRes: User, statsRes: Stats, cfgRes: AppConfig, profRes: { profile: ApplyProfile; suggested: ApplyProfile } | null) => {
      setUser(meRes);
      setStats(statsRes);
      setConfig(cfgRes);
      setResumeUploaded(!!statsRes.resume_found);
      if (statsRes.resume_found) setResumeFileName((prev) => prev || "Resume on file");
      setAutoFilledFromResume(!!cfgRes.meta?.from_resume);

      setKeywords((cfgRes.search?.keywords ?? []).filter(Boolean));
      setTitleExclude((cfgRes.search?.title_exclude ?? []).filter(Boolean));
      setLocations((cfgRes.search?.locations ?? []).filter(Boolean));
      setRemoteOk(cfgRes.search?.remote_ok ?? true);
      setSkills((cfgRes.search?.skills ?? []).filter(Boolean));
      setPastCompanies((cfgRes.profile?.past_companies ?? []).filter(Boolean));

      const merged = mergeProfile(
        profRes?.profile ?? emptyApplyProfile(),
        profRes?.suggested ?? emptyApplyProfile(),
      );
      if (!merged.email && meRes.email) merged.email = meRes.email;
      setProfile(merged);

      const y = merged.experience_years !== "" ? merged.experience_years : cfgRes.profile?.experience_years;
      setExpLevel(expIdFromYears(y));
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    Promise.all([api.me(), api.stats(), api.config(), api.applyProfile().catch(() => null)])
      .then(([meRes, statsRes, cfgRes, profRes]) => {
        if (!alive) return;
        applyServerState(meRes, statsRes, cfgRes, profRes);
        // If user already uploaded a resume earlier, land them directly on Roles review or keep Resume checked.
        if (statsRes.resume_found) {
          setVerifiedSections((prev) => new Set(prev).add("resume"));
        }
      })
      .catch(() => {
        /* AccessGate handles auth errors */
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [applyServerState]);

  function setField<K extends keyof ApplyProfile>(key: K, val: ApplyProfile[K]) {
    setProfile((prev) => ({ ...prev, [key]: val }));
  }

  function addTag(raw: string, list: string[], setList: (v: string[]) => void, setDraft: (v: string) => void) {
    const clean = raw.trim().replace(/,+$/, "");
    if (!clean) return;
    if (!list.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setList([...list, clean]);
    }
    setDraft("");
  }

  function toggleTag(value: string, list: string[], setList: (v: string[]) => void) {
    const exists = list.some((x) => x.toLowerCase() === value.toLowerCase());
    setList(exists ? list.filter((x) => x.toLowerCase() !== value.toLowerCase()) : [...list, value]);
  }

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("Resume must be under 5 MB.", "error");
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadResume(file);
      const [meRes, statsRes, cfgRes, profRes] = await Promise.all([
        api.me(),
        api.stats(),
        api.config(),
        api.applyProfile().catch(() => null),
      ]);
      applyServerState(meRes, statsRes, cfgRes, profRes);
      if (res.personalized?.keywords?.length) {
        setKeywords(res.personalized.keywords.slice(0, 6));
      }
      setResumeUploaded(true);
      setResumeFileName(file.name);
      setAutoFilledFromResume(true);
      setVerifiedSections((prev) => new Set(prev).add("resume"));
      toast("Resume parsed — review & verify the auto-filled details.");
      setActive("roles");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not read resume", "error");
    } finally {
      setUploading(false);
    }
  }

  // Real calculated Profile Strength % based on actual filled data.
  const strength = useMemo(() => {
    let score = 0;
    if (resumeUploaded || stats?.resume_found) score += 20;
    if (keywords.length > 0) score += 15;
    if (locations.length > 0 || remoteOk) score += 5;
    if (profile.experience_years !== "") score += 10;
    if (profile.notice_period_days !== "") score += 10;
    if (profile.expected_ctc_lpa !== "") score += 10;
    if (skills.length > 0 || (profile.skill_years ?? []).length > 0) score += 10;
    if (profile.first_name && profile.phone) score += 10;
    if (profile.work_authorized !== "" && profile.relocate !== "") score += 10;
    return Math.min(100, score);
  }, [resumeUploaded, stats?.resume_found, keywords, locations, remoteOk, profile, skills]);

  const missingCount = useMemo(() => {
    let m = 0;
    if (!(resumeUploaded || stats?.resume_found)) m++;
    if (keywords.length === 0) m++;
    if (profile.notice_period_days === "") m++;
    if (profile.expected_ctc_lpa === "") m++;
    if (!profile.phone) m++;
    if (profile.work_authorized === "") m++;
    return m;
  }, [resumeUploaded, stats?.resume_found, keywords, profile]);

  async function persistAll(silent = true) {
    const chosenExp = EXP_LEVELS.find((l) => l.id === expLevel);
    const expYrs =
      profile.experience_years !== "" && expIdFromYears(profile.experience_years) === expLevel
        ? profile.experience_years
        : (chosenExp?.years ?? 0);

    const freshCfg = config ?? (await api.config());
    const nextCfg: AppConfig = {
      ...freshCfg,
      profile: {
        ...freshCfg.profile,
        name: [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() || freshCfg.profile.name,
        experience_years: Number(expYrs),
        min_salary_lpa: profile.expected_ctc_lpa !== "" ? Number(profile.expected_ctc_lpa) : freshCfg.profile.min_salary_lpa,
        past_companies: pastCompanies.slice(0, 5),
      },
      search: {
        ...freshCfg.search,
        keywords,
        title_exclude: titleExclude,
        locations,
        remote_ok: remoteOk,
        skills,
        seniority_filter: true,
      },
    };
    const nextProfile: ApplyProfile = {
      ...profile,
      city: profile.city || locations[0] || "",
      experience_years: expYrs,
    };

    const [savedCfg] = await Promise.all([api.saveConfig(nextCfg), api.saveApplyProfile(nextProfile)]);
    setConfig(savedCfg);
    if (!silent) toast("Progress saved.");
  }

  async function goNext(current: SectionId, next: SectionId) {
    setSaving(true);
    try {
      await persistAll(true);
      setVerifiedSections((prev) => new Set(prev).add(current));
      setActive(next);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save changes", "error");
    } finally {
      setSaving(false);
    }
  }

  async function finishOnboarding() {
    if (keywords.length === 0) {
      toast("Add at least one target role first.", "error");
      setActive("roles");
      return;
    }
    setSaving(true);
    try {
      await persistAll(true);
      setVerifiedSections((prev) => new Set(prev).add("review"));
      try {
        if (user?.id) localStorage.setItem(onboardingSkipKey(user.id), String(Date.now()));
      } catch {
        /* ignore */
      }
      if (user && !user.next_step) {
        api.startRun(false).catch(() => {});
        toast("Profile verified — finding matching jobs for you!");
      } else {
        toast("Profile saved — welcome to ApplyAlter!");
      }
      router.replace("/dashboard");
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not finish setup", "error");
    } finally {
      setSaving(false);
    }
  }

  function skipToDashboard() {
    try {
      if (user?.id) localStorage.setItem(onboardingSkipKey(user.id), String(Date.now()));
    } catch {
      /* ignore */
    }
    router.replace("/dashboard");
  }

  function addSkillYear() {
    const clean = syName.trim();
    const yrs = Number(syYears);
    if (!clean || !Number.isFinite(yrs) || yrs < 0 || yrs > 50) {
      toast("Enter a skill name and valid years (0–50).", "error");
      return;
    }
    const rest = (profile.skill_years ?? []).filter((x) => x.skill.toLowerCase() !== clean.toLowerCase());
    setField("skill_years", [...rest, { skill: clean, years: yrs }].slice(0, 20));
    if (!skills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSkills((prev) => [...prev, clean]);
    }
    setSyName("");
    setSyYears("");
  }

  const isSectionDone = (id: SectionId) => {
    if (verifiedSections.has(id)) return true;
    if (id === "resume") return resumeUploaded || !!stats?.resume_found;
    return false;
  };

  const currentIdx = SECTIONS.findIndex((s) => s.id === active);
  const nextSection = SECTIONS[currentIdx + 1]?.id;
  const prevSection = SECTIONS[currentIdx - 1]?.id;

  return (
    <div className="aa-app-bg">
      <div className="aa-wrap">
        <div className="aa-frame">
          {/* Exact native ApplyAlter dark header */}
          <header className="aa-top flex items-center justify-between gap-4 px-3 sm:px-5" style={{ minBlockSize: 64 }}>
            <Link href="/dashboard" className="focus-ring inline-flex shrink-0 items-center rounded-md">
              <BrandLockup variant="dark" iconSize={28} textClassName="text-[18px]" />
            </Link>

            <span className="hidden text-[13.5px] font-medium text-[var(--on-deep-muted)] md:block">
              Upload once, review every auto-filled detail, and unlock matching jobs
            </span>

            <button
              type="button"
              onClick={skipToDashboard}
              className="focus-ring rounded-[10px] border border-[var(--on-deep-line)] bg-white/5 px-3.5 py-2 text-[13px] font-semibold text-[var(--on-deep-faint)] transition hover:bg-white/10"
            >
              Open dashboard anyway
            </button>
          </header>

          {/* Exact native rounded .aa-inner workspace with Design B sidebar + main form */}
          <div className="aa-inner">
            <div className="grid min-h-0 grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)]">
              {/* Left Sidebar (Desktop) */}
              <aside className="hidden flex-col border-r border-[var(--line)] bg-[var(--panel)] p-5 lg:flex">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-center justify-between text-[12.5px] font-bold">
                    <span className="text-[var(--ink)]">Profile strength</span>
                    <b className="text-[var(--accent)] tabular-nums">{strength}%</b>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <div
                      className="h-full rounded-full bg-[var(--green)] transition-all duration-300"
                      style={{ width: `${strength}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[11.5px] leading-[1.4] text-[var(--muted)]">
                    Jobs at 35% · Match scores at 70% · Auto-apply ready at 100%
                  </p>
                </div>

                <p className="mt-5 mb-2 px-2 text-[11px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">
                  Setup sections
                </p>

                <nav aria-label="Onboarding sections" className="flex flex-col gap-1">
                  {SECTIONS.map((s) => {
                    const on = active === s.id;
                    const done = isSectionDone(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActive(s.id)}
                        className={`focus-ring flex items-center justify-between gap-2 rounded-[12px] px-3 py-2.5 text-left text-[13.5px] transition ${
                          on
                            ? "border border-[var(--line)] bg-[var(--surface)] font-bold text-[var(--ink)]"
                            : "border border-transparent font-medium text-[var(--anav-text)] hover:bg-[var(--anav-hover-bg)]"
                        }`}
                      >
                        <span className="truncate">
                          {s.num}. {s.label}
                        </span>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                            done
                              ? "bg-[var(--green)] text-white"
                              : on
                                ? "bg-[var(--deep)] text-[var(--mint)]"
                                : "bg-[var(--line)] text-[var(--muted)]"
                          }`}
                        >
                          {done ? <Check className="h-3 w-3" /> : s.num}
                        </span>
                      </button>
                    );
                  })}
                </nav>

                <p className="mt-auto pt-5 px-2 text-[12px] leading-[1.45] text-[var(--muted)]">
                  Auto-saved between steps.
                  <br />
                  Never stores gender, caste, disability, DOB, Aadhaar or PAN.
                </p>
              </aside>

              {/* Main Right Workspace */}
              <main className="flex min-w-0 flex-col overflow-y-auto px-4 py-5 sm:px-8 sm:py-7 lg:px-11 lg:py-8">
                {/* Mobile horizontal step pills */}
                <div className="mb-4 flex gap-2 overflow-x-auto pb-1 lg:hidden">
                  {SECTIONS.map((s) => {
                    const on = active === s.id;
                    const done = isSectionDone(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActive(s.id)}
                        className={`shrink-0 rounded-full border px-3 py-1.5 text-[12.5px] font-semibold ${
                          on
                            ? "border-[var(--deep)] bg-[var(--deep)] text-[var(--mint)]"
                            : done
                              ? "border-[var(--green)]/40 bg-[var(--success-soft)] text-[var(--success)]"
                              : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]"
                        }`}
                      >
                        {s.num}. {s.label}
                      </button>
                    );
                  })}
                </div>

                {loading ? (
                  <div className="h-[460px] animate-pulse rounded-[20px] border border-[var(--line)] bg-[var(--surface)]" />
                ) : (
                  <div className="mx-auto flex w-full max-w-[820px] flex-1 flex-col">
                    {/* ------------------------------------------------ 1. UPLOAD RESUME */}
                    {active === "resume" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-bold text-[var(--accent)]">Step 1 of 6</p>
                          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Upload your resume
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            We’ll auto-fill your roles, experience, skills, education, and links — you can review and
                            edit anything in the next steps.
                          </p>
                        </div>

                        <section className="card flex flex-col p-6 sm:p-8">
                          <input
                            ref={fileRef}
                            type="file"
                            accept=".pdf,.doc,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              void handleFile(f);
                            }}
                          />

                          {resumeUploaded ? (
                            <>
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
                                className={`flex flex-wrap items-center justify-between gap-4 rounded-[16px] border px-5 py-4 transition ${
                                  dragOver
                                    ? "border-dashed border-[var(--green)] bg-[var(--accent-soft)]"
                                    : "border-[var(--green)]/35 bg-[var(--success-soft)]/55"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3.5">
                                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] bg-[var(--deep)] text-[11px] font-extrabold tracking-[0.04em] text-[var(--mint)] uppercase">
                                    {resumeFileName.toLowerCase().endsWith(".docx") || resumeFileName.toLowerCase().endsWith(".doc")
                                      ? "DOC"
                                      : "PDF"}
                                  </span>
                                  <div className="min-w-0">
                                    <b className="block truncate text-[15px] text-[var(--ink)]">{resumeFileName}</b>
                                    <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--success)]">
                                      <Check className="h-3.5 w-3.5 shrink-0" />
                                      Uploaded &amp; parsed · drop a new file here to replace
                                    </span>
                                  </div>
                                </div>
                                <Button variant="secondary" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
                                  Replace file
                                </Button>
                              </div>

                              <ul className="mt-5 divide-y divide-[var(--line)]">
                                {[
                                  {
                                    label: "Roles & skills",
                                    ok: keywords.length > 0 && skills.length > 0,
                                    status:
                                      keywords.length > 0 && skills.length > 0
                                        ? `${keywords.length} roles · ${skills.length} skills found`
                                        : keywords.length > 0
                                          ? `${keywords.length} roles found · add skills`
                                          : skills.length > 0
                                            ? `${skills.length} skills found · add roles`
                                            : "Add in Step 2",
                                    target: "roles" as SectionId,
                                    stepLabel: "Step 2 →",
                                  },
                                  {
                                    label: "Experience",
                                    ok: profile.experience_years !== "" && !!(profile.current_title || profile.current_company),
                                    status:
                                      profile.experience_years !== "" && (profile.current_title || profile.current_company)
                                        ? "Years, title & company found"
                                        : profile.experience_years !== ""
                                          ? "Years found · verify title"
                                          : "Add in Step 3",
                                    target: "experience" as SectionId,
                                    stepLabel: "Step 3 →",
                                  },
                                  {
                                    label: "Contact & links",
                                    ok: !!(profile.first_name && profile.email && profile.phone && profile.linkedin),
                                    status: [
                                      profile.first_name && profile.email && profile.phone ? "Contact found" : "Phone/name missing",
                                      profile.linkedin ? "LinkedIn found" : "LinkedIn missing",
                                    ].join(" · "),
                                    target: "education" as SectionId,
                                    stepLabel: "Step 5 →",
                                  },
                                  {
                                    label: "Education",
                                    ok: !!(profile.degree && profile.college && profile.graduation_year),
                                    status: (() => {
                                      const missing = [
                                        !profile.degree ? "degree" : "",
                                        !profile.college ? "college" : "",
                                        !profile.graduation_year ? "grad year" : "",
                                      ].filter(Boolean);
                                      return missing.length === 0
                                        ? "Degree, college & year found"
                                        : missing.length === 3
                                          ? "Not found — add in Step 5"
                                          : `${missing.join(" & ")} missing`;
                                    })(),
                                    target: "education" as SectionId,
                                    stepLabel: "Step 5 →",
                                  },
                                  {
                                    label: "CTC, notice & eligibility",
                                    ok: profile.notice_period_days !== "" && profile.expected_ctc_lpa !== "" && profile.work_authorized !== "",
                                    status:
                                      profile.notice_period_days !== "" && profile.expected_ctc_lpa !== "" && profile.work_authorized !== ""
                                        ? "Complete"
                                        : "Not on resumes — add in Step 3",
                                    target: "experience" as SectionId,
                                    stepLabel: "Step 3 →",
                                  },
                                ].map((row) => (
                                  <li key={row.label} className="flex items-center justify-between gap-4 py-3.5">
                                    <div className="min-w-0">
                                      <b className="block text-[14px] text-[var(--ink)]">{row.label}</b>
                                      <span className={`text-[12.5px] ${row.ok ? "text-[var(--success)]" : "text-[var(--muted)]"}`}>
                                        {row.ok ? `✓ ${row.status}` : row.status}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setActive(row.target)}
                                      className="focus-ring shrink-0 text-[12.5px] font-semibold text-[var(--accent)] hover:underline"
                                    >
                                      {row.stepLabel}
                                    </button>
                                  </li>
                                ))}
                              </ul>

                              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                                <span className="text-[12.5px] text-[var(--muted)]">
                                  Edit or correct any field in the next steps.
                                </span>
                                <Button variant="primary" size="md" onClick={() => setActive("roles")}>
                                  Next: Target roles &amp; cities <ArrowRight className="h-4 w-4" />
                                </Button>
                              </div>
                            </>
                          ) : (
                            <>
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
                                className={`flex flex-1 flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed px-6 py-14 text-center transition ${
                                  dragOver
                                    ? "border-[var(--green)] bg-[var(--accent-soft)]"
                                    : "border-[var(--border-strong)] bg-[var(--off)]"
                                }`}
                              >
                                <span className="flex h-13 w-13 items-center justify-center rounded-[14px] border border-[var(--mint-mid)] bg-[var(--accent-soft)] text-[var(--green)]">
                                  <CloudUpload className="h-6 w-6" />
                                </span>
                                <b className="text-[17.5px] text-[var(--ink)]">Drop your PDF or DOCX here</b>
                                <span className="text-[13.5px] text-[var(--muted)]">
                                  Max 5 MB · Single-column resumes parse most accurately
                                </span>
                                <Button
                                  variant="primary"
                                  size="md"
                                  loading={uploading}
                                  onClick={() => fileRef.current?.click()}
                                  className="mt-2"
                                >
                                  {uploading ? "Reading resume…" : "Choose file"}
                                </Button>
                              </div>

                              <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
                                {["Auto-fills profile fields", "Real facts only", "No ID / caste / gender"].map((t) => (
                                  <div
                                    key={t}
                                    className="flex items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--off)] px-3 py-2 text-[12.5px] font-semibold text-[var(--anav-text)]"
                                  >
                                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--green)]" />
                                    {t}
                                  </div>
                                ))}
                              </div>

                              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                                <button
                                  type="button"
                                  onClick={() => setActive("roles")}
                                  className="text-[13px] font-medium text-[var(--muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                                >
                                  No file handy? Enter details manually
                                </button>
                                <Button variant="primary" size="md" disabled>
                                  Review &amp; verify details <ArrowRight className="h-4 w-4" />
                                </Button>
                              </div>
                            </>
                          )}
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ 2. TARGET ROLES & CITIES */}
                    {active === "roles" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-bold text-[var(--accent)]">Step 2 of 6</p>
                          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Target roles &amp; cities
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Verify or edit what roles you want — even if your resume focuses on a different role.
                          </p>
                        </div>

                        <section className="card flex flex-1 flex-col gap-5 p-6 sm:p-8">
                          <div>
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <label htmlFor="ob-roles" className="text-[13px] font-bold text-[var(--ink)]">
                                Target role(s) <span className="font-normal text-[var(--muted)]">(add any role you qualify for)</span>
                              </label>
                              {autoFilledFromResume && <AutoBadge />}
                            </div>
                            <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5">
                              {keywords.map((r) => (
                                <span
                                  key={r}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--deep)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--mint)]"
                                >
                                  {r}
                                  <button type="button" onClick={() => setKeywords((p) => p.filter((x) => x !== r))} aria-label={`Remove ${r}`}>
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <input
                                id="ob-roles"
                                value={roleDraft}
                                onChange={(e) => setRoleDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === ",") {
                                    e.preventDefault();
                                    addTag(roleDraft, keywords, setKeywords, setRoleDraft);
                                  }
                                }}
                                onBlur={() => addTag(roleDraft, keywords, setKeywords, setRoleDraft)}
                                placeholder={keywords.length ? "Add another role…" : "e.g. Frontend Developer"}
                                className="min-w-[150px] flex-1 bg-transparent text-[14px] outline-none"
                              />
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {ROLE_SUGGESTIONS.map((r) => {
                                const on = keywords.some((x) => x.toLowerCase() === r.toLowerCase());
                                return (
                                  <button
                                    key={r}
                                    type="button"
                                    onClick={() => toggleTag(r, keywords, setKeywords)}
                                    className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition ${
                                      on
                                        ? "border-[var(--green)] bg-[var(--mint)] text-[var(--ink)]"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
                                    }`}
                                  >
                                    {r}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <label htmlFor="ob-excl" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                              Never show these titles <span className="font-normal text-[var(--muted)]">(blocks irrelevant roles)</span>
                            </label>
                            <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5">
                              {titleExclude.map((r) => (
                                <span
                                  key={r}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--danger)]"
                                >
                                  {r}
                                  <button type="button" onClick={() => setTitleExclude((p) => p.filter((x) => x !== r))} aria-label={`Remove ${r}`}>
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <input
                                id="ob-excl"
                                value={excludeDraft}
                                onChange={(e) => setExcludeDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === ",") {
                                    e.preventDefault();
                                    addTag(excludeDraft, titleExclude, setTitleExclude, setExcludeDraft);
                                  }
                                }}
                                onBlur={() => addTag(excludeDraft, titleExclude, setTitleExclude, setExcludeDraft)}
                                placeholder="e.g. Sales, BPO, Support…"
                                className="min-w-[140px] flex-1 bg-transparent text-[13.5px] outline-none"
                              />
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {EXCLUDE_SUGGESTIONS.map((t) => {
                                const on = titleExclude.some((x) => x.toLowerCase() === t.toLowerCase());
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => toggleTag(t, titleExclude, setTitleExclude)}
                                    className={`rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold transition ${
                                      on
                                        ? "border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]"
                                    }`}
                                  >
                                    + {t}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <span className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">Seniority target</span>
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
                                    className={`focus-ring rounded-[12px] border px-3 py-2.5 text-center transition ${
                                      on
                                        ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
                                    }`}
                                  >
                                    <b className="block text-[13.5px]">{lvl.label}</b>
                                    <span className={`text-[11.5px] ${on ? "text-[var(--mint)]" : "text-[var(--muted)]"}`}>
                                      {lvl.sub}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <label htmlFor="ob-city" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                              Preferred cities
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {CITY_CHIPS.map((c) => {
                                const on = locations.some((x) => x.toLowerCase() === c.toLowerCase());
                                return (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() => toggleTag(c, locations, setLocations)}
                                    className={`rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition ${
                                      on
                                        ? "border-[var(--green)] bg-[var(--mint)] text-[var(--ink)]"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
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
                                    addTag(cityDraft, locations, setLocations, setCityDraft);
                                  }
                                }}
                                onBlur={() => addTag(cityDraft, locations, setLocations, setCityDraft)}
                                placeholder="+ Other city"
                                className="focus-ring h-8 w-[124px] rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-[12.5px]"
                              />
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={remoteOk}
                              onClick={() => setRemoteOk((v) => !v)}
                              className="mt-3 flex w-full items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--off)] px-4 py-2.5 text-left"
                            >
                              <span className="text-[13.5px] font-semibold text-[var(--ink)]">
                                Include remote jobs <span className="ml-1 font-normal text-[var(--muted)]">(India-friendly)</span>
                              </span>
                              <span className={`relative h-6 w-11 rounded-full transition ${remoteOk ? "bg-[var(--green)]" : "bg-[var(--line)]"}`}>
                                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${remoteOk ? "left-[22px]" : "left-0.5"}`} />
                              </span>
                            </button>
                          </div>

                          <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => prevSection && setActive(prevSection)}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button
                              variant="primary"
                              size="md"
                              loading={saving}
                              onClick={() => {
                                if (keywords.length === 0) {
                                  toast("Add at least one target role.", "error");
                                  return;
                                }
                                void goNext("roles", nextSection ?? "experience");
                              }}
                            >
                              Looks right — next <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ 3. EXPERIENCE & CTC */}
                    {active === "experience" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-bold text-[var(--accent)]">Step 3 of 6</p>
                          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Experience, Notice &amp; Compensation
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Top filters Indian recruiters check first — auto-filled on every ATS application.
                          </p>
                        </div>

                        <section className="card flex flex-1 flex-col gap-5 p-6 sm:p-8">
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <div className="mb-1.5 flex items-center justify-between">
                                <label htmlFor="ob-ey" className="text-[13px] font-bold text-[var(--ink)]">
                                  Total experience (years)
                                </label>
                                {autoFilledFromResume && profile.experience_years !== "" && <AutoBadge />}
                              </div>
                              <input
                                id="ob-ey"
                                type="number"
                                step="0.5"
                                min={0}
                                max={60}
                                value={profile.experience_years}
                                onChange={(e) => {
                                  const v = e.target.value === "" ? "" : Math.max(0, Number(e.target.value));
                                  setField("experience_years", v);
                                  setExpLevel(expIdFromYears(v));
                                }}
                                placeholder="e.g. 2 (0 for fresher)"
                                className="focus-ring h-10 w-full rounded-[11px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                            <div>
                              <label htmlFor="ob-ct" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                                Current title <span className="font-normal text-[var(--muted)]">(if employed)</span>
                              </label>
                              <input
                                id="ob-ct"
                                value={profile.current_title}
                                onChange={(e) => setField("current_title", e.target.value)}
                                placeholder="e.g. Frontend Developer"
                                className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                          </div>

                          <div className="grid gap-4 sm:grid-cols-3">
                            <div>
                              <label htmlFor="ob-cc" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                                Current company
                              </label>
                              <input
                                id="ob-cc"
                                value={profile.current_company}
                                onChange={(e) => setField("current_company", e.target.value)}
                                placeholder="Company name"
                                className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                            <div>
                              <label htmlFor="ob-cctc" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                                Current CTC (LPA)
                              </label>
                              <input
                                id="ob-cctc"
                                type="number"
                                step="0.5"
                                min={0}
                                value={profile.current_ctc_lpa}
                                onChange={(e) => setField("current_ctc_lpa", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="Private · 0 if fresher"
                                className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                            <div>
                              <label htmlFor="ob-ectc" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                                Expected CTC (LPA)
                              </label>
                              <input
                                id="ob-ectc"
                                type="number"
                                step="0.5"
                                min={0}
                                value={profile.expected_ctc_lpa}
                                onChange={(e) => setField("expected_ctc_lpa", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="Minimum acceptable"
                                className="focus-ring h-10 w-full rounded-[11px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">Notice period</label>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {NOTICE_OPTIONS.map((opt) => {
                                const on = profile.notice_period_days === opt.days;
                                return (
                                  <button
                                    key={opt.days}
                                    type="button"
                                    onClick={() => setField("notice_period_days", opt.days)}
                                    className={`rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition ${
                                      on
                                        ? "border-[var(--deep)] bg-[var(--deep)] text-[var(--mint)]"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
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
                                onChange={(e) => setField("notice_period_days", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="Days"
                                className="focus-ring h-8 w-[84px] rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-[12.5px]"
                              />
                            </div>
                          </div>

                          <div>
                            <p className="mb-2 text-[11.5px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">
                              Eligibility &amp; logistics (Yes / No)
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <YesNoRow label="Authorized to work in India" value={profile.work_authorized} onChange={(v) => setField("work_authorized", v)} />
                              <YesNoRow label="Need visa sponsorship" value={profile.needs_sponsorship} onChange={(v) => setField("needs_sponsorship", v)} />
                              <YesNoRow label="Willing to relocate" value={profile.relocate} onChange={(v) => setField("relocate", v)} />
                              <YesNoRow label="OK with office / hybrid" value={profile.office_ok} onChange={(v) => setField("office_ok", v)} />
                              <YesNoRow label="Open to rotational / night shift" value={profile.shifts_ok} onChange={(v) => setField("shifts_ok", v)} />
                              <YesNoRow label="Open to bond / agreement" value={profile.bond_ok} onChange={(v) => setField("bond_ok", v)} />
                            </div>
                          </div>

                          <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => prevSection && setActive(prevSection)}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("experience", nextSection ?? "skills")}>
                              Save &amp; next: Skills <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ 4. SKILLS & YEARS */}
                    {active === "skills" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-bold text-[var(--accent)]">Step 4 of 6</p>
                          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Skills &amp; years of experience
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Include skills you know well even if they aren’t highlighted on your resume yet.
                          </p>
                        </div>

                        <section className="card flex flex-1 flex-col gap-5 p-6 sm:p-8">
                          <div>
                            <div className="mb-1.5 flex items-center justify-between">
                              <label htmlFor="ob-skills" className="text-[13px] font-bold text-[var(--ink)]">
                                Core + extra eligible skills
                              </label>
                              {autoFilledFromResume && skills.length > 0 && <AutoBadge />}
                            </div>
                            <div className="flex min-h-[46px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2">
                              {skills.map((s) => (
                                <span
                                  key={s}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--mint)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--ink)]"
                                >
                                  {s}
                                  <button type="button" onClick={() => setSkills((p) => p.filter((x) => x !== s))} aria-label={`Remove ${s}`}>
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <input
                                id="ob-skills"
                                value={skillDraft}
                                onChange={(e) => setSkillDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === ",") {
                                    e.preventDefault();
                                    addTag(skillDraft, skills, setSkills, setSkillDraft);
                                  }
                                }}
                                onBlur={() => addTag(skillDraft, skills, setSkills, setSkillDraft)}
                                placeholder="Type a skill and press Enter…"
                                className="min-w-[160px] flex-1 bg-transparent text-[14px] outline-none"
                              />
                            </div>
                          </div>

                          <div className="rounded-[16px] border border-[var(--line)] bg-[var(--off)] p-4">
                            <p className="text-[13px] font-bold text-[var(--ink)]">
                              Years per key skill <span className="font-normal text-[var(--muted)]">(answers “How many years of X?” on ATS forms)</span>
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <input
                                value={syName}
                                onChange={(e) => setSyName(e.target.value)}
                                placeholder="Skill (e.g. React, SQL, Python)"
                                className="focus-ring h-10 min-w-[180px] flex-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                              <input
                                type="number"
                                step="0.5"
                                min={0}
                                max={50}
                                value={syYears}
                                onChange={(e) => setSyYears(e.target.value)}
                                placeholder="Years"
                                className="focus-ring h-10 w-[96px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                              <Button variant="secondary" size="md" onClick={addSkillYear}>
                                <Plus className="h-4 w-4" /> Add
                              </Button>
                            </div>

                            {(profile.skill_years ?? []).length > 0 ? (
                              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                                {(profile.skill_years ?? []).map((sy) => (
                                  <div
                                    key={sy.skill}
                                    className="flex items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[13px]"
                                  >
                                    <span className="font-semibold text-[var(--ink)]">{sy.skill}</span>
                                    <div className="flex items-center gap-2">
                                      <b className="text-[var(--accent)] tabular-nums">{sy.years} yrs</b>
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
                                        <Trash2 className="h-3.5 w-3.5 text-[var(--muted)] hover:text-[var(--danger)]" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="mt-3 text-[12.5px] text-[var(--muted)]">
                                Add your top 3–5 skills so application forms never leave experience dropdowns blank.
                              </p>
                            )}
                          </div>

                          <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => prevSection && setActive(prevSection)}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("skills", nextSection ?? "education")}>
                              Save &amp; next: Education <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ 5. EDUCATION & CONTACT */}
                    {active === "education" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-bold text-[var(--accent)]">Step 5 of 6</p>
                          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Education &amp; contact details
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Double-check what was parsed from your resume — these go into every application header.
                          </p>
                        </div>

                        <section className="card flex flex-1 flex-col gap-4 p-6 sm:p-8">
                          <div className="flex items-center gap-2 text-[12px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">
                            <UserRound className="h-3.5 w-3.5" /> Applicant identity {autoFilledFromResume && <AutoBadge />}
                          </div>
                          <div className="grid gap-3.5 sm:grid-cols-2">
                            <div>
                              <label htmlFor="ob-fn" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">First name</label>
                              <input id="ob-fn" value={profile.first_name} onChange={(e) => setField("first_name", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-ln" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">Last name</label>
                              <input id="ob-ln" value={profile.last_name} onChange={(e) => setField("last_name", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-em" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">Email</label>
                              <input id="ob-em" type="email" value={profile.email} onChange={(e) => setField("email", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-ph" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">Mobile number</label>
                              <input id="ob-ph" type="tel" value={profile.phone} onChange={(e) => setField("phone", e.target.value)} placeholder="+91 98765 43210" className="focus-ring h-10 w-full rounded-[11px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                          </div>

                          <div className="grid gap-3.5 sm:grid-cols-3">
                            <div>
                              <label htmlFor="ob-pcity" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">City</label>
                              <input id="ob-pcity" value={profile.city} onChange={(e) => setField("city", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-st" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">State</label>
                              <input id="ob-st" value={profile.state} onChange={(e) => setField("state", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-pin" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">PIN code</label>
                              <input id="ob-pin" value={profile.postal_code} onChange={(e) => setField("postal_code", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                          </div>

                          <div className="grid gap-3.5 sm:grid-cols-3">
                            <div>
                              <label htmlFor="ob-deg" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">Highest degree</label>
                              <input id="ob-deg" value={profile.degree} onChange={(e) => setField("degree", e.target.value)} placeholder="e.g. B.Tech CSE" className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-col" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">College / University</label>
                              <input id="ob-col" value={profile.college} onChange={(e) => setField("college", e.target.value)} className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-gy" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">Graduation year</label>
                              <input id="ob-gy" type="number" min={1950} max={2100} value={profile.graduation_year} onChange={(e) => setField("graduation_year", e.target.value === "" ? "" : Number(e.target.value))} placeholder="e.g. 2024" className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                            </div>
                          </div>

                          <div className="grid gap-3.5 sm:grid-cols-3">
                            <div>
                              <label htmlFor="ob-li" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">LinkedIn</label>
                              <input id="ob-li" type="url" value={profile.linkedin} onChange={(e) => setField("linkedin", e.target.value)} placeholder="https://linkedin.com/in/..." className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-gh" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">GitHub</label>
                              <input id="ob-gh" type="url" value={profile.github} onChange={(e) => setField("github", e.target.value)} placeholder="https://github.com/..." className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                            </div>
                            <div>
                              <label htmlFor="ob-pf" className="mb-1 block text-[13px] font-bold text-[var(--ink)]">Portfolio</label>
                              <input id="ob-pf" type="url" value={profile.portfolio} onChange={(e) => setField("portfolio", e.target.value)} placeholder="https://..." className="focus-ring h-10 w-full rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                            </div>
                          </div>

                          <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => prevSection && setActive(prevSection)}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("education", nextSection ?? "review")}>
                              Save &amp; review <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ 6. VERIFY & FINISH */}
                    {active === "review" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-bold text-[var(--accent)]">Step 6 of 6</p>
                          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Verify &amp; launch your job feed
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Confirm everything looks right before we run your personalized match scan.
                          </p>
                        </div>

                        <section className="card flex flex-1 flex-col gap-5 p-6 sm:p-8">
                          <div className="grid gap-3 sm:grid-cols-2">
                            {[
                              { id: "resume" as SectionId, title: "Resume", value: resumeUploaded ? resumeFileName : "Not uploaded yet" },
                              { id: "roles" as SectionId, title: "Target roles", value: keywords.length ? keywords.join(", ") : "None added" },
                              { id: "roles" as SectionId, title: "Locations", value: [...locations, remoteOk ? "Remote" : ""].filter(Boolean).join(", ") || "Any India" },
                              { id: "experience" as SectionId, title: "Exp / Notice / CTC", value: `${profile.experience_years === "" ? "—" : `${profile.experience_years}y`} · ${profile.notice_period_days === "" ? "—" : `${profile.notice_period_days}d`} · ${profile.expected_ctc_lpa === "" ? "—" : `₹${profile.expected_ctc_lpa} LPA`}` },
                              { id: "skills" as SectionId, title: "Skills", value: skills.length ? `${skills.slice(0, 4).join(", ")}${skills.length > 4 ? ` +${skills.length - 4}` : ""}` : "None added" },
                              { id: "education" as SectionId, title: "Contact & edu", value: [profile.phone, profile.degree].filter(Boolean).join(" · ") || "Incomplete" },
                            ].map((row) => (
                              <button
                                key={row.title}
                                type="button"
                                onClick={() => setActive(row.id)}
                                className="focus-ring flex flex-col items-start rounded-[14px] border border-[var(--line)] bg-[var(--off)] p-3.5 text-left transition hover:border-[var(--border-strong)]"
                              >
                                <span className="text-[11.5px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase">
                                  {row.title} · edit
                                </span>
                                <b className="mt-1 line-clamp-1 text-[13.5px] text-[var(--ink)]">{row.value}</b>
                              </button>
                            ))}
                          </div>

                          <div>
                            <label htmlFor="ob-pco" className="mb-1.5 block text-[13px] font-bold text-[var(--ink)]">
                              Past companies <span className="font-normal text-[var(--muted)]">(optional · powers referral finder)</span>
                            </label>
                            <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5">
                              {pastCompanies.map((c) => (
                                <span key={c} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--ink)]">
                                  {c}
                                  <button type="button" onClick={() => setPastCompanies((p) => p.filter((x) => x !== c))} aria-label={`Remove ${c}`}>
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <input
                                id="ob-pco"
                                value={companyDraft}
                                onChange={(e) => setCompanyDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === ",") {
                                    e.preventDefault();
                                    addTag(companyDraft, pastCompanies, setPastCompanies, setCompanyDraft);
                                  }
                                }}
                                onBlur={() => addTag(companyDraft, pastCompanies, setPastCompanies, setCompanyDraft)}
                                placeholder="e.g. Infosys, Zoho…"
                                className="min-w-[140px] flex-1 bg-transparent text-[13.5px] outline-none"
                              />
                            </div>
                          </div>

                          <p className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
                            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--success)]" />
                            {missingCount === 0
                              ? "All key matching & auto-apply details are complete."
                              : `${missingCount} optional detail(s) still blank — you can update anytime in Settings.`}
                          </p>

                          <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => prevSection && setActive(prevSection)}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void finishOnboarding()}>
                              Save &amp; open dashboard <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}
                  </div>
                )}
              </main>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
