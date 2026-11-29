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

export type Billing = "platform" | "none";

export type PlanCode = "free" | "base" | "max" | "sprint" | "month";

/** One plan (backend agent/plans.py). days 0 = no end (free). */
export interface PlanInfo {
  code: PlanCode;
  name: string;
  price_inr: number;
  days: number;
  score_per_day: number;
  applications: number;
  practice: number;
  recruiter: number;
  jobs_per_day?: number | null;
  packs: string[];
}

export interface Counter {
  used: number;
  limit: number;
}

/** The user's plan, its dates and every counter (backend plans.usage). */
export interface Limits {
  plan: PlanInfo;
  admin: boolean;
  pass: { starts_at: string; ends_at: string; days_left: number } | null;
  upcoming: { plan: PlanCode; starts_at: string; ends_at: string }[];
  score: { used_today: number; per_day: number; extra: number; extra_left: number };
  applications: Counter;
  practice: Counter;
  recruiter: Counter;
  jobs_per_day: number | null;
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
  ai_provider: AiProvider;
  ai_key_set: boolean;
  ai_billing: Billing;
  adzuna_key_set: boolean;
  total_jobs: number;
  limits: Limits;
  jobs_hidden: number;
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
  /** What must happen before the app opens (backend account.gate). */
  next_step?: "verify_email" | "choose_plan" | null;
}

export type AiProvider = "gemini" | "claude";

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
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_from: string;
  app_url: string;
  inbound_email_domain: string;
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
  min_skill_matches: number;
  show_min_score: number;
  max_description_chars: number;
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
  | "razorpay_key_secret"
  | "razorpay_webhook_secret"
  | "smtp_password"
  | "brevo_api_key"
  | "inbound_email_secret";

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
  created_at: string;
  jobs: number;
  plan: PlanCode;
  plan_ends_at: string | null;
  scores_today: number;
  docs_today: number;
  paid_total_paise: number;
  platform_cost_month: number;
  last_active: string | null;
  email_verified: boolean;
  last_seen_at: string | null;
}

export interface AdminOverview {
  users: number;
  disabled_users: number;
  active_today: number;
  new_users_today: number;
  searches_today: number;
  ai_scores_today: number;
  ai_docs_today: number;
  platform_cost_today: number;
  platform_cost_month: number;
  usd_to_inr: number;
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
}

export interface AdminUsersPage {
  users: AdminUser[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminPass {
  id: number;
  plan: PlanCode;
  starts_at: string;
  ends_at: string;
  amount_paise: number;
  source: "payment" | "admin" | "legacy";
  status: "active" | "replaced" | "refunded" | "cancelled";
  order_id: string | null;
  created_at: string;
}

export interface AuditRow {
  id?: number;
  admin_email: string | null;
  action: string;
  target_email?: string | null;
  detail: string | null;
  created_at: string;
}

export interface AdminUserDetail {
  user: AdminUser;
  usage: Limits;
  passes: AdminPass[];
  packs: { pass_id: number; pack: string; amount_paise: number; created_at: string }[];
  payments: { order_id: string; payment_id: string | null; item: string | null; amount_paise: number; status: string; created_at: string; paid_at: string | null }[];
  ai_last_30_days: { kind: string; n: number; cost_usd: number }[];
  audit: AuditRow[];
}

export interface AdminRevenue {
  month: {
    sales: number;
    refunds: number;
    razorpay_fees: number;
    ai_cost: number;
    profit: number;
    payers: number;
    new_payers: number;
    arpu: number;
  };
  by_item: { item: string; name: string; kind: "plan" | "pack"; sold: number; revenue: number }[];
  paid_now: Partial<Record<PlanCode, number>>;
  users: number;
  paying_ever: number;
  conversion_pct: number;
  renewal_pct: number;
  usd_to_inr: number;
  series: { day: string; revenue: number; ai_cost: number; signups: number }[];
  note: string;
}

export interface PlansConfigRow {
  code: string;
  name: string;
  values: Record<string, number>;
  defaults: Record<string, number>;
  min_passes?: number;
  feature?: string;
  plans?: string[];
}

export interface PlansConfig {
  plans: PlansConfigRow[];
  packs: PlansConfigRow[];
  limits: { plan: Record<string, [number, number]>; free: Record<string, [number, number]>; pack: Record<string, [number, number]> };
}

export interface Announcement {
  text: string;
  link: string;
  until: string;
  created_at?: string;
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
export interface PlanQuote {
  plan: PlanCode;
  price_paise: number;
  discount_paise: number;
  credit_paise: number;
  amount_paise: number;
  starts_at: string;
  starts_now: boolean;
  replaces_pass: number | null;
  days: number;
}

export interface PackInfo {
  code: string;
  name: string;
  price_inr: number;
  feature: "score" | "applications" | "practice" | "recruiter";
  amount: number;
}

export interface BillingStatus {
  enabled: boolean;
  current: Limits;
  free: PlanInfo;
  plans: (PlanInfo & { quote: PlanQuote | null })[];
  packs: PackInfo[];
  refund_hours: number;
  refund_max_use_pct: number;
}

export interface AdminPayments {
  payments: {
    order_id: string;
    payment_id: string | null;
    amount_paise: number;
    days: number;
    paid_at: string | null;
    created_at: string;
    status: string;
    email: string;
    user_id: number;
    item: string | null;
  }[];
  revenue_month_paise: number;
  active_pro: number;
  active_by_plan: Partial<Record<PlanCode, number>>;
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

/** Where a user's jobs come from (backend GET /api/sources/status). On/off comes from the user's settings. */
export interface SourceInfo {
  id: string;
  name: string;
  url: string;
  about: string;
  group: "remote" | "city";
  available: boolean; // false = the site needs a key the admin hasn't added
  jobs_7d: number;
}
export interface BoardInfo {
  id: "greenhouse" | "lever" | "ashby" | "recruitee";
  name: string;
  example: string;
  jobs_7d: number;
  companies: { slug: string; name: string; url: string }[];
}
export interface SourcesStatus {
  sources: SourceInfo[];
  boards: BoardInfo[];
  other_7d: number;
}
