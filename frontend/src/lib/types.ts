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
  /** First time each stage was reached (backend keeps them when the status moves on). */
  applied_at?: string | null;
  replied_at?: string | null;
  interview_at?: string | null;
  offer_at?: string | null;
  rejected_at?: string | null;
  followup_at?: string | null;
  followup_count?: number;
  /** "Is it still open?" (backend agent/liveness.py). */
  live_state?: LiveState | null;
  live_reason?: string | null;
  live_checked_at?: string | null;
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
  interview_prep?: InterviewPrepPack | null;
  has_interview_prep?: boolean;
  mock_history?: MockSession[];
  ai_flags?: string[];
  trust: JobTrust;
}

/** Fake-hiring check (backend agent/trust.py). Signals and risk, never a proof. */
export type TrustLevel = "scam" | "ghost" | "caution" | "unverified" | "verified";
export type ReportReason = "scam" | "not_hiring" | "closed";
export interface JobTrust {
  level: TrustLevel;
  reasons: { kind: "scam" | "ghost" | "caution" | "ok" | "info"; text: string }[];
  my_report: ReportReason | null;
}

/** Recruiter search (backend agent/people.py): from Google results, not from LinkedIn itself. */
export interface Person {
  name: string;
  headline: string;
  url: string;
  snippet: string;
}
export interface PeopleResponse {
  configured: boolean;
  company: string;
  result: { recruiters: Person[]; managers: Person[]; fetched_at: string; searches: number } | null;
}

/** Interview prep prompts (backend agent/interview.py). prep/mock are null without a resume. */
export interface InterviewPrompts {
  has_resume: boolean;
  prep: string | null;
  mock: string | null;
  experiences: string;
}

export interface JobReportRow {
  job_key: string;
  title: string | null;
  company: string | null;
  url: string | null;
  scam: number;
  not_hiring: number;
  closed: number;
  last_at: string;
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
  referrals_set?: boolean;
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
  /** Bookkeeping: search_reviewed = the user saved Settings; from_resume = filled from the resume. */
  meta?: { search_reviewed?: boolean; from_resume?: boolean };
  profile: {
    name: string;
    experience_years: number | null;
    min_salary_lpa?: number | null;
    notes?: string;
    /** Referral finder: people from these colleges / companies at a job's company. */
    colleges?: string[];
    past_companies?: string[];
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
  default_people_limit: number;
  billing_enabled: boolean;
  pro_price_inr: number;
  pro_days: number;
  pro_run_limit: number;
  pro_kit_limit: number;
  pro_people_limit: number;
  refund_days: number;
  jsearch_monthly_limit: number;
  adzuna_daily_limit: number;
  operator_name: string;
  contact_email: string;
  operator_address: string;
  operator_phone: string;
  platform_daily_budget_usd: number;
  ai_provider: AiProvider;
  scoring_model: string;
  writing_model: string;
  gemini_scoring_model: string;
  gemini_writing_model: string;
  max_jobs_to_score_per_run: number;
  require_email_verification: boolean;
  auto_run_enabled: boolean;
  auto_run_hour: number;
  auto_run_parallel: number;
}

export type PlatformKeyName =
  | "anthropic_key"
  | "gemini_key"
  | "adzuna_app_id"
  | "adzuna_app_key"
  | "jooble_key"
  | "jsearch_key"
  | "serper_key"
  | "razorpay_key_id"
  | "razorpay_key_secret";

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
  ai_runs_today: number;
  kits_today: number;
  platform_cost_today: number;
  platform_cost_month: number;
  pooled_jobs: number;
  unverified_users: number;
  email_configured: boolean;
  setup_warnings: string[];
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

/** Results funnel (backend agent/funnel.py). Stages are cumulative: an interview also counts as a reply. */
export interface FunnelRow {
  label: string;
  applied: number;
  replied: number;
  interview: number;
  offer: number;
  reply_rate: number;
  interview_rate: number;
  enough_data: boolean;
}
export interface Funnel {
  days: number;
  totals: { applied: number; replied: number; interview: number; offer: number; rejected: number; waiting: number; no_answer: number };
  rates: { reply: number; interview: number; offer: number };
  median_reply_days: number | null;
  min_sample: number;
  breakdowns: { id: string; title: string; rows: FunnelRow[] }[];
}

/** A follow-up due (backend agent/followup.py): a free template, editable before sending. */
export interface FollowUp {
  job: Job;
  message: { subject: string; body: string; number: number; last: boolean };
}

export type LiveState = "open" | "closed" | "unknown";
export interface LiveCheck {
  state: LiveState | null;
  reason: string | null;
  checked_at: string | null;
}

/** Admin: job source health and API quota use (backend admin_api.sources_health). */
export interface SourceHealth {
  source: string;
  calls_today: number;
  jobs_today: number;
  errors_today: number;
  calls_week: number;
  jobs_week: number;
  errors_week: number;
  skipped_week: number;
  last_jobs_day: string | null;
}
export interface SourceQuota {
  source: string;
  period: "day" | "month";
  limit: number;
  used: number;
  setting: string;
}

/** Base resume check (backend agent/resume_check.py). */
export interface ResumeCheckResult {
  checks: {
    items: { id: string; ok: boolean; text: string; fix: string }[];
    passed: number;
    total: number;
    examples: { weak: string[]; no_numbers: string[] };
  };
  prompt: string;
}

/** "People you may know" at a company (backend people.find_warm). people === null: not searched yet. */
export interface WarmGroup {
  kind: "college" | "company";
  term: string;
  people: Person[] | null;
  fetched_at: string | null;
}
export interface WarmResponse {
  configured: boolean;
  company: string;
  groups: WarmGroup[];
}

/** "Get found" posts (backend agent/social.py): from the user's own facts. */
export interface SocialPosts {
  linkedin: string;
  x: string;
  missing: string[];
  prompt: string;
}

/** Admin: a job posted for users (backend curated.py). */
export interface PostedJob {
  id: number;
  title: string;
  company: string;
  location: string;
  url: string;
  audience: "match" | "all";
  created_at: string;
  removed_at: string | null;
  delivered: number;
  applied: number;
}

/** Admin: a grouped unexpected error (backend agent/errors.py). */
export interface AppErrorRow {
  fingerprint: string;
  source: "api" | "run" | "scheduler" | "browser";
  place: string;
  kind: string;
  message: string;
  detail: string | null;
  count: number;
  first_at: string;
  last_at: string;
}

/** Job-alert email import (backend agent/alerts.py). */
export interface AlertImportResult {
  found: number;
  added: number;
  duplicates: number;
  with_details: number;
}
export interface AlertSettings {
  address: string | null;
  recent: { received_at: string; subject: string; found: number; added: number; confirmation: string | null }[];
}

/** Pro pass (backend agent/billing.py). */
export interface BillingStatus {
  enabled: boolean;
  price_inr: number;
  days: number;
  refund_days: number;
  pro: boolean;
  pro_until: string | null;
  free: { runs: number; docs: number; people: number };
  pro_limits: { runs: number; docs: number; people: number };
}

export interface AdminPayments {
  payments: { order_id: string; payment_id: string | null; amount_paise: number; days: number; paid_at: string; email: string }[];
  revenue_month_paise: number;
  active_pro: number;
}

/** Resume market score (backend agent/market.py). parts.skills is null when there isn't enough market data. */
export type ScorePart = "skills" | "level" | "impact" | "ats" | "profile";
export interface MarketScore {
  total: number;
  parts: Record<ScorePart, number | null>;
  weights: Record<ScorePart, number>;
  band: "fresher" | "mid" | "senior";
  years: number | null;
  years_source?: "stated" | "resume dates" | "unknown";
  role: string;
  skills_you_have?: string[];
  market: {
    n: number;
    filters: string;
    enough: boolean;
    by_city: { city: string; n: number; pct: Record<string, number> }[];
    demand: { skill: string; pct: number; category: string; have: boolean }[];
  };
  fit: { jobs: number; of: number };
  level_found?: string[];
  actions: { kind: string; gain: number; title: string; detail: string }[];
  more_actions?: number;
  history?: { at: string; total: number; role: string; years: number | null }[];
}

export interface InterviewPrepPack {
  questions: {
    category: string;
    question: string;
    why_likely: string;
    what_they_test: string;
    star_outline: string;
  }[];
  weak_spots: { topic: string; honest_angle: string; study_plan: string }[];
  questions_to_ask: string[];
  research_checklist: string[];
}

export interface MockTurnFeedback {
  score: number;
  good: string;
  missing: string;
  better_answer: string;
}

export interface MockFinalReport {
  overall_score: number;
  summary: string;
  strengths: string[];
  improvements: string[];
  practice_plan: string;
}

export interface MockSession {
  id: string;
  round: "mixed" | "technical" | "hr";
  total_questions: number;
  started_at: string;
  turns: { question: string; answer: string; skipped?: boolean; feedback?: MockTurnFeedback | null }[];
  current_question: string | null;
  finished: boolean;
  final_report: MockFinalReport | null;
}

export interface MockStepResponse {
  feedback: MockTurnFeedback | null;
  next_question: string | null;
  finished: boolean;
  final_report: MockFinalReport | null;
  session_id?: string;
  mock_history?: MockSession[];
  cost_summary: string;
}

export interface ResumeAiReview {
  scores: { area: string; score: number; reason: string }[];
  top_fixes: { issue: string; current_line: string; suggested_wording: string }[];
  bullet_rewrites: { before: string; after: string; ask_metric: string }[];
  suggested_summary: string;
}
