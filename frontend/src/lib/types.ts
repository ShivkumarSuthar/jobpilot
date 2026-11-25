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
  description?: string;
  kit?: string | null;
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
  errors: string[];
}

export interface RunState {
  running: boolean;
  log: string[];
  result: RunResult | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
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
  adzuna_key_set: boolean;
  total_jobs: number;
}

export interface User {
  id: number;
  email: string;
  name: string;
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
    experience_years: number;
    min_salary_lpa?: number;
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
  };
  sources: {
    remotive: boolean;
    remoteok?: boolean;
    jobicy?: boolean;
    adzuna: { enabled: boolean; country: string };
    greenhouse_companies: string[];
    lever_companies: string[];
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
