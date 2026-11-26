export const STATUSES = [
  "new",
  "shortlisted",
  "skipped",
  "applied",
  "interview",
  "rejected",
  "offer",
] as const;

export type JobStatus = (typeof STATUSES)[number];

export interface Job {
  id: number;
  job_key: string;
  source: string;
  title: string;
  company: string;
  location: string;
  url: string;
  salary: string;
  posted: string;
  fetched_at: string;
  skill_matches: string[];
  score: number | null;
  verdict: "strong" | "good" | "weak" | "no" | null;
  matching: string[];
  missing: string[];
  reason: string | null;
  status: JobStatus;
  status_at: string | null;
  notes: string | null;
  has_kit: boolean;
  has_tailored_resume?: boolean;
  has_cover_letter?: boolean;
  has_hr_email?: boolean;
  description?: string;
  kit?: string | null;
  tailored_resume?: TailoredResume | null;
  cover_letter?: string | null;
  hr_email?: HrEmail | null;
}

export interface HrEmail {
  subject: string;
  body: string;
}

export interface TailoredResume {
  name: string;
  headline: string;
  contact: { email: string; phone: string; location: string; links: string[] };
  summary: string;
  skills: { group: string; items: string[] }[];
  experience: { title: string; company: string; location: string; start: string; end: string; bullets: string[] }[];
  projects: { name: string; link: string; tech: string[]; bullets: string[] }[];
  education: { degree: string; school: string; year: string; details: string }[];
  certifications: string[];
  other_sections: { title: string; items: string[] }[];
  notes: { keywords_used: string[]; not_claimed: string[]; changes: string };
}

export interface RunResult {
  fetched: number;
  passed_filter: number;
  new_jobs: number;
  scored: number;
  failed: number;
  top_matches: number;
  cost_usd: number;
  cost_summary: string;
  billing: Billing;
  cost_tracked?: boolean;
  sources_fetched: number;
  sources_cached: number;
  filtered_out?: Record<string, number>;
  errors: string[];
}

export type Billing = "own" | "platform" | "none";

export interface Limits {
  applies: boolean;
  billing: Billing;
  runs_today: number;
  run_limit: number;
  kits_today: number;
  kit_limit: number;
}

export interface RunState {
  running: boolean;
  log: string[];
  result: RunResult | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  trigger?: "manual" | "auto";
}

export interface Stats {
  counts: Partial<Record<JobStatus, number>>;
  scored: number;
  avg_score: number;
  top_missing_skills: { skill: string; count: number }[];
  resume_found: boolean;
  anthropic_key_set: boolean;
  gemini_key_set: boolean;
  ai_provider: AiProvider;
  ai_key_set: boolean;
  ai_billing: Billing;
  adzuna_key_set: boolean;
  total_jobs: number;
  limits: Limits;
  is_admin: boolean;
  search_reviewed: boolean;
  email_verified: boolean;
  verification_required: boolean;
  ai_blocked_reason: string | null;
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  email_verified: boolean;
}

export type AiProvider = "gemini" | "claude";

export interface KeyStatus {
  anthropic: { set: boolean; preview: string | null };
  gemini: { set: boolean; preview: string | null };
  adzuna: { set: boolean; preview: string | null };
}

export interface AppConfig {
  profile: {
    name: string;
    experience_years: number | null;
    min_salary_lpa?: number | null;
    notes?: string;
  };
  search: {
    keywords: string[];
    locations: string[];
    remote_ok: boolean;
    title_must_include: string[];
    title_exclude: string[];
    skills: string[];
    remote_allowed_regions: string[];
    max_job_age_days: number;
    seniority_filter?: boolean;
  };
  sources: {
    remotive: boolean;
    remoteok?: boolean;
    jobicy?: boolean;
    himalayas?: boolean;
    weworkremotely?: boolean;
    arbeitnow?: boolean;
    jooble?: boolean;
    jsearch?: boolean;
    company_list?: boolean;
    adzuna: { enabled: boolean; country: string };
    greenhouse_companies: string[];
    lever_companies: string[];
    ashby_companies?: string[];
    recruitee_companies?: string[];
  };
  schedule?: {
    daily_run: boolean;
    email_digest: boolean;
  };
  ai: {
    provider: AiProvider;
    gemini_scoring_model: string;
    gemini_writing_model: string;
    scoring_model: string;
    writing_model: string;
    max_jobs_to_score_per_run: number;
    min_skill_matches: number;
    max_description_chars: number;
    show_min_score: number;
  };
}

/* ------------------------------------------------------------------ admin */
export interface PlatformSettings {
  signup_open: boolean;
  default_run_limit: number;
  default_kit_limit: number;
  ai_provider: AiProvider;
  scoring_model: string;
  writing_model: string;
  gemini_scoring_model: string;
  gemini_writing_model: string;
  max_jobs_to_score_per_run: number;
  require_email_verification: boolean;
  auto_run_enabled: boolean;
  auto_run_hour: number;
}

export type PlatformKeyName =
  | "anthropic_key"
  | "gemini_key"
  | "adzuna_app_id"
  | "adzuna_app_key"
  | "jooble_key"
  | "jsearch_key";

export type PlatformKeyStatus = Record<
  PlatformKeyName,
  { set: boolean; preview: string | null; source: "admin" | "env" | null }
>;

export interface AdminUser {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  disabled: boolean;
  run_limit: number | null;
  kit_limit: number | null;
  created_at: string;
  jobs: number;
  runs_today: number;
  kits_today: number;
  platform_cost_month: number;
  last_active: string | null;
  has_own_ai_key: boolean;
  email_verified: boolean;
  last_seen_at: string | null;
}

export interface AdminOverview {
  users: number;
  disabled_users: number;
  active_today: number;
  runs_today: number;
  kits_today: number;
  platform_cost_today: number;
  platform_cost_month: number;
  pooled_jobs: number;
  unverified_users: number;
  email_configured: boolean;
  auto_run: {
    enabled: boolean;
    hour: number;
    last_date: string | null;
    running: boolean;
    email_configured: boolean;
    last_report: {
      started_at: string;
      finished_at: string;
      users_run: number;
      users_skipped: number;
      with_ai: number;
      emails_sent: number;
      errors: string[];
    } | null;
  };
  daily: { day: string; cost_usd: number; runs: number; kits: number }[];
}
