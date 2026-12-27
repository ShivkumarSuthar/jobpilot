"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Eye,
  FileText,
  GraduationCap,
  Info,
  Loader2,
  MapPin,
  Phone,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { FilePreview } from "@/components/FilePreview";
import { swalError, useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { CHROME_STORE_URL } from "@/lib/site";
import type { AppConfig, ApplyProfile, Stats, User, YesNo } from "@/lib/types";

const ROLE_CHIPS = [
  "Backend Developer",
  "UI/UX Designer",
  "DevOps Engineer",
  "Product Manager",
  "Data Analyst",
  "Mobile Engineer",
];

const EXCLUDE_SUGGESTIONS = ["Sales", "BPO", "Telecaller", "Customer Support", "Staffing", "Architect"];
const CITY_CHIPS = ["Bengaluru", "Pune", "Hyderabad", "Jaipur", "Delhi NCR", "Mumbai"];
const WORK_MODES = ["Remote", "Hybrid", "On-site"] as const;
const EMP_TYPES = ["Full-time", "Contract / C2H", "Part-time", "Freelance"] as const;
const NOTICE_OPTIONS = [
  { label: "Immediate", days: 0 },
  { label: "15 days", days: 15 },
  { label: "30 days", days: 30 },
  { label: "60 days", days: 60 },
  { label: "90 days", days: 90 },
] as const;

const SKILL_RANGES = [
  { label: "<1 yr", value: 0.5 },
  { label: "1–2 yrs", value: 2 },
  { label: "3–5 yrs", value: 4 },
  { label: "5+ yrs", value: 6 },
] as const;

const TRAVEL_OPTS = ["None", "Occasional", "Frequent"] as const;

type SectionId = "resume" | "roles" | "experience" | "skills" | "education" | "review";

const SECTIONS: { id: SectionId; num: number; label: string }[] = [
  { id: "resume", num: 1, label: "Upload resume" },
  { id: "roles", num: 2, label: "Target roles & cities" },
  { id: "experience", num: 3, label: "Experience & CTC" },
  { id: "skills", num: 4, label: "Skills & years" },
  { id: "education", num: 5, label: "Education & contact" },
  { id: "review", num: 6, label: "Verify & finish" },
];

export const ONBOARDING_WELCOME_KEY = "aa_onboarding_welcome";
/** Setup was finished before the email/mobile check: the first search still has to start. */
export const FIRST_SEARCH_KEY = "aa_first_search";

function extrasKey(userId: number) {
  return `aa_onboarding_extras:${userId}`;
}

interface OnboardingExtras {
  work_mode: (typeof WORK_MODES)[number];
  employment_type: (typeof EMP_TYPES)[number];
  relevant_exp: string;
  ctc_negotiable: boolean;
  serving_notice: boolean;
  last_working_day: string;
  notice_buyout: "" | "yes" | "no" | "negotiable";
  holding_offer: YesNo;
  reason_for_change: string;
  certs_tools: string[];
  cgpa: string;
  active_backlogs: YesNo;
  willing_to_travel: (typeof TRAVEL_OPTS)[number];
  blocked_companies: string[];
}

const DEFAULT_EXTRAS: OnboardingExtras = {
  work_mode: "Remote",
  employment_type: "Full-time",
  relevant_exp: "",
  ctc_negotiable: false,
  serving_notice: false,
  last_working_day: "",
  notice_buyout: "",
  holding_offer: "",
  reason_for_change: "",
  certs_tools: [],
  cgpa: "",
  active_backlogs: "",
  willing_to_travel: "Occasional",
  blocked_companies: [],
};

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

function rangeBucket(years: number | "" | undefined): number | null {
  if (years === "" || years === undefined) return null;
  if (years < 1) return 0.5;
  if (years <= 2) return 2;
  if (years <= 5) return 4;
  return 6;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function AutoBadge({ label = "Auto-filled · Verify" }: { label?: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--success)]">
      {label}
    </span>
  );
}

function InfoTip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex shrink-0 items-center align-middle">
      <button
        type="button"
        aria-label={text}
        className="focus-ring inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--muted)] transition hover:text-[var(--ink)]"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2 w-[230px] -translate-x-1/2 rounded-[10px] bg-[var(--deep)] px-3 py-2 text-left text-[11.5px] leading-[1.4] font-medium text-[var(--off)] opacity-0 shadow-lg transition duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`focus-ring relative h-5 w-9 shrink-0 rounded-full transition ${
        checked ? "bg-[var(--green)]" : "bg-[var(--line)]"
      }`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${
          checked ? "left-[18px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

function YesNoToggle({ value, onChange, uppercase = true }: { value: YesNo; onChange: (v: YesNo) => void; uppercase?: boolean }) {
  return (
    <div className="inline-flex shrink-0 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5">
      {(["yes", "no"] as const).map((opt) => {
        const on = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(on ? "" : opt)}
            className={`focus-ring rounded-full px-3 py-1 text-[11.5px] font-bold transition ${
              uppercase ? "uppercase" : "capitalize"
            } ${on ? "bg-[var(--green)] text-white" : "text-[var(--muted)] hover:text-[var(--ink)]"}`}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

export function OnboardingFlow() {
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [active, setActive] = useState<SectionId>("resume");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profile, setProfile] = useState<ApplyProfile>(emptyApplyProfile);
  const [extras, setExtras] = useState<OnboardingExtras>(DEFAULT_EXTRAS);
  const [autoFilledFromResume, setAutoFilledFromResume] = useState(false);
  const [resumeUploaded, setResumeUploaded] = useState(false);
  const [resumeFileName, setResumeFileName] = useState("");
  const [resumeSizeLabel, setResumeSizeLabel] = useState("");
  const [resumePreviewOpen, setResumePreviewOpen] = useState(false);
  const [verifiedSections, setVerifiedSections] = useState<Set<SectionId>>(new Set());

  // Section 2
  const [keywords, setKeywords] = useState<string[]>([]);
  const [roleDraft, setRoleDraft] = useState("");
  const [locations, setLocations] = useState<string[]>([]);
  const [cityDraft, setCityDraft] = useState("");
  const [addingCity, setAddingCity] = useState(false);
  const [titleExclude, setTitleExclude] = useState<string[]>([]);
  const [excludeDraft, setExcludeDraft] = useState("");
  const [blockedDraft, setBlockedDraft] = useState("");
  const [showExclusions, setShowExclusions] = useState(false);

  // Section 3
  const [pastCompanies, setPastCompanies] = useState<string[]>([]);
  const [pastCompDraft, setPastCompDraft] = useState("");
  const [showMoreElig, setShowMoreElig] = useState(false);

  // Section 4
  const [skills, setSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState("");
  const [addingSkill, setAddingSkill] = useState(false);
  const [certDraft, setCertDraft] = useState("");

  // Section 5 combined location input display
  const locationDisplay = useMemo(
    () => [profile.city, profile.state, profile.country].filter(Boolean).join(", "),
    [profile.city, profile.state, profile.country],
  );

  const loadExtras = useCallback((uid: number) => {
    try {
      const raw = localStorage.getItem(extrasKey(uid));
      if (raw) setExtras({ ...DEFAULT_EXTRAS, ...(JSON.parse(raw) as Partial<OnboardingExtras>) });
    } catch {
      /* ignore */
    }
  }, []);

  const saveExtrasLocal = useCallback(
    (next: OnboardingExtras) => {
      if (!user?.id) return;
      try {
        localStorage.setItem(extrasKey(user.id), JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [user?.id],
  );

  const setExtra = <K extends keyof OnboardingExtras>(k: K, v: OnboardingExtras[K]) => {
    setExtras((prev) => {
      const next = { ...prev, [k]: v };
      saveExtrasLocal(next);
      return next;
    });
  };

  const applyServerState = useCallback(
    (
      meRes: User,
      statsRes: Stats,
      cfgRes: AppConfig,
      profRes: { profile: ApplyProfile; suggested: ApplyProfile; suggested_past_companies?: string[] } | null,
      resMeta?: { name: string | null; characters: number; preview: string; text?: string } | null,
    ) => {
      setUser(meRes);
      setStats(statsRes);
      setConfig(cfgRes);
      setResumeUploaded(!!statsRes.resume_found);
      if (statsRes.resume_found) {
        setResumeFileName((prev) => resMeta?.name || prev || "Resume on file");
      }
      setAutoFilledFromResume(!!cfgRes.meta?.from_resume);

      setKeywords((cfgRes.search?.keywords ?? []).filter(Boolean));
      setTitleExclude((cfgRes.search?.title_exclude ?? []).filter(Boolean));
      setLocations((cfgRes.search?.locations ?? []).filter(Boolean));
      setSkills((cfgRes.search?.skills ?? []).filter(Boolean));
      const savedCompanies = (cfgRes.profile?.past_companies ?? []).filter(Boolean);
      const suggestedCompanies = (profRes?.suggested_past_companies ?? []).filter(Boolean);
      setPastCompanies(savedCompanies.length > 0 ? savedCompanies : suggestedCompanies);

      const merged = mergeProfile(profRes?.profile ?? emptyApplyProfile(), profRes?.suggested ?? emptyApplyProfile());
      if (!merged.email && meRes.email) merged.email = meRes.email;
      setProfile(merged);

      if (cfgRes.search?.remote_ok === true) {
        setExtras((prev) => ({ ...prev, work_mode: prev.work_mode || "Remote" }));
      }
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.me(),
      api.stats(),
      api.config(),
      api.applyProfile().catch(() => null),
      api.resume().catch(() => null),
    ])
      .then(([meRes, statsRes, cfgRes, profRes, resMeta]) => {
        if (!alive) return;
        loadExtras(meRes.id);
        applyServerState(meRes, statsRes, cfgRes, profRes, resMeta);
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
  }, [applyServerState, loadExtras]);

  useEffect(() => {
    if (active === "review") {
      router.prefetch("/dashboard");
    }
  }, [active, router]);

  function setField<K extends keyof ApplyProfile>(key: K, val: ApplyProfile[K]) {
    setProfile((prev) => ({ ...prev, [key]: val }));
  }

  function addTag(raw: string, list: string[], setList: (v: string[]) => void, setDraft: (v: string) => void) {
    const clean = raw.trim().replace(/,+$/, "");
    if (!clean) return;
    if (!list.some((x) => x.toLowerCase() === clean.toLowerCase())) setList([...list, clean]);
    setDraft("");
  }

  function toggleTag(value: string, list: string[], setList: (v: string[]) => void) {
    const exists = list.some((x) => x.toLowerCase() === value.toLowerCase());
    setList(exists ? list.filter((x) => x.toLowerCase() !== value.toLowerCase()) : [...list, value]);
  }

  function setSkillRangeYears(skillName: string, yrs: number) {
    const current = profile.skill_years ?? [];
    const rest = current.filter((s) => s.skill.toLowerCase() !== skillName.toLowerCase());
    setField("skill_years", [...rest, { skill: skillName, years: yrs }]);
  }

  function getSkillYears(skillName: string): number | "" {
    const found = (profile.skill_years ?? []).find((s) => s.skill.toLowerCase() === skillName.toLowerCase());
    return found ? found.years : "";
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
      const [meRes, statsRes, cfgRes, profRes, resMeta] = await Promise.all([
        api.me(),
        api.stats(),
        api.config(),
        api.applyProfile().catch(() => null),
        api.resume().catch(() => null),
      ]);
      applyServerState(meRes, statsRes, cfgRes, profRes, resMeta);
      if (res.personalized?.keywords?.length) setKeywords(res.personalized.keywords.slice(0, 6));
      setResumeUploaded(true);
      setResumeFileName(file.name);
      setResumeSizeLabel(formatBytes(file.size));
      setAutoFilledFromResume(true);
      setVerifiedSections((prev) => new Set(prev).add("resume"));
      toast("Resume parsed — review your auto-filled details.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not read resume", "error");
    } finally {
      setUploading(false);
    }
  }

  function openPreview() {
    setResumePreviewOpen(true);
  }

  function handleLocationInput(val: string) {
    const parts = val.split(",").map((s) => s.trim());
    setProfile((prev) => ({
      ...prev,
      city: parts[0] ?? "",
      state: parts[1] ?? "",
      country: parts[2] ?? (parts.length > 2 ? "" : prev.country || "India"),
    }));
  }

  const parseSummary = useMemo(() => {
    const checks = [
      keywords.length > 0,
      skills.length > 0,
      profile.experience_years !== "",
      !!profile.current_title,
      !!(profile.current_company || pastCompanies.length > 0),
      !!profile.email,
      !!profile.phone,
      !!(profile.linkedin || profile.github || profile.portfolio),
      !!profile.city,
      !!(profile.degree && (profile.college || profile.graduation_year)),
    ];
    const found = checks.filter(Boolean).length;
    const total = checks.length;
    return { found, total, pct: Math.round((found / total) * 100) };
  }, [keywords, skills, profile, pastCompanies]);

  const strength = useMemo(() => {
    let score = 0;
    if (resumeUploaded || stats?.resume_found) score += 20;
    if (keywords.length > 0) score += 15;
    if (locations.length > 0 || extras.work_mode === "Remote") score += 5;
    if (profile.experience_years !== "") score += 10;
    if (profile.notice_period_days !== "") score += 10;
    if (profile.expected_ctc_lpa !== "") score += 10;
    if (skills.length > 0) score += 10;
    if (profile.first_name && profile.phone) score += 10;
    if (profile.degree && profile.graduation_year !== "") score += 5;
    if (profile.work_authorized !== "" && profile.relocate !== "") score += 5;
    return Math.min(100, score);
  }, [resumeUploaded, stats?.resume_found, keywords, locations, extras.work_mode, profile, skills]);

  /* What a job application can't go out without. No way around it: a half-empty profile fills company forms wrong.
     Same list as the server's setup check (api._setup), which sends an unfinished account back here. */
  const missing = useMemo(() => {
    const all: { section: SectionId; what: string; ok: boolean }[] = [
      { section: "resume", what: "your resume", ok: resumeUploaded },
      { section: "roles", what: "a target role", ok: keywords.length > 0 },
      { section: "experience", what: "your years of experience", ok: profile.experience_years !== "" },
      { section: "skills", what: "your skills", ok: skills.length > 0 },
      { section: "education", what: "your first name", ok: !!profile.first_name.trim() },
      { section: "education", what: "your mobile number", ok: profile.phone.replace(/\D/g, "").length >= 10 },
      { section: "education", what: "your city", ok: !!profile.city.trim() },
    ];
    return all.filter((m) => !m.ok);
  }, [resumeUploaded, keywords, skills, profile]);

  async function persistAll() {
    const freshCfg = config ?? (await api.config());
    const expYrs = profile.experience_years === "" ? 0 : Number(profile.experience_years);
    const nextCfg: AppConfig = {
      ...freshCfg,
      profile: {
        ...freshCfg.profile,
        name: [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() || freshCfg.profile.name,
        experience_years: expYrs,
        min_salary_lpa: profile.expected_ctc_lpa !== "" ? Number(profile.expected_ctc_lpa) : freshCfg.profile.min_salary_lpa,
        past_companies: pastCompanies.slice(0, 5),
      },
      search: {
        ...freshCfg.search,
        keywords,
        title_exclude: titleExclude,
        locations,
        remote_ok: extras.work_mode === "Remote" || extras.work_mode === "Hybrid",
        skills,
        seniority_filter: true,
      },
    };
    const nextProfile: ApplyProfile = {
      ...profile,
      city: profile.city || locations[0] || "",
      // left empty stays empty: saving 0 told company forms "no experience" for someone who just skipped it
    };
    const [savedCfg] = await Promise.all([api.saveConfig(nextCfg), api.saveApplyProfile(nextProfile)]);
    setConfig(savedCfg);
    saveExtrasLocal(extras);
  }

  async function goNext(current: SectionId, next: SectionId) {
    setSaving(true);
    try {
      await persistAll();
      setVerifiedSections((prev) => new Set(prev).add(current));
      setActive(next);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save changes", "error");
    } finally {
      setSaving(false);
    }
  }

  async function finishOnboarding() {
    if (missing.length > 0) {
      const names = missing.map((m) => m.what);
      const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
      swalError(`Please add ${list}. Company forms are filled from these details.`, "A few details are missing");
      setActive(missing[0].section);
      return;
    }
    setSaving(true);
    let navigating = false;
    try {
      await persistAll();
      setVerifiedSections((prev) => new Set(prev).add("review"));
      let welcomeMsg = "Profile saved — welcome to ApplyAlter!";
      if (user && !user.next_step) {
        // Waited for, so the dashboard finds it running and shows it from the first second.
        await api.startRun(false, true).catch(() => {});
        welcomeMsg = "";
      } else {
        try {
          sessionStorage.setItem(FIRST_SEARCH_KEY, "1"); // the dashboard starts it once they're verified
        } catch {
          /* storage blocked: "Find jobs now" is there */
        }
      }
      try {
        if (welcomeMsg) sessionStorage.setItem(ONBOARDING_WELCOME_KEY, welcomeMsg);
      } catch {
        /* ignore */
      }
      navigating = true;
      setRedirecting(true);
      router.replace("/dashboard");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not finish setup", "error");
    } finally {
      if (!navigating) setSaving(false);
    }
  }

  const isSectionDone = (id: SectionId) => verifiedSections.has(id);
  const topKeySkills = useMemo(() => skills.slice(0, 5), [skills]);
  const isFresher = profile.experience_years === 0;

  return (
    <div className="aa-app-bg">
      <div className="aa-wrap">
        <div className="aa-frame">
          {/* Native ApplyAlter Dark Header */}
          <header className="aa-top flex items-center justify-between gap-4 px-3 sm:px-5" style={{ minBlockSize: 64 }}>
            <BrandLockup variant="dark" iconSize={28} textClassName="text-[18px]" />

            <span className="hidden text-[13.5px] font-medium text-[var(--on-deep-muted)] md:block">
              Upload once, review every auto-filled detail, and unlock matching jobs
            </span>
          </header>

          {/* Native rounded .aa-inner workspace */}
          <div className="aa-inner">
            <div className="grid min-h-0 grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)]">
              {/* Left Sidebar (Desktop) */}
              <aside className="hidden flex-col border-r border-[var(--line)] bg-[var(--panel)] p-5 lg:flex">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-center justify-between text-[12.5px] font-bold">
                    <span className="text-[var(--ink)]">Profile strength</span>
                    <b className="text-[var(--green)] tabular-nums">{strength === 100 ? "100% — Ready!" : `${strength}%`}</b>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <div className="h-full rounded-full bg-[var(--green)] transition-all duration-300" style={{ width: `${strength}%` }} />
                  </div>
                  <p className="mt-2 text-[11.5px] leading-[1.4] text-[var(--muted)]">
                    Jobs at 35% · Match scores at 70% · Auto-apply ready at 100%
                  </p>
                </div>

                <p className="mt-5 mb-2 px-2 text-[11px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">
                  Setup sections
                </p>

                <nav aria-label="Setup sections" className="flex flex-col gap-1">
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
                            ? "bg-[var(--deep)] font-semibold text-white"
                            : "font-medium text-[var(--anav-text)] hover:bg-[var(--anav-hover-bg)]"
                        }`}
                      >
                        <span className="truncate">
                          {s.num}. {s.label}
                        </span>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                            on
                              ? "bg-white text-[var(--deep)]"
                              : done
                                ? "bg-[var(--green)] text-white"
                                : "bg-[var(--line)] text-[var(--muted)]"
                          }`}
                        >
                          {done && !on ? <Check className="h-3 w-3" /> : s.num}
                        </span>
                      </button>
                    );
                  })}
                </nav>

                <p className="mt-auto px-2 pt-5 text-[12px] leading-[1.45] text-[var(--muted)]">
                  Auto-saved between steps.
                  <br />
                  Never stores gender, caste, disability, DOB, Aadhaar or PAN.
                </p>
              </aside>

              {/* Main Right Workspace */}
              <main className="flex min-w-0 flex-col overflow-y-auto px-4 py-5 sm:px-8 sm:py-7 lg:px-12 lg:py-8">
                {/* Mobile step strip */}
                <div className="mb-4 flex gap-2 overflow-x-auto pb-1 lg:hidden">
                  {SECTIONS.map((s) => {
                    const on = active === s.id;
                    const done = isSectionDone(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActive(s.id)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${
                          on
                            ? "bg-[var(--deep)] text-white"
                            : done
                              ? "bg-[var(--success-soft)] text-[var(--success)]"
                              : "border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]"
                        }`}
                      >
                        {s.num}. {s.label}
                      </button>
                    );
                  })}
                </div>

                {loading ? (
                  <div className="mx-auto h-[420px] w-full max-w-[760px] animate-pulse rounded-[20px] border border-[var(--line)] bg-[var(--surface)]" />
                ) : (
                  <div className="mx-auto flex w-full max-w-[760px] flex-col">
                    {/* ------------------------------------------------ STEP 1: UPLOAD RESUME */}
                    {active === "resume" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-semibold text-[var(--green)]">Step 1 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                            Upload your resume
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            We’ll auto-fill your roles, experience, skills, education, and links — you can review and
                            edit anything in the next steps.
                          </p>
                        </div>

                        <section className="card p-6 sm:p-7">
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
                                className={`flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-4 py-3.5 transition ${
                                  dragOver
                                    ? "border-dashed border-[var(--green)] bg-[var(--accent-soft)]"
                                    : "border-[var(--green)]/30 bg-[var(--success-soft)]/55"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3.5">
                                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[var(--deep)] text-[11px] font-extrabold text-white uppercase">
                                    {resumeFileName.toLowerCase().endsWith(".doc") || resumeFileName.toLowerCase().endsWith(".docx")
                                      ? "DOC"
                                      : "PDF"}
                                  </span>
                                  <div className="min-w-0">
                                    <b className="block truncate text-[14.5px] text-[var(--ink)]">{resumeFileName}</b>
                                    <span className="text-[12.5px] font-medium text-[var(--green)]">
                                      {resumeSizeLabel ? `${resumeSizeLabel} · ` : ""}
                                      {parseSummary.pct}% data fetched ({parseSummary.found}/{parseSummary.total} fields)
                                    </span>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <Button variant="secondary" size="sm" onClick={openPreview}>
                                    <Eye className="h-3.5 w-3.5" /> Preview
                                  </Button>
                                  <Button variant="secondary" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
                                    Replace file
                                  </Button>
                                </div>
                              </div>

                              <ul className="mt-4 divide-y divide-[var(--line)]">
                                {[
                                  {
                                    label: "Roles & skills",
                                    ok: keywords.length > 0 && skills.length > 0,
                                    sub:
                                      keywords.length || skills.length
                                        ? `${keywords.length} roles · ${skills.length} skills found`
                                        : "Add in Step 2",
                                    step: "roles" as SectionId,
                                    stepLabel: "Step 2 →",
                                  },
                                  {
                                    label: "Experience",
                                    ok: profile.experience_years !== "",
                                    sub:
                                      profile.experience_years !== ""
                                        ? `${profile.experience_years} yrs · ${profile.current_title ? profile.current_title : "Verify title"}`
                                        : "Add in Step 3",
                                    step: "experience" as SectionId,
                                    stepLabel: "Step 3 →",
                                  },
                                  {
                                    label: "Contact & links",
                                    ok: !!(profile.email && (profile.phone || profile.linkedin)),
                                    sub: [
                                      profile.email ? "Email" : "",
                                      profile.phone ? "phone" : "",
                                      profile.linkedin ? "LinkedIn" : "",
                                      profile.github ? "GitHub" : "",
                                    ]
                                      .filter(Boolean)
                                      .join(", ")
                                      ? `${[profile.email ? "Email" : "", profile.phone ? "phone" : "", profile.linkedin ? "LinkedIn" : "", profile.github ? "GitHub" : ""].filter(Boolean).join(", ")} found`
                                      : "Add in Step 5",
                                    step: "education" as SectionId,
                                    stepLabel: "Step 5 →",
                                  },
                                  {
                                    label: "Education",
                                    ok: !!(profile.degree && profile.college && profile.graduation_year),
                                    sub: profile.degree
                                      ? `${profile.degree}${profile.college ? "" : " · college missing"}${profile.graduation_year ? "" : " · year missing"}`
                                      : "Not found — add in Step 5",
                                    step: "education" as SectionId,
                                    stepLabel: "Step 5 →",
                                  },
                                  {
                                    label: "CTC & notice period",
                                    ok: profile.notice_period_days !== "" && profile.expected_ctc_lpa !== "",
                                    sub:
                                      profile.notice_period_days !== "" && profile.expected_ctc_lpa !== ""
                                        ? `${profile.notice_period_days}d notice · ₹${profile.expected_ctc_lpa} LPA`
                                        : "Add in Step 3",
                                    step: "experience" as SectionId,
                                    stepLabel: "Step 3 →",
                                  },
                                ].map((row) => (
                                  <li key={row.label} className="flex items-center justify-between gap-4 py-3.5">
                                    <div className="flex min-w-0 items-center gap-3.5">
                                      <span
                                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
                                          row.ok
                                            ? "bg-[var(--success-soft)] text-[var(--success)]"
                                            : "bg-[var(--warning-soft)] text-[var(--warning)]"
                                        }`}
                                      >
                                        {row.ok ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                                      </span>
                                      <div className="min-w-0">
                                        <b className="block text-[14px] text-[var(--ink)]">{row.label}</b>
                                        <span className={`text-[12.5px] ${row.ok ? "text-[var(--muted)]" : "text-[var(--warning)]"}`}>
                                          {row.sub}
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setActive(row.step)}
                                      className="focus-ring shrink-0 text-[13px] font-semibold text-[var(--ink)] hover:text-[var(--green)]"
                                    >
                                      {row.stepLabel}
                                    </button>
                                  </li>
                                ))}
                              </ul>

                              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                                <span className="text-[12.5px] text-[var(--muted)]">Edit or correct any field in the next steps.</span>
                                <button
                                  type="button"
                                  onClick={() => setActive("roles")}
                                  className="focus-ring inline-flex h-11 items-center gap-2 rounded-[12px] bg-[var(--deep)] px-5 text-[14px] font-semibold text-white transition hover:bg-[var(--deep-hover)]"
                                >
                                  Next: Target roles &amp; cities <ArrowRight className="h-4 w-4" />
                                </button>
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
                                className={`flex flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed px-6 py-14 text-center transition ${
                                  dragOver
                                    ? "border-[var(--green)] bg-[var(--accent-soft)]"
                                    : "border-[var(--border-strong)] bg-[var(--off)]"
                                }`}
                              >
                                <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--success-soft)] text-[var(--green)]">
                                  <CloudUpload className="h-6 w-6" />
                                </span>
                                <b className="text-[17px] text-[var(--ink)]">Drop your PDF or DOCX here</b>
                                <span className="text-[13px] text-[var(--muted)]">Max 5 MB · Single-column resumes parse best</span>
                                <Button variant="primary" size="md" loading={uploading} onClick={() => fileRef.current?.click()} className="mt-1">
                                  {uploading ? "Reading resume…" : "Choose file"}
                                </Button>
                              </div>

                              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                                <button
                                  type="button"
                                  onClick={() => setActive("roles")}
                                  className="text-[13px] font-medium text-[var(--muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                                >
                                  No file handy? Enter details manually
                                </button>
                                <Button variant="primary" size="md" disabled>
                                  Next: Target roles &amp; cities <ArrowRight className="h-4 w-4" />
                                </Button>
                              </div>
                            </>
                          )}
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 2: TARGET ROLES & CITIES */}
                    {active === "roles" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-semibold text-[var(--green)]">Step 2 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                            Target roles &amp; cities
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Verify or edit what roles you want — even if your resume focuses on a different role.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7">
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <label htmlFor="ob-roles" className="text-[13.5px] font-semibold text-[var(--ink)]">
                                Target roles <span className="font-normal text-[var(--muted)]">(add any role you qualify for)</span>
                              </label>
                              {autoFilledFromResume && <AutoBadge />}
                            </div>
                            <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5">
                              {keywords.map((r) => (
                                <span
                                  key={r}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--deep)] px-3 py-1 text-[12.5px] font-semibold text-white"
                                >
                                  {r}
                                  <button type="button" onClick={() => setKeywords((p) => p.filter((x) => x !== r))} aria-label={`Remove ${r}`}>
                                    <X className="h-3 w-3 opacity-80" />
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
                                placeholder="Add another role…"
                                className="min-w-[140px] flex-1 bg-transparent text-[13.5px] outline-none"
                              />
                            </div>
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {ROLE_CHIPS.filter((r) => !keywords.some((k) => k.toLowerCase() === r.toLowerCase())).map((r) => (
                                <button
                                  key={r}
                                  type="button"
                                  onClick={() => setKeywords((p) => [...p, r])}
                                  className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-[12px] font-medium text-[var(--muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                                >
                                  + {r}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-5">
                            <h2 className="text-[15.5px] font-semibold text-[var(--ink)]">Work Mode</h2>

                            <div className="mt-3">
                              <span className="mb-1.5 block text-[12.5px] font-semibold text-[var(--muted)]">Work mode preference</span>
                              <div className="grid grid-cols-3 rounded-[11px] border border-[var(--line)] bg-[var(--surface-2)]/65 p-1">
                                {WORK_MODES.map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => setExtra("work_mode", m)}
                                    className={`focus-ring rounded-[8px] py-2 text-[13px] font-semibold transition ${
                                      extras.work_mode === m
                                        ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                                        : "text-[var(--muted)] hover:text-[var(--ink)]"
                                    }`}
                                  >
                                    {m}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="mt-4">
                              <span className="mb-1.5 block text-[12.5px] font-semibold text-[var(--muted)]">Employment type</span>
                              <div className="grid grid-cols-2 overflow-hidden rounded-[11px] border border-[var(--line)] bg-[var(--surface)] sm:grid-cols-4">
                                {EMP_TYPES.map((t, i) => (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => setExtra("employment_type", t)}
                                    className={`focus-ring py-2 text-[13px] font-semibold transition ${
                                      i > 0 ? "border-l border-[var(--line)]" : ""
                                    } ${
                                      extras.employment_type === t
                                        ? "bg-[var(--deep)] text-white"
                                        : "text-[var(--muted)] hover:bg-[var(--off)] hover:text-[var(--ink)]"
                                    }`}
                                  >
                                    {t}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="mt-4">
                              <span className="mb-1.5 block text-[12.5px] font-semibold text-[var(--muted)]">Preferred Cities</span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {CITY_CHIPS.map((c) => {
                                  const on = locations.some((x) => x.toLowerCase() === c.toLowerCase());
                                  return (
                                    <button
                                      key={c}
                                      type="button"
                                      onClick={() => toggleTag(c, locations, setLocations)}
                                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[12.5px] transition ${
                                        on
                                          ? "border-[var(--green)] bg-[var(--success-soft)] font-bold text-[var(--ink)]"
                                          : "border-[var(--line)] bg-[var(--surface)] font-medium text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                                      }`}
                                    >
                                      {c}
                                    </button>
                                  );
                                })}
                                {locations
                                  .filter((c) => !CITY_CHIPS.includes(c))
                                  .map((c) => (
                                    <button
                                      key={c}
                                      type="button"
                                      onClick={() => setLocations((p) => p.filter((x) => x !== c))}
                                      className="inline-flex items-center gap-1 rounded-full border border-[var(--green)] bg-[var(--success-soft)] px-3 py-1 text-[12.5px] font-bold text-[var(--ink)]"
                                    >
                                      {c} <X className="h-3 w-3" />
                                    </button>
                                  ))}
                                {addingCity ? (
                                  <input
                                    autoFocus
                                    value={cityDraft}
                                    onChange={(e) => setCityDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" || e.key === ",") {
                                        e.preventDefault();
                                        addTag(cityDraft, locations, setLocations, setCityDraft);
                                        setAddingCity(false);
                                      } else if (e.key === "Escape") {
                                        setAddingCity(false);
                                      }
                                    }}
                                    onBlur={() => {
                                      addTag(cityDraft, locations, setLocations, setCityDraft);
                                      setAddingCity(false);
                                    }}
                                    placeholder="City name"
                                    className="focus-ring h-7 w-[112px] rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[12.5px]"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setAddingCity(true)}
                                    className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-[12.5px] font-medium text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                                  >
                                    + Add city
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Collapsible Exclusions */}
                            <div className="mt-4 overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--off)]">
                              <button
                                type="button"
                                onClick={() => setShowExclusions((v) => !v)}
                                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-semibold text-[var(--ink)]"
                              >
                                <span className="flex items-center gap-2">
                                  {showExclusions ? <ChevronUp className="h-4 w-4 text-[var(--muted)]" /> : <ChevronDown className="h-4 w-4 text-[var(--muted)]" />}
                                  Exclude titles, companies &amp; company type
                                  <span className="font-normal text-[var(--muted)]">(e.g. current employer, staffing)</span>
                                </span>
                              </button>
                              {showExclusions && (
                                <div className="space-y-3 border-t border-[var(--line)] bg-[var(--surface)] p-4">
                                  <div>
                                    <label htmlFor="ob-excl" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">
                                      Never show these titles
                                    </label>
                                    <div className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--line)] px-2.5 py-1">
                                      {titleExclude.map((t) => (
                                        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--danger)]">
                                          {t}
                                          <button type="button" onClick={() => setTitleExclude((p) => p.filter((x) => x !== t))}>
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
                                        placeholder="Type & press Enter…"
                                        className="min-w-[120px] flex-1 bg-transparent text-[13px] outline-none"
                                      />
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                      {EXCLUDE_SUGGESTIONS.filter((t) => !titleExclude.includes(t)).map((t) => (
                                        <button
                                          key={t}
                                          type="button"
                                          onClick={() => setTitleExclude((p) => [...p, t])}
                                          className="rounded-full border border-[var(--line)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted)]"
                                        >
                                          + {t}
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  <div>
                                    <label htmlFor="ob-blk" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">
                                      Blocked companies (draft)
                                    </label>
                                    <div className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--line)] px-2.5 py-1">
                                      {extras.blocked_companies.map((c) => (
                                        <span key={c} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--ink)]">
                                          {c}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExtra(
                                                "blocked_companies",
                                                extras.blocked_companies.filter((x) => x !== c),
                                              )
                                            }
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </span>
                                      ))}
                                      <input
                                        id="ob-blk"
                                        value={blockedDraft}
                                        onChange={(e) => setBlockedDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter" || e.key === ",") {
                                            e.preventDefault();
                                            const clean = blockedDraft.trim();
                                            if (clean && !extras.blocked_companies.includes(clean)) {
                                              setExtra("blocked_companies", [...extras.blocked_companies, clean]);
                                            }
                                            setBlockedDraft("");
                                          }
                                        }}
                                        placeholder="e.g. current employer"
                                        className="min-w-[140px] flex-1 bg-transparent text-[13px] outline-none"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => setActive("resume")}>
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
                                void goNext("roles", "experience");
                              }}
                            >
                              Save &amp; continue <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 3: EXPERIENCE, NOTICE & CTC */}
                    {active === "experience" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-semibold text-[var(--green)]">Step 3 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                            Experience, Notice &amp; CTC
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Top filters Indian recruiters check first — auto-filled from your resume.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-4 p-6 sm:p-7">
                          <div className="grid gap-3.5 sm:grid-cols-[1fr_1fr_1.4fr]">
                            <div>
                              <div className="mb-1 flex items-center justify-between gap-1">
                                <label htmlFor="ob-ey" className="text-[13px] font-semibold text-[var(--ink)]">
                                  Total Experience
                                </label>
                                {autoFilledFromResume && profile.experience_years !== "" && (
                                  <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--muted)]">
                                    Auto-filled
                                  </span>
                                )}
                              </div>
                              <input
                                id="ob-ey"
                                type="number"
                                step="0.1"
                                min={0}
                                max={60}
                                value={profile.experience_years}
                                onChange={(e) => setField("experience_years", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="e.g. 2.5 yrs"
                                className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                              <div className="mt-1.5 flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
                                <span>Fresher? Set 0</span>
                                <Toggle
                                  checked={isFresher}
                                  label="Fresher toggle"
                                  onChange={(on) => setField("experience_years", on ? 0 : "")}
                                />
                              </div>
                            </div>

                            <div>
                              <label htmlFor="ob-rel" className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                                Relevant Exp <span className="font-normal text-[var(--muted)]">(opt)</span>
                                <InfoTip text="Years spent specifically in your target role (e.g. 3.5 yrs in React out of 4.1 yrs total)." />
                              </label>
                              <input
                                id="ob-rel"
                                value={extras.relevant_exp}
                                onChange={(e) => setExtra("relevant_exp", e.target.value)}
                                placeholder="e.g. 3.5 yrs"
                                className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                            </div>

                            <div>
                              <label htmlFor="ob-ct" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Current Title
                              </label>
                              <input
                                id="ob-ct"
                                value={profile.current_title}
                                onChange={(e) => setField("current_title", e.target.value)}
                                placeholder="e.g. Frontend Developer"
                                className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                            </div>
                          </div>

                          <div className="grid gap-3.5 sm:grid-cols-2">
                            <div>
                              <label htmlFor="ob-cc" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Current Company
                              </label>
                              <input
                                id="ob-cc"
                                value={profile.current_company}
                                onChange={(e) => setField("current_company", e.target.value)}
                                placeholder="Company name"
                                className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                            </div>
                            <div>
                              <label htmlFor="ob-pco" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Past Companies <span className="font-normal text-[var(--muted)]">(for referrals)</span>
                              </label>
                              <div className="flex min-h-[40px] flex-wrap items-center gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1">
                                {pastCompanies.map((c) => (
                                  <span key={c} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--ink)]">
                                    {c}
                                    <button type="button" onClick={() => setPastCompanies((p) => p.filter((x) => x !== c))}>
                                      <X className="h-3 w-3" />
                                    </button>
                                  </span>
                                ))}
                                <input
                                  id="ob-pco"
                                  value={pastCompDraft}
                                  onChange={(e) => setPastCompDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === ",") {
                                      e.preventDefault();
                                      addTag(pastCompDraft, pastCompanies, setPastCompanies, setPastCompDraft);
                                    }
                                  }}
                                  onBlur={() => addTag(pastCompDraft, pastCompanies, setPastCompanies, setPastCompDraft)}
                                  placeholder="e.g. Infosys, TCS…"
                                  className="min-w-[100px] flex-1 bg-transparent text-[13px] outline-none"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="grid gap-3.5 sm:grid-cols-2">
                            <div>
                              <label htmlFor="ob-cctc" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Current CTC (LPA)
                              </label>
                              <input
                                id="ob-cctc"
                                type="number"
                                step="0.5"
                                min={0}
                                value={profile.current_ctc_lpa}
                                onChange={(e) => setField("current_ctc_lpa", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="e.g. 12.5"
                                className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                              <p className="mt-1 text-[11.5px] text-[var(--muted)]">INR · Fixed + Variable optional</p>
                            </div>
                            <div>
                              <label htmlFor="ob-ectc" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Expected CTC (LPA)
                              </label>
                              <input
                                id="ob-ectc"
                                type="number"
                                step="0.5"
                                min={0}
                                value={profile.expected_ctc_lpa}
                                onChange={(e) => setField("expected_ctc_lpa", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="e.g. 18.0"
                                className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]"
                              />
                              <div className="mt-1 flex items-center justify-between text-[11.5px] text-[var(--muted)]">
                                <span>Expected CTC negotiable?</span>
                                <Toggle
                                  checked={extras.ctc_negotiable}
                                  label="Expected CTC negotiable"
                                  onChange={(v) => setExtra("ctc_negotiable", v)}
                                />
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="mb-1.5 block text-[13px] font-semibold text-[var(--ink)]">Notice period</label>
                            <div className="flex flex-wrap gap-1.5">
                              {NOTICE_OPTIONS.map((opt) => {
                                const on = profile.notice_period_days === opt.days;
                                return (
                                  <button
                                    key={opt.days}
                                    type="button"
                                    onClick={() => setField("notice_period_days", opt.days)}
                                    className={`rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition ${
                                      on
                                        ? "border-[var(--green)] bg-[var(--green)] text-white"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="mt-3 flex flex-wrap items-center gap-3">
                              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--ink)]">
                                <Toggle
                                  checked={extras.serving_notice}
                                  label="Currently serving notice"
                                  onChange={(v) => setExtra("serving_notice", v)}
                                />
                                Currently serving notice?
                              </span>
                              {extras.serving_notice && (
                                <input
                                  type="date"
                                  value={extras.last_working_day}
                                  onChange={(e) => setExtra("last_working_day", e.target.value)}
                                  className="focus-ring h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[12.5px]"
                                />
                              )}
                            </div>

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                                <span className="inline-flex items-center gap-1 font-semibold text-[var(--muted)]">
                                  Notice buyout / negotiable?
                                  <InfoTip text="Whether you can leave earlier than your official notice period by paying a buyout or negotiating." />
                                </span>
                                {(["yes", "no", "negotiable"] as const).map((b) => (
                                  <button
                                    key={b}
                                    type="button"
                                    onClick={() => setExtra("notice_buyout", extras.notice_buyout === b ? "" : b)}
                                    className={`rounded-full border px-2.5 py-0.5 text-[12px] font-semibold capitalize transition ${
                                      extras.notice_buyout === b
                                        ? "border-[var(--green)] bg-[var(--success-soft)] text-[var(--success)]"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]"
                                    }`}
                                  >
                                    {b}
                                    {extras.notice_buyout === b ? " ✓" : ""}
                                  </button>
                                ))}
                              </div>
                              <div className="flex items-center gap-2 text-[12.5px]">
                                <span className="inline-flex items-center gap-1 font-semibold text-[var(--muted)]">
                                  Holding any offer?
                                  <InfoTip text="Select YES if you already have a signed or written job offer — helps HR prioritize timelines." />
                                </span>
                                <YesNoToggle value={extras.holding_offer} onChange={(v) => setExtra("holding_offer", v)} />
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-4">
                            <p className="mb-2 text-[11px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">
                              Eligibility &amp; logistics
                            </p>
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--off)] px-3.5 py-2.5">
                                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                                  Authorized to work in India
                                  <InfoTip text="Select YES if you are an Indian citizen or already hold a valid Indian work permit." />
                                </span>
                                <YesNoToggle value={profile.work_authorized} onChange={(v) => setField("work_authorized", v)} />
                              </div>
                              <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--off)] px-3.5 py-2.5">
                                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                                  Open to relocate
                                  <InfoTip text="Select YES if you are willing to move to another city for the right opportunity." />
                                </span>
                                <YesNoToggle value={profile.relocate} onChange={(v) => setField("relocate", v)} />
                              </div>
                            </div>

                            <div className="mt-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--off)]">
                              <button
                                type="button"
                                onClick={() => setShowMoreElig((v) => !v)}
                                className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[12.5px] font-semibold text-[var(--ink)]"
                              >
                                {showMoreElig ? <ChevronUp className="h-4 w-4 text-[var(--muted)]" /> : <ChevronDown className="h-4 w-4 text-[var(--muted)]" />}
                                More eligibility preferences (Visa, Office, Shift, Bond, Reason)
                              </button>
                              {showMoreElig && (
                                <div className="grid gap-2.5 rounded-b-[12px] border-t border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-2">
                                  <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] px-3 py-2 text-[12.5px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      Need visa sponsorship
                                      <InfoTip text="YES only if an employer must sponsor your work visa. Most Indian residents select NO." />
                                    </span>
                                    <YesNoToggle value={profile.needs_sponsorship} onChange={(v) => setField("needs_sponsorship", v)} />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] px-3 py-2 text-[12.5px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      OK with office / hybrid
                                      <InfoTip text="YES if you are comfortable going to the office some or all days of the week." />
                                    </span>
                                    <YesNoToggle value={profile.office_ok} onChange={(v) => setField("office_ok", v)} />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] px-3 py-2 text-[12.5px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      Night / rotational shifts
                                      <InfoTip text="YES if you can work evening, night, or rotating shifts (common for US/UK support or ops teams)." />
                                    </span>
                                    <YesNoToggle value={profile.shifts_ok} onChange={(v) => setField("shifts_ok", v)} />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] px-3 py-2 text-[12.5px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      Bond / agreement OK
                                      <InfoTip text="Some companies require a 1–2 year service bond or exit fee. Select NO to avoid them." />
                                    </span>
                                    <YesNoToggle value={profile.bond_ok} onChange={(v) => setField("bond_ok", v)} />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label htmlFor="ob-reason" className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink)]">
                                      Reason for change (optional)
                                      <InfoTip text="Pre-fills 'Why are you looking for a change?' on job application forms." />
                                    </label>
                                    <input
                                      id="ob-reason"
                                      value={extras.reason_for_change}
                                      onChange={(e) => setExtra("reason_for_change", e.target.value)}
                                      placeholder="e.g. Growth, product company, better tech stack"
                                      className="focus-ring h-9 w-full rounded-[10px] border border-[var(--line)] px-3 text-[13px]"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
                            <Button variant="secondary" size="md" onClick={() => setActive("roles")}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void goNext("experience", "skills")}
                              className="focus-ring inline-flex h-11 items-center gap-2 rounded-[12px] bg-[var(--deep)] px-5 text-[14px] font-semibold text-white transition hover:bg-[var(--deep-hover)] disabled:opacity-60"
                            >
                              {saving ? "Saving…" : "Save & next: Skills"} <ArrowRight className="h-4 w-4" />
                            </button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 4: SKILLS & YEARS */}
                    {active === "skills" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-semibold text-[var(--green)]">Step 4 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                            Skills &amp; years of experience
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Include skills you know well even if they aren’t highlighted on your resume yet.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7">
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <label className="text-[13.5px] font-semibold text-[var(--ink)]">
                                Core skills <span className="font-normal text-[var(--muted)]">(auto-filled · verify)</span>
                              </label>
                              {autoFilledFromResume && skills.length > 0 && <AutoBadge />}
                            </div>
                            <div className="flex min-h-[48px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-2.5">
                              {skills.map((s) => (
                                <span
                                  key={s}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--ink)]"
                                >
                                  {s}
                                  <button type="button" onClick={() => setSkills((p) => p.filter((x) => x !== s))} aria-label={`Remove ${s}`}>
                                    <X className="h-3 w-3 opacity-70" />
                                  </button>
                                </span>
                              ))}
                              {addingSkill ? (
                                <input
                                  autoFocus
                                  value={skillDraft}
                                  onChange={(e) => setSkillDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === ",") {
                                      e.preventDefault();
                                      addTag(skillDraft, skills, setSkills, setSkillDraft);
                                      setAddingSkill(false);
                                    } else if (e.key === "Escape") {
                                      setAddingSkill(false);
                                    }
                                  }}
                                  onBlur={() => {
                                    addTag(skillDraft, skills, setSkills, setSkillDraft);
                                    setAddingSkill(false);
                                  }}
                                  placeholder="Type skill…"
                                  className="focus-ring h-7 w-[120px] rounded-full border border-[var(--border-strong)] px-3 text-[12.5px]"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setAddingSkill(true)}
                                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border-strong)] px-3 py-1 text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                                >
                                  <Plus className="h-3 w-3" /> Add skill
                                </button>
                              )}
                            </div>
                          </div>

                          <div>
                            <h2 className="text-[14px] font-semibold text-[var(--ink)]">Years per key skill</h2>
                            <p className="text-[12.5px] text-[var(--muted)]">Answers “How many years of X?” on ATS forms</p>
                            {topKeySkills.length > 0 ? (
                              <ul className="mt-3 divide-y divide-[var(--line)]">
                                {topKeySkills.map((sk) => {
                                  const selectedBucket = rangeBucket(getSkillYears(sk));
                                  return (
                                    <li key={sk} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                      <span className="text-[14px] font-semibold text-[var(--ink)]">{sk}</span>
                                      <div className="flex flex-wrap gap-1.5">
                                        {SKILL_RANGES.map((rng) => {
                                          const on = selectedBucket === rng.value;
                                          return (
                                            <button
                                              key={rng.label}
                                              type="button"
                                              onClick={() => setSkillRangeYears(sk, rng.value)}
                                              className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition ${
                                                on
                                                  ? "border-[var(--green)] bg-[var(--green)] text-white"
                                                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
                                              }`}
                                            >
                                              {rng.label}
                                              {on ? " ✓" : ""}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : (
                              <p className="mt-3 text-[13px] text-[var(--muted)]">Add skills above to pick experience ranges.</p>
                            )}
                          </div>

                          <div>
                            <label htmlFor="ob-cert" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                              Certifications &amp; key tools <span className="font-normal text-[var(--muted)]">(optional)</span>
                            </label>
                            <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5">
                              {extras.certs_tools.map((c) => (
                                <span key={c} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--ink)]">
                                  {c}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExtra(
                                        "certs_tools",
                                        extras.certs_tools.filter((x) => x !== c),
                                      )
                                    }
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <input
                                id="ob-cert"
                                value={certDraft}
                                onChange={(e) => setCertDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === ",") {
                                    e.preventDefault();
                                    const clean = certDraft.trim();
                                    if (clean && !extras.certs_tools.includes(clean)) {
                                      setExtra("certs_tools", [...extras.certs_tools, clean]);
                                    }
                                    setCertDraft("");
                                  }
                                }}
                                placeholder="+ Add certification or tool…"
                                className="min-w-[160px] flex-1 bg-transparent text-[13px] outline-none"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => setActive("experience")}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("skills", "education")}>
                              Save &amp; next: Education <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 5: EDUCATION & CONTACT */}
                    {active === "education" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-semibold text-[var(--green)]">Step 5 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                            Education &amp; contact details
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Double-check what was parsed from your resume — these go into every application header.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7">
                          <div>
                            <div className="mb-3 flex items-center gap-2">
                              <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">Identity &amp; Contact</h2>
                              {autoFilledFromResume && <AutoBadge />}
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label htmlFor="ob-fn" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">First name</label>
                                <input id="ob-fn" value={profile.first_name} onChange={(e) => setField("first_name", e.target.value)} className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-ln" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Last name</label>
                                <input id="ob-ln" value={profile.last_name} onChange={(e) => setField("last_name", e.target.value)} className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-em" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Email</label>
                                <input id="ob-em" type="email" value={profile.email} onChange={(e) => setField("email", e.target.value)} className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-ph" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Mobile number</label>
                                <input id="ob-ph" type="tel" value={profile.phone} onChange={(e) => setField("phone", e.target.value)} placeholder="+91 98765 43210" className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-loc" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Current Location</label>
                                <div className="relative">
                                  <MapPin className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[var(--muted)]" />
                                  <input
                                    id="ob-loc"
                                    value={locationDisplay}
                                    onChange={(e) => handleLocationInput(e.target.value)}
                                    placeholder="City, State, India"
                                    className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] pl-9 pr-3 text-[13.5px]"
                                  />
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-4">
                            <h2 className="mb-3 text-[14.5px] font-semibold text-[var(--ink)]">Education</h2>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label htmlFor="ob-deg" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Highest degree</label>
                                <input id="ob-deg" value={profile.degree} onChange={(e) => setField("degree", e.target.value)} placeholder="e.g. B.Tech Computer Science" className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-col" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">College / University</label>
                                <input id="ob-col" value={profile.college} onChange={(e) => setField("college", e.target.value)} className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-gy" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Graduation year</label>
                                <input id="ob-gy" type="number" min={1950} max={2100} value={profile.graduation_year} onChange={(e) => setField("graduation_year", e.target.value === "" ? "" : Number(e.target.value))} placeholder="2022" className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-cgpa" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">CGPA / % <span className="font-normal text-[var(--muted)]">(optional)</span></label>
                                <input id="ob-cgpa" value={extras.cgpa} onChange={(e) => setExtra("cgpa", e.target.value)} placeholder="e.g. 8.4 CGPA" className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13.5px]" />
                              </div>
                            </div>

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
                              <div className="flex items-center gap-2.5">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                                  Active backlogs? <span className="font-normal text-[var(--muted)]">(for freshers)</span>
                                  <InfoTip text="Select YES only if you currently have any pending/uncleared exam subjects." />
                                </span>
                                <YesNoToggle value={extras.active_backlogs} onChange={(v) => setExtra("active_backlogs", v)} />
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[var(--ink)]">Willing to travel?</span>
                                <div className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5">
                                  {TRAVEL_OPTS.map((t) => (
                                    <button
                                      key={t}
                                      type="button"
                                      onClick={() => setExtra("willing_to_travel", t)}
                                      className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition ${
                                        extras.willing_to_travel === t ? "bg-[var(--deep)] text-white" : "text-[var(--muted)]"
                                      }`}
                                    >
                                      {t}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-4">
                            <h2 className="mb-3 text-[14.5px] font-semibold text-[var(--ink)]">Professional Links</h2>
                            <div className="grid gap-3 sm:grid-cols-3">
                              <div>
                                <label htmlFor="ob-li" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">LinkedIn URL</label>
                                <input id="ob-li" type="url" value={profile.linkedin} onChange={(e) => setField("linkedin", e.target.value)} placeholder="https://linkedin.com/in/..." className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-gh" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">GitHub URL</label>
                                <input id="ob-gh" type="url" value={profile.github} onChange={(e) => setField("github", e.target.value)} placeholder="https://github.com/..." className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-pf" className="mb-1 block text-[12.5px] font-semibold text-[var(--ink)]">Portfolio / LeetCode URL</label>
                                <input id="ob-pf" type="url" value={profile.portfolio} onChange={(e) => setField("portfolio", e.target.value)} placeholder="https://..." className="focus-ring h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]" />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
                            <Button variant="secondary" size="md" onClick={() => setActive("skills")}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("education", "review")}>
                              Save &amp; review <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 6: VERIFY & LAUNCH */}
                    {active === "review" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[12.5px] font-semibold text-[var(--green)]">Step 6 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px]">
                            Review &amp; finish setup
                          </h1>
                          <p className="mt-1 text-[14.5px] text-[var(--muted)]">
                            Confirm everything looks right before we run your personalized match scan.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7">
                          <div className="grid gap-3 sm:grid-cols-2">
                            {[
                              {
                                label: "RESUME",
                                target: "resume" as SectionId,
                                icon: FileText,
                                value: resumeUploaded ? resumeFileName : "Not uploaded",
                              },
                              {
                                label: "TARGET ROLES",
                                target: "roles" as SectionId,
                                icon: null,
                                value: keywords.length ? keywords.join(", ") : "None added",
                              },
                              {
                                label: "WORK MODE & TYPE",
                                target: "roles" as SectionId,
                                icon: MapPin,
                                value: `${extras.work_mode} · ${extras.employment_type}${locations.length ? ` · ${locations.slice(0, 2).join(", ")}` : ""}`,
                              },
                              {
                                label: "EXP / NOTICE / CTC",
                                target: "experience" as SectionId,
                                icon: null,
                                value: `${profile.experience_years === "" ? "—" : `${profile.experience_years}y`}${extras.relevant_exp ? ` (${extras.relevant_exp} rel)` : ""} · ${profile.notice_period_days === "" ? "—" : `${profile.notice_period_days}d`} · ${profile.current_ctc_lpa !== "" || profile.expected_ctc_lpa !== "" ? `₹${profile.current_ctc_lpa || "—"}–${profile.expected_ctc_lpa || "—"} LPA` : "—"}`,
                              },
                              {
                                label: "SKILLS",
                                target: "skills" as SectionId,
                                icon: null,
                                value: skills.length ? `${skills.slice(0, 4).join(", ")}${skills.length > 4 ? ` +${skills.length - 4}` : ""}` : "None added",
                              },
                              {
                                label: "CONTACT & EDU",
                                target: "education" as SectionId,
                                icon: GraduationCap,
                                value: [profile.degree, profile.phone].filter(Boolean).join(" · ") || "Incomplete",
                              },
                            ].map((item) => {
                              const Icon = item.icon;
                              return (
                                <div key={item.label} className="rounded-[12px] border border-[var(--line)] bg-[var(--off)] p-3.5">
                                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">
                                    <span>{item.label}</span>
                                    <button
                                      type="button"
                                      onClick={() => setActive(item.target)}
                                      className="font-semibold text-[var(--ink)] normal-case hover:text-[var(--green)]"
                                    >
                                      Edit
                                    </button>
                                  </div>
                                  <b className="mt-1.5 flex items-center gap-1.5 truncate text-[13.5px] text-[var(--ink)]">
                                    {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />}
                                    {item.label === "CONTACT & EDU" && profile.phone && !profile.degree && (
                                      <Phone className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                                    )}
                                    <span className="truncate">{item.value}</span>
                                  </b>
                                </div>
                              );
                            })}
                          </div>

                          {/* Honest Chrome Extension card */}
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--green)]/30 bg-[var(--success-soft)]/55 px-4 py-3.5">
                            <div>
                              <b className="block text-[13.5px] text-[var(--ink)]">ApplyAlter Chrome Extension</b>
                              <span className="text-[12.5px] text-[var(--muted)]">
                                Uses this saved profile to autofill Greenhouse, Lever, Workday &amp; Naukri forms, in Chrome on a computer.
                              </span>
                            </div>
                            {CHROME_STORE_URL ? (
                              <a
                                href={CHROME_STORE_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="focus-ring rounded-full border border-[var(--green)]/40 bg-[var(--surface)] px-3 py-1.5 text-[12px] font-bold text-[var(--green)] hover:bg-[var(--accent-soft)] max-lg:hidden"
                              >
                                Get extension →
                              </a>
                            ) : (
                              <Link
                                href="/chrome-extension"
                                className="focus-ring rounded-full border border-[var(--green)]/40 bg-[var(--surface)] px-3 py-1.5 text-[12px] font-bold text-[var(--green)]"
                              >
                                Learn more →
                              </Link>
                            )}
                          </div>

                          <p className="text-[13px] leading-[1.5] text-[var(--muted)]">
                            Next, we search job boards and company pages for you, then AI scores your 10 best matches
                            (10 of your free Sparks). It takes about 2 to 3 minutes and you can watch it.
                          </p>
                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                            <Button variant="secondary" size="md" onClick={() => setActive("education")}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <button
                              type="button"
                              disabled={saving || redirecting}
                              onClick={() => void finishOnboarding()}
                              className="focus-ring inline-flex h-11 items-center gap-2 rounded-[12px] bg-[var(--deep)] px-5 text-[14px] font-semibold text-white transition hover:bg-[var(--deep-hover)] disabled:cursor-wait disabled:opacity-75"
                            >
                              {saving || redirecting ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                  <span>{redirecting ? "Opening dashboard…" : "Saving…"}</span>
                                </>
                              ) : (
                                <>
                                  <span>Finish &amp; find my jobs</span>
                                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </>
                              )}
                            </button>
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

      {/* Original PDF Preview Modal (reuses native FilePreview blob viewer) */}
      {resumePreviewOpen && (
        <FilePreview
          src={`/api/resume/view?v=${encodeURIComponent(resumeFileName)}`}
          name={resumeFileName || "Resume"}
          onClose={() => setResumePreviewOpen(false)}
        />
      )}
    </div>
  );
}
