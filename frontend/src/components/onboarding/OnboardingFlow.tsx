"use client";

import { OnboardingSkeleton, StepOneTitle } from "./OnboardingSkeleton";
import { SECTIONS, type SectionId } from "./sections";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Eye,
  Info,
  MapPin,
  Plus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { FilePreview } from "@/components/FilePreview";
import { swalError, useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { SetupSites } from "@/components/onboarding/SetupSites";
import { cameFromExtension, EXT_CONTINUE } from "@/lib/fromExtension";
import { api } from "@/lib/api";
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
    relevant_experience_years: "",
    notice_period_days: "",
    current_ctc_lpa: "",
    current_fixed_lpa: "",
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
    <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-[11px] whitespace-nowrap font-semibold text-[var(--muted)]">
      {label}
    </span>
  );
}

/** Three short facts under a step's form, so a short step doesn't leave half the page empty. Only things that are true today.
    `tall` = only where the window has room left under the form, `wide` = every computer, `card` = inside the form, phones too, numbered: what happens one after the other. */
function StepNotes({ items, show = "tall" }: { items: [string, string][]; show?: "tall" | "wide" | "card" }) {
  return (
    <ul
      className={`gap-x-10 gap-y-4 lg:grid-cols-3 ${
        show === "card" ? "grid" : show === "wide" ? "mt-6 hidden px-1 lg:grid" : "mt-6 hidden px-1 lg:[@media(min-height:860px)]:grid"
      }`}
    >
      {items.map(([title, text], i) => (
        <li key={title} className="flex gap-3">
          {show === "card" && (
            <span
              aria-hidden
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-[13px] font-semibold text-white"
            >
              {i + 1}
            </span>
          )}
          <div className="min-w-0">
            <b className="block text-[14px] font-semibold text-[var(--ink)]">{title}</b>
            <span className="mt-0.5 block text-[13px] leading-[1.5] text-[var(--muted)]">{text}</span>
          </div>
        </li>
      ))}
    </ul>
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
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2 w-[230px] -translate-x-1/2 rounded-[12px] bg-[var(--deep)] px-3 py-2 text-left text-[12px] leading-[1.4] font-medium text-[var(--off)] opacity-0 shadow-lg transition duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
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

function YesNoToggle({ value, onChange, uppercase = false }: { value: YesNo; onChange: (v: YesNo) => void; uppercase?: boolean }) {
  return (
    <div className="inline-flex shrink-0 items-center rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5">
      {(["yes", "no"] as const).map((opt) => {
        const on = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(on ? "" : opt)}
            className={`focus-ring rounded-full px-3 py-1 text-[12px] font-bold transition ${
              uppercase ? "uppercase" : "capitalize"
            } ${on ? "bg-[var(--deep)] text-white" : "text-[var(--muted)] hover:text-[var(--ink)]"}`}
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
  const [sitesNext, setSitesNext] = useState(false);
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
  /* Roles fill themselves in from the skills, and follow them, until the person changes one: from then on they are
     theirs, and new ones are only offered. */
  const [moreRoles, setMoreRoles] = useState<string[]>([]);
  const rolesAreOurs = useRef(false);
  const ownRoles = useCallback((next: React.SetStateAction<string[]>) => {
    rolesAreOurs.current = false;
    setKeywords(next);
  }, []);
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

      const savedRoles = (cfgRes.search?.keywords ?? []).filter(Boolean);
      setKeywords(savedRoles);
      rolesAreOurs.current = !cfgRes.meta?.search_reviewed || savedRoles.length === 0;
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

  const skillsKey = skills.join("|");
  useEffect(() => {
    if (!resumeUploaded && !skillsKey) return;
    let alive = true;
    const t = setTimeout(() => {
      api.suggestRoles(skillsKey ? skillsKey.split("|") : [], profile.current_title || "").then(
        (got) => {
          if (!alive || got.roles.length === 0) return;
          if (rolesAreOurs.current) setKeywords(got.roles);
          setMoreRoles([...got.roles, ...got.more]);
        },
        () => {}, // the roles can still be typed
      );
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [skillsKey, resumeUploaded, profile.current_title]);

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
      await api.uploadResume(file);
      const [meRes, statsRes, cfgRes, profRes, resMeta] = await Promise.all([
        api.me(),
        api.stats(),
        api.config(),
        api.applyProfile().catch(() => null),
        api.resume().catch(() => null),
      ]);
      applyServerState(meRes, statsRes, cfgRes, profRes, resMeta);
      setResumeUploaded(true);
      setResumeFileName(file.name);
      setResumeSizeLabel(formatBytes(file.size));
      setAutoFilledFromResume(true);
      setVerifiedSections((prev) => new Set(prev).add("resume"));
      toast("Resume read. Check the details we filled in.");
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
    // "3.5 yrs" typed in Relevant Exp goes on forms too (it used to stay in this browser). More than the total = a typo.
    const relevant = parseFloat(extras.relevant_exp);
    const relevantOk = Number.isFinite(relevant) && relevant >= 0 && (profile.experience_years === "" || relevant <= Number(profile.experience_years));
    const nextProfile: ApplyProfile = {
      ...profile,
      relevant_experience_years: relevantOk ? relevant : extras.relevant_exp.trim() ? "" : profile.relevant_experience_years,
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
      let welcomeMsg = "Profile saved. Welcome to ApplyAlter!";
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
      // Opened from the extension: straight back to the job they were on, the code (if any) is asked on the way.
      if (cameFromExtension()) return router.replace(EXT_CONTINUE);
      // Their job sites next (user, 2026-12-31). It needs the extension, so a computer, and a verified account.
      if (user && !user.next_step && window.matchMedia("(min-width: 1024px)").matches) setSitesNext(true);
      else router.replace("/dashboard");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not finish setup", "error");
    } finally {
      if (!navigating) setSaving(false);
    }
  }

  const isSectionDone = (id: SectionId) => verifiedSections.has(id);
  const topKeySkills = useMemo(() => skills.slice(0, 6), [skills]);
  const isFresher = profile.experience_years === 0;
  const lakhs = (v: number | "") => (v === "" ? "" : `₹${v} LPA`);
  // Everything once more before the search starts: what is empty is said in words, never as a dash.
  const reviewRows: { label: string; value: string; target: SectionId }[] = [
    { label: "Resume", value: resumeUploaded ? resumeFileName : "", target: "resume" },
    { label: "Roles", value: keywords.join(", "), target: "roles" },
    { label: "Work", value: [extras.work_mode, extras.employment_type].join(", "), target: "roles" },
    { label: "Cities", value: locations.join(", "), target: "roles" },
    {
      label: "Experience",
      value: isFresher ? "Fresher" : profile.experience_years === "" ? "" : `${profile.experience_years} ${profile.experience_years === 1 ? "year" : "years"}`,
      target: "experience",
    },
    {
      label: "Notice period",
      value: profile.notice_period_days === "" ? "" : profile.notice_period_days === 0 ? "Immediate" : `${profile.notice_period_days} days`,
      target: "experience",
    },
    {
      label: "CTC",
      value: [
        profile.current_ctc_lpa === "" ? "" : `${lakhs(profile.current_ctc_lpa)} now`,
        profile.expected_ctc_lpa === "" ? "" : `${lakhs(profile.expected_ctc_lpa)} expected`,
      ]
        .filter(Boolean)
        .join(", "),
      target: "experience",
    },
    { label: "Skills", value: skills.slice(0, 8).join(", ") + (skills.length > 8 ? ` and ${skills.length - 8} more` : ""), target: "skills" },
    { label: "Education", value: [profile.degree, profile.college, profile.graduation_year].filter(Boolean).join(", "), target: "education" },
    { label: "Contact", value: [profile.phone, profile.email].filter(Boolean).join(", "), target: "education" },
  ];

  if (loading) return <OnboardingSkeleton />;

  return (
    <div className="aa-app-bg">
      {sitesNext && (
        <SetupSites onDone={() => router.replace("/dashboard")} />
      )}
      <div className="aa-wrap">
        <div className="aa-frame">
          {/* Native ApplyAlter Dark Header */}
          <header className="aa-top flex items-center justify-between gap-4 px-3 sm:px-5" style={{ minBlockSize: 64 }}>
            <BrandLockup variant="dark" iconSize={28} textClassName="text-[20px]" />

            <span className="hidden text-[14px] font-medium text-[var(--on-deep-muted)] md:block">
              Set up once. Every form is filled from these details.
            </span>
          </header>

          {/* Native rounded .aa-inner workspace */}
          <div className="aa-inner">
            <div className="grid min-h-0 grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)]">
              {/* Left Sidebar (Desktop) */}
              <aside className="hidden flex-col border-r border-[var(--line)] bg-[var(--panel)] p-5 lg:flex">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-center justify-between text-[13px] font-bold">
                    <span className="text-[var(--ink)]">Profile strength</span>
                    <b className="text-[var(--green)] tabular-nums">{`${strength}%`}</b>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <div className="h-full rounded-full bg-[var(--green)] transition-all duration-300" style={{ width: `${strength}%` }} />
                  </div>
                  <p className="mt-2 text-[12px] leading-[1.4] text-[var(--muted)]">
                    {strength === 100 ? "Everything we need is here." : "The more you fill in, the fewer questions forms leave open."}
                  </p>
                </div>

                <nav aria-label="Setup steps" className="mt-5 flex flex-col gap-1">
                  {SECTIONS.map((s) => {
                    const on = active === s.id;
                    const done = isSectionDone(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActive(s.id)}
                        className={`focus-ring flex items-center justify-between gap-2 rounded-[12px] px-3 py-2.5 text-left text-[14px] transition ${
                          on
                            ? "bg-[var(--deep)] font-semibold text-white"
                            : "font-medium text-[var(--anav-text)] hover:bg-[var(--anav-hover-bg)]"
                        }`}
                      >
                        <span className="truncate">
                          {s.label}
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
                  Saved after every step.
                  <br />
                  We never ask for gender, caste, disability, date of birth, Aadhaar or PAN.
                </p>
              </aside>

              {/* Main Right Workspace */}
              <main className="flex min-w-0 flex-col overflow-y-auto px-4 py-5 sm:px-8 sm:py-7 lg:px-12 lg:py-6">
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
                        className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold ${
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

                  <div className="mx-auto flex w-full max-w-[1160px] flex-col">
                    {/* ------------------------------------------------ STEP 1: UPLOAD RESUME */}
                    {active === "resume" && (
                      <>
                        <StepOneTitle />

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
                                className={`flex flex-wrap items-center justify-between gap-3 rounded-[16px] border px-4 py-3.5 transition ${
                                  dragOver
                                    ? "border-dashed border-[var(--green)] bg-[var(--accent-soft)]"
                                    : "border-[var(--line)] bg-[var(--off)]"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3.5">
                                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--deep)] text-[11px] font-extrabold text-white uppercase">
                                    {resumeFileName.toLowerCase().endsWith(".doc") || resumeFileName.toLowerCase().endsWith(".docx")
                                      ? "DOC"
                                      : "PDF"}
                                  </span>
                                  <div className="min-w-0">
                                    <b className="block truncate text-[15px] text-[var(--ink)]">{resumeFileName}</b>
                                    <span className="text-[13px] font-medium text-[var(--green)]">
                                      {resumeSizeLabel ? `${resumeSizeLabel} · ` : ""}
                                      {parseSummary.found} of {parseSummary.total} details found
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

                              <ul className="mt-5 grid xl:grid-cols-2 xl:gap-x-12">
                                {[
                                  {
                                    label: "Roles",
                                    ok: keywords.length > 0,
                                    sub: keywords.length ? keywords.slice(0, 3).join(", ") : "Add it in step 2",
                                    step: "roles" as SectionId,
                                  },
                                  {
                                    label: "Skills",
                                    ok: skills.length > 0,
                                    sub: skills.length ? `${skills.length} ${skills.length === 1 ? "skill" : "skills"} found` : "Add it in step 4",
                                    step: "skills" as SectionId,
                                  },
                                  {
                                    label: "Experience",
                                    ok: profile.experience_years !== "",
                                    sub:
                                      profile.experience_years !== ""
                                        ? `${profile.experience_years} ${profile.experience_years === 1 ? "year" : "years"}, ${profile.current_title || "check your title"}`
                                        : "Add it in step 3",
                                    step: "experience" as SectionId,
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
                                      : "Add it in step 5",
                                    step: "education" as SectionId,
                                    },
                                  {
                                    label: "Education",
                                    ok: !!(profile.degree && profile.college && profile.graduation_year),
                                    sub: profile.degree
                                      ? `${profile.degree}${profile.college ? "" : " · college missing"}${profile.graduation_year ? "" : " · year missing"}`
                                      : "Not found, add it in step 5",
                                    step: "education" as SectionId,
                                    },
                                  {
                                    label: "CTC & notice period",
                                    ok: profile.notice_period_days !== "" && profile.expected_ctc_lpa !== "",
                                    sub:
                                      profile.notice_period_days !== "" && profile.expected_ctc_lpa !== ""
                                        ? `${profile.notice_period_days} days notice, ₹${profile.expected_ctc_lpa} LPA`
                                        : "Add it in step 3",
                                    step: "experience" as SectionId,
                                    },
                                ].map((row) => (
                                  <li key={row.label} className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-4">
                                    <div className="flex min-w-0 items-center gap-3.5">
                                      <span
                                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                                          row.ok
                                            ? "bg-[var(--success-soft)] text-[var(--success)]"
                                            : "bg-[var(--warning-soft)] text-[var(--warning)]"
                                        }`}
                                      >
                                        {row.ok ? <Check className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                                      </span>
                                      <div className="min-w-0">
                                        <b className="block text-[14px] text-[var(--ink)]">{row.label}</b>
                                        <span className={`text-[13px] ${row.ok ? "text-[var(--muted)]" : "text-[var(--warning)]"}`}>
                                          {row.sub}
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setActive(row.step)}
                                      className="focus-ring shrink-0 text-[13px] font-semibold text-[var(--ink)] hover:text-[var(--green)]"
                                    >
                                      {row.ok ? "Edit" : "Add"}
                                    </button>
                                  </li>
                                ))}
                              </ul>

                              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
                                <span className="text-[13px] text-[var(--muted)]">Wrong somewhere? Change it in the next steps.</span>
                                <Button variant="primary" size="md" onClick={() => setActive("roles")}>
                                  Continue <ArrowRight className="h-4 w-4" />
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
                                className={`flex flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed px-6 py-14 text-center transition ${
                                  dragOver
                                    ? "border-[var(--green)] bg-[var(--accent-soft)]"
                                    : "border-[var(--border-strong)] bg-[var(--off)]"
                                }`}
                              >
                                <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--surface-2)] text-[var(--ink)]">
                                  <CloudUpload className="h-6 w-6" />
                                </span>
                                <b className="text-[16px] text-[var(--ink)]">Drop your PDF or DOCX here</b>
                                <span className="text-[13px] text-[var(--muted)]">Up to 5 MB</span>
                                <Button variant="primary" size="md" loading={uploading} onClick={() => fileRef.current?.click()} className="mt-1">
                                  {uploading ? "Reading resume…" : "Choose file"}
                                </Button>
                              </div>

                              <div className="mt-5 flex justify-center border-t border-[var(--line)] pt-5">
                                <button
                                  type="button"
                                  onClick={() => setActive("roles")}
                                  className="text-[13px] font-medium text-[var(--muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                                >
                                  No file here? Type your details
                                </button>
                              </div>
                            </>
                          )}
                        </section>
                        <StepNotes
                          show={resumeUploaded ? "tall" : "wide"}
                          items={[
                            ["What we read", "Your roles, skills, years of work, education and contact details."],
                            ["What we can’t find stays empty", "We never guess. You fill it in yourself in the next steps."],
                            ["Newer resume later?", "Upload it on the Resume page any time."],
                          ]}
                        />
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 2: TARGET ROLES & CITIES */}
                    {active === "roles" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[13px] font-semibold text-[var(--green)]">Step 2 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Target roles and cities
                          </h1>
                          <p className="mt-1 text-[15px] text-[var(--muted)]">
                            Companies use different names for the same job, so we search all of these.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7 xl:gap-4 xl:py-5">
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <label htmlFor="ob-roles" className="text-[14px] font-semibold text-[var(--ink)]">
                                Target roles <span className="font-normal text-[var(--muted)]">(from your skills, remove what you don’t want)</span>
                              </label>
                              {autoFilledFromResume && <AutoBadge />}
                            </div>
                            <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5">
                              {keywords.map((r) => (
                                <span
                                  key={r}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3 py-1 text-[13px] font-semibold text-[var(--ink)]"
                                >
                                  {r}
                                  <button type="button" onClick={() => ownRoles((p) => p.filter((x) => x !== r))} aria-label={`Remove ${r}`}>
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
                                    addTag(roleDraft, keywords, ownRoles, setRoleDraft);
                                  }
                                }}
                                onBlur={() => roleDraft.trim() && addTag(roleDraft, keywords, ownRoles, setRoleDraft)}
                                placeholder="Add another role…"
                                className="min-w-[140px] flex-1 bg-transparent text-[14px] outline-none"
                              />
                            </div>
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {(moreRoles.length ? moreRoles : ROLE_CHIPS).filter((r) => !keywords.some((k) => k.toLowerCase() === r.toLowerCase())).map((r) => (
                                <button
                                  key={r}
                                  type="button"
                                  onClick={() => ownRoles((p) => [...p, r])}
                                  className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-[12px] font-medium text-[var(--muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                                >
                                  + {r}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-5">
                            <div className="grid gap-4 xl:grid-cols-[2fr_3fr] xl:gap-6">
                            <div>
                              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--ink)]">Work mode</span>
                              <div className="grid grid-cols-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)]/65 p-1">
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

                            <div>
                              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--ink)]">Employment type</span>
                              <div className="grid grid-cols-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)]/65 p-1 sm:grid-cols-4">
                                {EMP_TYPES.map((t) => (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => setExtra("employment_type", t)}
                                    className={`focus-ring rounded-[8px] py-2 text-[13px] font-semibold transition ${
                                      extras.employment_type === t
                                        ? "bg-[var(--surface)] text-[var(--ink)] shadow-xs"
                                        : "text-[var(--muted)] hover:text-[var(--ink)]"
                                    }`}
                                  >
                                    {t}
                                  </button>
                                ))}
                              </div>
                            </div>

                            </div>

                            <div className="mt-5">
                              <span className="mb-1.5 block text-[13px] font-semibold text-[var(--ink)]">Cities you want to work in</span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {CITY_CHIPS.map((c) => {
                                  const on = locations.some((x) => x.toLowerCase() === c.toLowerCase());
                                  return (
                                    <button
                                      key={c}
                                      type="button"
                                      onClick={() => toggleTag(c, locations, setLocations)}
                                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] transition ${
                                        on
                                          ? "border-[var(--deep)] bg-[var(--deep)] font-semibold text-white"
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
                                      className="inline-flex items-center gap-1 rounded-full border border-[var(--deep)] bg-[var(--deep)] px-3 py-1.5 text-[13px] font-semibold text-white"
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
                                    className="focus-ring h-7 w-[112px] rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px]"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setAddingCity(true)}
                                    className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-[13px] font-medium text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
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
                                  <span>
                                    Leave out titles or companies{" "}
                                  <span className="font-normal text-[var(--muted)]">(your current employer, staffing firms)</span>
                                  </span>
                                </span>
                              </button>
                              {showExclusions && (
                                <div className="grid gap-4 border-t border-[var(--line)] bg-[var(--surface)] p-4 xl:grid-cols-2 xl:gap-6">
                                  <div>
                                    <label htmlFor="ob-excl" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                      Never show these titles
                                    </label>
                                    <div className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] px-2.5 py-1">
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
                                    <label htmlFor="ob-blk" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                      Blocked companies (draft)
                                    </label>
                                    <div className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] px-2.5 py-1">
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
                              Save and continue <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                        <StepNotes
                          items={[
                            ["Why more than one role?", "Companies give the same work different names. With every name we find more jobs."],
                            ["Where we look", "Job boards and company career pages, for the roles and cities you pick here."],
                            ["Not final", "You can change roles and cities later in Settings."],
                          ]}
                        />
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 3: EXPERIENCE, NOTICE & CTC */}
                    {active === "experience" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[13px] font-semibold text-[var(--green)]">Step 3 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Experience, notice and CTC
                          </h1>
                          <p className="mt-1 text-[15px] text-[var(--muted)]">
                            Recruiters filter on these first.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-4 p-6 sm:p-7 xl:py-5">
                          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                            <div>
                              <label htmlFor="ob-ey" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Total experience (years)
                              </label>
                              <input
                                id="ob-ey"
                                type="number"
                                step="0.1"
                                min={0}
                                max={60}
                                value={profile.experience_years}
                                onChange={(e) => setField("experience_years", e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                                placeholder="e.g. 2.5 yrs"
                                className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                              <div className="mt-1.5 flex items-center gap-2 text-[12px] text-[var(--muted)]">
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
                                Relevant years <span className="font-normal text-[var(--muted)]">(optional)</span>
                                <InfoTip text="Years spent specifically in your target role (e.g. 3.5 yrs in React out of 4.1 yrs total)." />
                              </label>
                              <input
                                id="ob-rel"
                                value={extras.relevant_exp}
                                onChange={(e) => setExtra("relevant_exp", e.target.value)}
                                placeholder="e.g. 3.5 yrs"
                                className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>

                            <div>
                              <label htmlFor="ob-ct" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Current title
                              </label>
                              <input
                                id="ob-ct"
                                value={profile.current_title}
                                onChange={(e) => setField("current_title", e.target.value)}
                                placeholder="e.g. Frontend Developer"
                                className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                            <div>
                              <label htmlFor="ob-cc" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Current company
                              </label>
                              <input
                                id="ob-cc"
                                value={profile.current_company}
                                onChange={(e) => setField("current_company", e.target.value)}
                                placeholder="Company name"
                                className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label htmlFor="ob-pco" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">
                                Past companies <span className="font-normal text-[var(--muted)]">(for referrals)</span>
                              </label>
                              <div className="flex min-h-[40px] flex-wrap items-center gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1">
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
                                className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                              <p className="mt-1 text-[12px] text-[var(--muted)]">Fixed + variable, in lakhs a year</p>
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
                                className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]"
                              />
                              <div className="mt-1 flex items-center justify-between text-[12px] text-[var(--muted)]">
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
                            <div className="flex flex-wrap items-center gap-x-10 gap-y-3">
                            <div className="flex flex-wrap gap-1.5">
                              {NOTICE_OPTIONS.map((opt) => {
                                const on = profile.notice_period_days === opt.days;
                                return (
                                  <button
                                    key={opt.days}
                                    type="button"
                                    onClick={() => setField("notice_period_days", opt.days)}
                                    className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold transition ${
                                      on
                                        ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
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
                                  className="focus-ring h-9 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]"
                                />
                              )}
                            </div>

                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-x-10 gap-y-3">
                              <div className="flex flex-wrap items-center gap-2 text-[13px]">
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
                                        ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                                        : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]"
                                    }`}
                                  >
                                    {b}
                                  </button>
                                ))}
                              </div>
                              <div className="flex items-center gap-2 text-[13px]">
                                <span className="inline-flex items-center gap-1 font-semibold text-[var(--muted)]">
                                  Holding any offer?
                                  <InfoTip text="Select YES if you already have a written job offer." />
                                </span>
                                <YesNoToggle value={extras.holding_offer} onChange={(v) => setExtra("holding_offer", v)} />
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-4 xl:-mt-2 xl:border-t-0 xl:pt-0">
                            <p className="mb-1 text-[15px] font-semibold text-[var(--ink)] xl:sr-only">
                              Work permission and moving
                            </p>
                            <div className="grid gap-x-10 sm:grid-cols-2 xl:flex xl:gap-x-14">
                              <div className="flex items-center justify-between gap-3 py-2">
                                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                                  Authorized to work in India
                                  <InfoTip text="Select YES if you are an Indian citizen or already hold a valid Indian work permit." />
                                </span>
                                <YesNoToggle value={profile.work_authorized} onChange={(v) => setField("work_authorized", v)} />
                              </div>
                              <div className="flex items-center justify-between gap-3 py-2">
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
                                className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] font-semibold text-[var(--ink)]"
                              >
                                {showMoreElig ? <ChevronUp className="h-4 w-4 text-[var(--muted)]" /> : <ChevronDown className="h-4 w-4 text-[var(--muted)]" />}
                                More questions forms ask (visa, office, shifts, bond)
                              </button>
                              {showMoreElig && (
                                <div className="grid gap-2.5 rounded-b-[12px] border-t border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-2">
                                  <div className="flex items-center justify-between gap-2 py-1 text-[13px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      Need visa sponsorship
                                      <InfoTip text="YES only if an employer must sponsor your work visa. Most Indian residents select NO." />
                                    </span>
                                    <YesNoToggle value={profile.needs_sponsorship} onChange={(v) => setField("needs_sponsorship", v)} />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 py-1 text-[13px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      OK with office / hybrid
                                      <InfoTip text="YES if you are comfortable going to the office some or all days of the week." />
                                    </span>
                                    <YesNoToggle value={profile.office_ok} onChange={(v) => setField("office_ok", v)} />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 py-1 text-[13px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      Night / rotational shifts
                                      <InfoTip text="YES if you can work evening, night, or rotating shifts (common for US/UK support or ops teams)." />
                                    </span>
                                    <YesNoToggle value={profile.shifts_ok} onChange={(v) => setField("shifts_ok", v)} />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 py-1 text-[13px] font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      Bond / agreement OK
                                      <InfoTip text="Some companies require a 1–2 year service bond or exit fee. Select NO to avoid them." />
                                    </span>
                                    <YesNoToggle value={profile.bond_ok} onChange={(v) => setField("bond_ok", v)} />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label htmlFor="ob-reason" className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                                      Reason for change (optional)
                                      <InfoTip text="Pre-fills 'Why are you looking for a change?' on job application forms." />
                                    </label>
                                    <input
                                      id="ob-reason"
                                      value={extras.reason_for_change}
                                      onChange={(e) => setExtra("reason_for_change", e.target.value)}
                                      placeholder="e.g. Growth, product company, better tech stack"
                                      className="focus-ring h-9 w-full rounded-[12px] border border-[var(--line)] px-3 text-[13px]"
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
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("experience", "skills")}>
                              Save and continue <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 4: SKILLS & YEARS */}
                    {active === "skills" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[13px] font-semibold text-[var(--green)]">Step 4 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Skills and years
                          </h1>
                          <p className="mt-1 text-[15px] text-[var(--muted)]">
                            Add what you know well, also when it isn’t on your resume yet.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7 xl:gap-4 xl:py-5">
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <label className="text-[14px] font-semibold text-[var(--ink)]">
                                Core skills <span className="font-normal text-[var(--muted)]">(remove any you don’t know)</span>
                              </label>
                              {autoFilledFromResume && skills.length > 0 && <AutoBadge />}
                            </div>
                            <div className="flex min-h-[48px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-2.5">
                              {skills.map((s) => (
                                <span
                                  key={s}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-[13px] font-semibold text-[var(--ink)]"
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
                                  className="focus-ring h-7 w-[120px] rounded-full border border-[var(--border-strong)] px-3 text-[13px]"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setAddingSkill(true)}
                                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border-strong)] px-3 py-1 text-[13px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                                >
                                  <Plus className="h-3 w-3" /> Add skill
                                </button>
                              )}
                            </div>
                          </div>

                          <div>
                            <h2 className="text-[14px] font-semibold text-[var(--ink)]">Years per key skill</h2>
                            <p className="text-[13px] text-[var(--muted)]">Answers “How many years of X?” on ATS forms</p>
                            {topKeySkills.length > 0 ? (
                              <ul className="mt-3 grid xl:grid-cols-2 xl:gap-x-12">
                                {topKeySkills.map((sk) => {
                                  const selectedBucket = rangeBucket(getSkillYears(sk));
                                  return (
                                    <li key={sk} className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] py-3">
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
                                                  ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                                                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
                                              }`}
                                            >
                                              {rng.label}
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
                            <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5">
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
                              Save and continue <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                        <StepNotes
                          items={[
                            ["Forms ask for years", "Many ask “How many years of React?”. Your answer here is filled in."],
                            ["Only skills you really have", "Tailored resumes are written from these. We never make one up."],
                            ["Missing one for a job?", "We ask you about it before we write that resume."],
                          ]}
                        />
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 5: EDUCATION & CONTACT */}
                    {active === "education" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[13px] font-semibold text-[var(--green)]">Step 5 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Education and contact
                          </h1>
                          <p className="mt-1 text-[15px] text-[var(--muted)]">
                            These go into every application, so check them once.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7 xl:gap-4 xl:py-5">
                          <div>
                            <div className="mb-3 flex items-center gap-2">
                              <h2 className="text-[15px] font-semibold text-[var(--ink)]">Name, contact and links</h2>
                              {autoFilledFromResume && <AutoBadge />}
                            </div>
                            <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                              <div>
                                <label htmlFor="ob-fn" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">First name</label>
                                <input id="ob-fn" value={profile.first_name} onChange={(e) => setField("first_name", e.target.value)} className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-ln" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Last name</label>
                                <input id="ob-ln" value={profile.last_name} onChange={(e) => setField("last_name", e.target.value)} className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-em" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Email</label>
                                <input id="ob-em" type="email" value={profile.email} onChange={(e) => setField("email", e.target.value)} className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-ph" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Mobile number</label>
                                <input id="ob-ph" type="tel" value={profile.phone} onChange={(e) => setField("phone", e.target.value)} placeholder="+91 98765 43210" className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-loc" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Current location</label>
                                <div className="relative">
                                  <MapPin className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[var(--muted)]" />
                                  <input
                                    id="ob-loc"
                                    value={locationDisplay}
                                    onChange={(e) => handleLocationInput(e.target.value)}
                                    placeholder="City, State, India"
                                    className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] pl-9 pr-3 text-[14px]"
                                  />
                                </div>
                              </div>
                              <div>
                                <label htmlFor="ob-li" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">LinkedIn URL</label>
                                <input id="ob-li" type="url" value={profile.linkedin} onChange={(e) => setField("linkedin", e.target.value)} placeholder="https://linkedin.com/in/..." className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-gh" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">GitHub URL</label>
                                <input id="ob-gh" type="url" value={profile.github} onChange={(e) => setField("github", e.target.value)} placeholder="https://github.com/..." className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-pf" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Portfolio / LeetCode URL</label>
                                <input id="ob-pf" type="url" value={profile.portfolio} onChange={(e) => setField("portfolio", e.target.value)} placeholder="https://..." className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px]" />
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[var(--line)] pt-4">
                            <h2 className="mb-3 text-[15px] font-semibold text-[var(--ink)]">Education</h2>
                            <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-[4fr_4fr_2fr_2fr]">
                              <div>
                                <label htmlFor="ob-deg" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Highest degree</label>
                                <input id="ob-deg" value={profile.degree} onChange={(e) => setField("degree", e.target.value)} placeholder="e.g. B.Tech Computer Science" className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-col" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">College / University</label>
                                <input id="ob-col" value={profile.college} onChange={(e) => setField("college", e.target.value)} className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-gy" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">Graduation year</label>
                                <input id="ob-gy" type="number" min={1950} max={2100} value={profile.graduation_year} onChange={(e) => setField("graduation_year", e.target.value === "" ? "" : Number(e.target.value))} placeholder="2022" className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                              <div>
                                <label htmlFor="ob-cgpa" className="mb-1 block text-[13px] font-semibold text-[var(--ink)]">CGPA / % <span className="font-normal text-[var(--muted)]">(optional)</span></label>
                                <input id="ob-cgpa" value={extras.cgpa} onChange={(e) => setExtra("cgpa", e.target.value)} placeholder="e.g. 8.4 CGPA" className="focus-ring h-10 w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px]" />
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-x-12 gap-y-3 text-[13px]">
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
                                      className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold transition ${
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

                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
                            <Button variant="secondary" size="md" onClick={() => setActive("skills")}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving} onClick={() => void goNext("education", "review")}>
                              Save and continue <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}

                    {/* ------------------------------------------------ STEP 6: VERIFY & LAUNCH */}
                    {active === "review" && (
                      <>
                        <div className="mb-5">
                          <p className="text-[13px] font-semibold text-[var(--green)]">Step 6 of 6</p>
                          <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-[32px]">
                            Check and finish
                          </h1>
                          <p className="mt-1 text-[15px] text-[var(--muted)]">
                            One last look, then we start finding your jobs.
                          </p>
                        </div>

                        <section className="card flex flex-col gap-5 p-6 sm:p-7 xl:gap-4 xl:py-5">
                          <dl className="-mt-2 grid border-b border-[var(--line)] xl:grid-cols-2 xl:gap-x-12">
                            {reviewRows.map((row) => (
                              <div key={row.label} className="flex items-start gap-3 border-t border-[var(--line)] py-3.5 first:border-t-0 sm:gap-4 xl:py-2.5 xl:[&:nth-child(2)]:border-t-0">
                                <dt className="w-[88px] shrink-0 pt-px text-[13px] text-[var(--muted)] sm:w-[150px] xl:w-[104px]">{row.label}</dt>
                                <dd className="min-w-0 flex-1 text-[14px] leading-[1.5] font-semibold break-words text-[var(--ink)]">
                                  {row.value || <span className="font-normal text-[var(--muted)]">Not added</span>}
                                </dd>
                                <button
                                  type="button"
                                  onClick={() => setActive(row.target)}
                                  aria-label={`${row.value ? "Edit" : "Add"} ${row.label.toLowerCase()}`}
                                  className="focus-ring shrink-0 rounded-[8px] text-[13px] font-semibold text-[var(--green)] underline-offset-4 hover:underline"
                                >
                                  {row.value ? "Edit" : "Add"}
                                </button>
                              </div>
                            ))}
                          </dl>

                          <div className="rounded-[16px] bg-[var(--accent-soft)] px-5 py-4">
                            <h2 className="mb-3 text-[15px] font-semibold text-[var(--ink)]">What happens next</h2>
                            <StepNotes
                              show="card"
                              items={[
                                ["We search for you", "Job boards and company pages. Takes about 2 to 3 minutes."],
                                ["AI scores your 10 best matches", "You see why each job fits. This uses 10 of your free Sparks."],
                                ["You decide", "Nothing is sent by itself. You pick the jobs and press Submit."],
                              ]}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-5 xl:pt-4">
                            <Button variant="secondary" size="md" onClick={() => setActive("education")}>
                              <ArrowLeft className="h-4 w-4" /> Back
                            </Button>
                            <Button variant="primary" size="md" loading={saving || redirecting} onClick={() => void finishOnboarding()}>
                              Finish &amp; find my jobs <ArrowRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </section>
                      </>
                    )}
                  </div>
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
