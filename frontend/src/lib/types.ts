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
  /** A job this user added by hand: "pending" = only they see it until an admin checks it; "approved" = shared
   *  with users whose search fits; "rejected" = stays private (share_reason says why). null for other jobs. */
  share_status?: "pending" | "approved" | "rejected" | null;
  share_reason?: string;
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
  master_resume?: TailoredResume | null;
  tailor_audit?: TailorAuditState | null;
  /** The match card for the tailored resume: skills re-counted on every read, score from the last tailor/refine */
  tailored_match?: { matching: string[]; missing: string[]; score: number | null; reason: string; stale?: boolean } | null;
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
  /** Posted by a recruitment agency / consultancy (backend trust.agency_reason). */
  agency?: boolean;
}

/** Recruiter search (backend agent/people.py): from Google results, not from LinkedIn itself. */
export interface Person {
  name: string;
  headline: string;
  url: string;
  snippet: string;
  /** Verified work email (backend contact_email.py). Never guessed: null when none is verified. */
  email?: string | null;
  /** "valid": verified email; "none": looked up, nothing verified; null: not looked up yet. */
  email_status?: "valid" | "none" | null;
}
export interface PeopleResponse {
  configured: boolean;
  /** The admin added an email-finder key: "Find email" can run. */
  email_finder?: boolean;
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

/** A recruiter mail sent from the user's own Gmail. */
export interface MailSent {
  from: string;
  to: string[];
  subject?: string;
  attachments: string[];
  sent_at: string;
}

export interface MailAccountInfo {
  available: boolean; // the site has Google set up, so Gmail can be connected
  account: { provider: string; email: string; connected_at: string } | null;
  sent: MailSent | null; // the last mail sent for this job
  sent_today: number;
  daily_limit: number;
}

export type ResumeTemplateId = "classic" | "modern" | "compact";
/** A PDF look: one of the templates, or "original" = My design (the user's own uploaded Word / PDF file). */
export type PdfLook = ResumeTemplateId | "original";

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
  layout?: "experience_first" | "projects_first";
  notes: {
    keywords_used: string[];
    not_claimed: string[];
    /** JD duties the resume has no proof of (older tailors don't have it) */
    not_shown?: string[];
    changes: string;
    fit_warning?: string;
    shortlist_tip?: string;
  };
}

export type TailorFitTier = "strong" | "partial_gap" | "experience_gap" | "domain_mismatch";

export interface TailorAudit {
  fit_tier: TailorFitTier;
  match_pct: number;
  jd_target_title: string;
  jd_required_years: string;
  candidate_years: string;
  headline_summary: string;
  warnings: string[];
  must_have_skills: string[];
  missing_skills: {
    skill: string;
    importance: "must_have" | "nice_to_have";
    suggested_targets: string[];
    question: string;
  }[];
  experience_prompts: { id: string; label: string; question: string; quick_options?: string[]; placeholder: string }[];
  project_prompts: { id: string; target_project: string; question: string; quick_options?: string[]; suggestion: string }[];
  cert_suggestions: { name: string; why: string; question: string }[];
  metric_prompts: { bullet: string; question: string }[];
  shortlist_advice: string[];
  needs_confirmation: boolean;
}

export interface TailorCoverage {
  before_pct: number | null;
  after_pct: number | null;
  matched: string[];
  missing: string[];
  total_keywords: number;
  /** Job keywords counted only with proof: used in a job/project line = 1, only in Skills/Summary = 0.5 */
  proven_pct?: number | null;
}

/** A broken resume rule (backend resume_rules.py). fix "ai": the writer can repair it; "user": only they know. */
/** "Make it stronger": one tap-to-answer question built from the tailored resume. */
export interface StrongerOption { label: string; hint: string; line: string }
export interface StrongerQuestion {
  job: string;
  q: string;
  why: string;
  tip: string;
  multi: boolean;
  options: StrongerOption[];
  follow: { q: string; options: { label: string; hint: string }[] } | null;
}

export interface ResumeIssue {
  id: string;
  severity: "high" | "medium" | "low";
  fix: "ai" | "user";
  title: string;
  detail: string;
  items?: string[];
}

export interface TailorAuditState {
  session_id: string | null;
  consumed: boolean;
  audit: TailorAudit | null;
  coverage?: TailorCoverage | null;
  issues?: ResumeIssue[];
  refinements_left?: number;
}

export interface TailorConfirmations {
  strategy?: "auto" | "hybrid_projects_first" | "transferable";
  confirmed_skills?: {
    skill: string;
    placement: "experience" | "project" | "skills_only" | "learning";
    target?: string;
    context?: string;
  }[];
  experience_notes?: { label: string; answer: string }[];
  project_updates?: { target_project: string; answer: string }[];
  confirmed_certs?: string[];
  metric_answers?: { bullet: string; answer: string }[];
  custom_notes?: string;
}

/** One job requirement and the candidate's evidence (backend agent/requirements.py). */
export type JdReqKind = "skill" | "duty" | "experience" | "domain" | "education" | "other";
export type SkillSource = "work" | "freelance" | "project" | "course" | "";
export type SkillLevel = "basic" | "regular" | "expert" | "";
export interface SkillAnswer {
  id?: number;
  has: number | boolean;
  source: SkillSource;
  place: string;
  level: SkillLevel;
  detail: string;
}
export interface JdRequirement {
  id: string;
  text: string;
  kind: JdReqKind;
  weight: "must" | "nice";
  terms: string[];
  status: "found" | "related" | "unknown";
  evidence: string;
  related_to: string;
  question: string;
  /** found: in the resume · confirmed / no: the user answered · ask: still open */
  state: "found" | "confirmed" | "ask" | "no";
  answer: SkillAnswer | null;
}
export interface JdRequirementsView {
  ready: true;
  cached?: boolean;
  stale?: boolean;
  role_title: string;
  required_years: string;
  resume_role: string;
  role_shift: "same" | "adjacent" | "different";
  checklist_mode: boolean;
  requirements: JdRequirement[];
  questions: string[];
  match: { before: number | null; now: number | null; max: number | null };
  counts: { found: number; confirmed: number; ask: number; no: number };
  places?: { jobs: string[]; projects: string[] };
}
export interface SkillBankItem extends SkillAnswer {
  id: number;
  skill_key: string;
  label: string;
  kind: JdReqKind;
  updated_at: string;
}

export interface ResumeVersionMatch {
  job_id: number;
  title: string;
  company: string;
  /** 0-100, how alike the two jobs are */
  match: number;
  tier: "same" | "close";
}

export interface SkillGap {
  skill: string;
  key: string;
  /** how many of the user's good matches ask for it */
  count: number;
  jobs: { id: number; title: string; company: string }[];
  /** the user's answer in the skill bank: has it, doesn't, or not answered */
  has: boolean | null;
}

export interface ResumeBuilderResponse {
  resume: TailoredResume;
  template: ResumeTemplateId;
  from_import: boolean;
  has_uploaded_resume: boolean;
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
  /** The first search ran out of sparks before scoring all its best jobs. */
  no_sparks?: boolean;
}

export type Billing = "platform" | "none";

/** An AI action that costs coins (backend agent/coins.py DEFAULT_RATES). */
export type CoinKind =
  | "score"
  | "email"
  | "linkedin_note"
  | "social_post"
  | "form_answer"
  | "resume_bullet"
  | "resume_update"
  | "resume_summary"
  | "resume_import"
  | "cover_letter"
  | "resume_review"
  | "resume"
  | "kit"
  | "interview_prep"
  | "people"
  | "warm"
  | "email_find"
  | "profile_rewrite"
  | "mock_interview";

/** The user's coins (backend coins.summary). */
export interface CoinSummary {
  balance: number;
  /** Coins in batches that haven't expired, spent or not ("balance of total left"). */
  total?: number;
  admin: boolean;
  /** Coins expiring within 7 days, and the soonest such date. */
  expiring_soon: number;
  expiring_at: string | null;
  rates: Record<CoinKind, number>;
  labels: Record<CoinKind, string>;
  /** Daily coins (Monday to Friday, India time); null for accounts that don't use coins. Optional until deployed. */
  daily?: DailyCoins | null;
  /** Sparks owed: an AI action cost more than the whole balance; paid back from the next daily sparks. */
  owed?: number;
  /** Invites are switched on (the account menu shows "Invite a friend"). */
  invites?: boolean;
}

export interface DailyCoins {
  enabled: boolean;
  weekend: boolean;
  claimed_today: boolean;
  available: boolean;
  coins: number;
  days_valid: number;
  streak: number;
  streak_days: number;
  /** Weekdays done in the current streak, e.g. 3 of 5. */
  streak_progress: number;
  bonus: number;
  /** YYYY-MM-DD: today when it can still be claimed, else the next weekday. */
  next_claim: string;
}

export interface CoinPack {
  code: string;
  name: string;
  price_inr: number;
  coins: number;
}

/** One batch of coins with its own expiry (like a data pack: a top-up doesn't change the others). */
export interface CoinLot {
  id: number;
  source: "signup" | "purchase" | "admin" | "reward";
  coins: number;
  remaining: number;
  /** null (user view) or 9999-... (admin view) when the batch never expires. */
  expires_at: string | null;
  created_at: string;
  order_id?: string | null;
  note?: string | null;
}

/** One coin movement: + added, - spent. */
export interface CoinMove {
  id: number;
  delta: number;
  kind: string;
  label: string;
  job_id: number | null;
  job_title: string | null;
  job_company: string | null;
  refunded: boolean;
  note: string | null;
  created_at: string;
}

export interface RunState {
  running: boolean;
  log: string[];
  result: RunResult | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  trigger?: "manual" | "auto" | "first";
  live?: RunLive;
}

/** What a running search is doing right now, in numbers (backend runs.RunState.live). */
export interface RunLive {
  phase?: "search" | "filter" | "score" | "done";
  searched?: number;
  searches?: number;
  /** Found and fitting so far, while the search is still going. */
  seen?: number;
  fits?: number;
  /** Seconds since the search started. */
  elapsed?: number;
  found?: number;
  fit?: number;
  new?: number;
  scored?: number;
  to_score?: number;
  /** The job being scored. */
  now?: { title: string; company: string } | null;
  /** Found but not scored yet: names while searching, then the queue for the AI. */
  waiting?: { title: string; company: string; location: string }[];
  /** Scored so far, best first. */
  ranked?: { id: number; title: string; company: string; location: string; score: number; skills?: string[] }[];
}

export interface Stats {
  counts: Partial<Record<JobStatus, number>>;
  /** The automatic daily search: on for this user, and the hour it runs (India time, admin setting). */
  /** needs_email: the daily search waits until the email is confirmed. */
  daily_search?: { on: boolean; hour_ist: number; needs_email?: boolean };
  scored: number;
  avg_score: number;
  top_missing_skills: { skill: string; count: number }[];
  resume_found: boolean;
  ai_provider: AiProvider;
  ai_key_set: boolean;
  ai_billing: Billing;
  adzuna_key_set: boolean;
  total_jobs: number;
  coins: CoinSummary;
  is_admin: boolean;
  search_reviewed: boolean;
  referrals_set?: boolean;
  email_verified: boolean;
  verification_required: boolean;
  interview_prep_enabled?: boolean;
  ai_blocked_reason: string | null;
}

export interface User {
  /** False = the admin switched everything on LinkedIn (and the setup of the job sites) off. */
  linkedin_tools?: boolean;
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  email_verified: boolean;
  /** What must happen before the app opens (backend account.gate). */
  next_step?: "verify_phone" | "verify_email" | null;
  /** Masked verified mobile number ("+91 ******3210"), "" when none. */
  phone?: string;
  phone_verified?: boolean;
  phone_otp_channel?: "sms" | "whatsapp";
  /** Joined before phone checks and no number yet: asked (skippable) until the deadline (null = none set yet). */
  phone_prompt?: { deadline: string | null } | null;
  /** The daily search waits until the email is confirmed. */
  daily_needs_email?: boolean;
  /** May we email reminders and tips? null = not asked yet. `tips_text` = the question, in the admin's words. */
  tips_emails?: boolean | null;
  tips_text?: string;
  /** Time to ask on the dashboard: not on the day they signed up. */
  tips_ask?: boolean;
  /** The admin's brand palette ("" = the .env default): applied by AccessGate without a reload. */
  brand_palette?: string;
  /** Profile completion (backend account.completion): 100% needs a confirmed email and a verified number. */
  profile?: { percent: number; items: { key: string; label: string; done: boolean }[] };
  /** Coin balance (null for an admin in admin mode, who never pays). */
  coins?: number | null;
  /** Live per-action coin costs returned by /api/auth/me. */
  coin_rates?: Partial<Record<CoinKind, number>>;
  /** Admin only: using the user app like a normal user (coins charged). False = admin mode. */
  act_as_user?: boolean;
  interview_prep_enabled?: boolean;
  mfa_enabled?: boolean;
  /** What the user has set up (backend api._setup): drives the "finish setting up" checklist. */
  setup?: { resume: boolean; target_role: boolean; apply_profile: boolean; details?: boolean };
  /** Unused 2FA recovery codes left (0 when 2FA is off). */
  recovery_codes_left?: number;
  /** Admin on the live site without 2FA: the admin panel stays closed until it is turned on. */
  admin_mfa_required?: boolean;
  /** Set on the 2FA login answer when a recovery code (not the app) was used. */
  used_recovery_code?: boolean;
}

/** Shown once, right after turning on 2FA or making new codes. */
export type UserWithRecoveryCodes = User & { recovery_codes: string[] };

export type LoginResponse = User | { mfa_required: true; mfa_token: string };

export type AiProvider = "gemini" | "claude";

export interface AppConfig {
  /** Bookkeeping: search_reviewed = the user saved Settings; from_resume = filled from the resume. */
  meta?: { search_reviewed?: boolean; from_resume?: boolean };
  profile: {
    name: string;
    experience_years: number | null;
    min_salary_lpa?: number | null;
    /** Applications a week the user aims for (Dashboard "This week"); empty = 10. */
    weekly_goal?: number | null;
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
    hackernews?: boolean;
    careerjet?: boolean;
    adzuna: { enabled: boolean; country: string };
    greenhouse_companies: string[];
    lever_companies: string[];
    ashby_companies?: string[];
    recruitee_companies?: string[];
    smartrecruiters_companies?: string[];
    workable_companies?: string[];
    /** Careers page links (read from the JobPosting data they publish). */
    careers_companies?: string[];
  };
  schedule?: {
    daily_run: boolean;
    email_digest: boolean;
    /** Hour (India time) the user wants their daily list by; null = the site's default hour. */
    hour?: number | null;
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
/** auth = Resend, no-reply (confirm, reset, alerts); general = Brevo, replies go to support. */
export type EmailChannel = "auth" | "general";
export type EmailTransport = "resend" | "brevo" | "smtp" | null;
export interface EmailChannelStatus {
  transport: EmailTransport;
  from: string;
  /** Emails per provider day (midnight UTC); 0 = no limit. */
  limit: number;
  sent_today: number;
  failed_today: number;
  expired_today: number;
  queued: number;
}
export interface EmailStatus {
  auth: EmailChannelStatus;
  general: EmailChannelStatus & { reply_to: string };
  day_started_at: string;
  recent_failures: { at: string; channel: EmailChannel; kind: string; to: string; error: string; status: string }[];
}

export interface PlatformSettings {
  brand_palette: "" | "riso" | "slate" | "forest";
  signup_open: boolean;
  admin_mfa_required?: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_from: string;
  auth_from_email: string;
  auth_from_name: string;
  general_from_email: string;
  general_from_name: string;
  support_reply_to: string;
  auth_daily_limit: number;
  general_daily_limit: number;
  app_url: string;
  inbound_email_domain: string;
  default_run_limit: number;
  default_kit_limit: number;
  default_people_limit: number;
  billing_enabled: boolean;
  interview_prep_enabled: boolean;
  linkedin_tools: boolean;
  pro_price_inr: number;
  pro_days: number;
  pro_run_limit: number;
  pro_kit_limit: number;
  pro_people_limit: number;
  refund_days: number;
  jsearch_monthly_limit: number;
  email_finder_monthly_limit: number;
  dataforseo_daily_limit: number;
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
  /** Mobile number check (MSG91 SMS or WhatsApp OTP) before the app opens. */
  require_phone_verification: boolean;
  /** Days people who joined before phone checks may skip, once the rollout starts. */
  phone_grace_days: number;
  phone_otp_channel?: "sms" | "whatsapp";
  msg91_template_id: string;
  msg91_otp_var: string;
  msg91_wa_integrated_number?: string;
  msg91_wa_template_name?: string;
  msg91_wa_namespace?: string;
  msg91_wa_lang?: string;
  msg91_wa_copy_button?: boolean;
  /** No SMS at all, codes shown in the admin panel (off the public site only). */
  sms_otp_dev?: boolean;
  /** Numbers that never get an SMS and take sms_test_code (+91XXXXXXXXXX). */
  sms_test_numbers?: string[];
  sms_test_code?: string;
  auto_run_enabled: boolean;
  auto_run_hour: number;
  auto_run_parallel: number;
  autofix_enabled: boolean;
  autofix_repo: string;
  autofix_agent: "claude" | "gemini" | "codex";
  autofix_daily_limit: number;
  tips_consent_text?: string;
  contact_whatsapp?: string;
  contact_hours?: string;
  contact_response_time?: string;
  contact_intro?: string;
  contact_form_enabled?: boolean;
  contact_form_title?: string;
  contact_topics?: ContactTopic[];
  team_members?: TeamMember[];
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  bio: string;
  linkedin_url?: string;
  x_url?: string;
  email?: string;
}

export interface ContactTopic {
  id: string;
  label: string;
}

export type ContactMessageStatus = "new" | "replied" | "archived";

export interface ContactMessage {
  id: number;
  name: string;
  email: string;
  topic_id: string;
  topic_label: string;
  message: string;
  status: ContactMessageStatus;
  admin_note: string;
  emailed: boolean;
  created_at: string;
  updated_at: string;
}

export interface ContactMessagesResponse {
  items: ContactMessage[];
  counts: Record<ContactMessageStatus | "all", number>;
}

export type PlatformKeyName =
  | "anthropic_key"
  | "gemini_key"
  | "anthropic_admin_key"
  | "adzuna_app_id"
  | "adzuna_app_key"
  | "jooble_key"
  | "jsearch_key"
  | "careerjet_affid"
  | "serper_key"
  | "hunter_key"
  | "dataforseo_login"
  | "dataforseo_password"
  | "razorpay_key_id"
  | "razorpay_key_secret"
  | "razorpay_webhook_secret"
  | "smtp_password"
  | "resend_api_key"
  | "resend_webhook_secret"
  | "brevo_api_key"
  | "inbound_email_secret"
  | "google_client_id"
  | "google_client_secret"
  | "msg91_auth_key"
  | "pagespeed_api_key"
  | "google_service_account_json"
  | "github_autofix_token";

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
  /** jobs they marked applied */
  applied?: number;
  coins: number;
  paid: boolean;
  coins_spent_month: number;
  scores_today: number;
  docs_today: number;
  paid_total_paise: number;
  platform_cost_month: number;
  last_active: string | null;
  email_verified: boolean;
  phone: string | null;
  phone_verified: boolean;
  /** "Pune, Maharashtra" from the IP at sign-up / latest login (backend agent/geo.py); "" when unknown. */
  signup_location: string;
  last_location: string;
  /** How they found us: google, linkedin, whatsapp, direct, chatgpt... (null = not recorded). */
  source: string | null;
  signup_medium: string | null;
  signup_campaign: string | null;
  last_seen_at: string | null;
  /** Funnel stage from auto_emails.STAGES ("email" | "phone" | "resume" | "role" | "action" | "away" | "active"), or "" for admins/disabled. */
  stage?: string;
  stage_label?: string;
  /** True when email is verified and user opted into reminder/tip emails. */
  emails_ok?: boolean;
}

export interface SignupInsights {
  days: number;
  total: number;
  located: number;
  geo_ready: boolean;
  attribution: string;
  by_state: { key: string; n: number }[];
  by_city: { key: string; n: number }[];
  by_country: { key: string; n: number }[];
  by_source: { key: string; n: number }[];
  by_medium: { key: string; n: number }[];
  by_campaign: { key: string; n: number }[];
  by_landing: { key: string; n: number }[];
}

export interface PhoneRolloutStatus {
  sms_configured: boolean;
  channel?: "sms" | "whatsapp";
  dev_mode: boolean;
  /** False on the public site: dev mode can't run there. */
  dev_allowed: boolean;
  test_numbers: number;
  /** Dev mode only: the last codes, newest first. */
  outbox: { phone: string; code: string; at: string }[];
  active: boolean;
  rollout: { deadline: string; started_at: string } | null;
  grace_days: number;
  verified_users: number;
  pending_existing: number;
  email_configured: boolean;
}

export interface AiSignupStats {
  days: number;
  total: number;
  all_signups: number;
  by_source: { source: string; n: number }[];
  by_landing: { path: string; n: number }[];
}

export interface AdminOverview {
  users: number;
  disabled_users: number;
  active_today: number;
  new_users_today: number;
  /** Optional until the backend with these counts is deployed. */
  new_users_week?: number;
  active_week?: number;
  paying_users?: number;
  searches_today: number;
  ai_scores_today: number;
  ai_docs_today: number;
  platform_cost_today: number;
  platform_cost_month: number;
  usd_to_inr: number;
  pooled_jobs: number;
  /** Optional until the backend with these counts is deployed. */
  ai_signups?: AiSignupStats;
  unverified_users: number;
  /** Account emails (confirm, reset) can be sent: Resend. */
  email_configured: boolean;
  /** Job emails, reminders, announcements can be sent: Brevo. */
  general_email_configured: boolean;
  email: EmailStatus;
  setup_warnings: string[];
  auto_run: {
    enabled: boolean;
    hour: number;
    last_date: string | null;
    running: boolean;
    email_configured: boolean;
    live?: {
      started_at: string;
      stage: "starting" | "catalog" | "users" | "done" | string;
      phase: string;
      catalog_done: number;
      catalog_total: number;
      catalog_current: string[];
      users_total: number;
      users_done: number;
      users_run: number;
      users_skipped: number;
      emails_sent: number;
      errors_count: number;
      active_tasks: string[];
      recent_done: string[];
    } | null;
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
  stage_counts?: Record<string, number>;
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
  coins: CoinSummary;
  lots: CoinLot[];
  history: CoinMove[];
  payments: { order_id: string; payment_id: string | null; item: string | null; amount_paise: number; status: string; created_at: string; paid_at: string | null }[];
  /** Newest record of agreeing to the Terms; null = signed up before it was kept, or from an old extension. */
  terms: { source: string; terms_version: string; privacy_version: string; created_at: string } | null;
  ai_last_30_days: { kind: string; n: number; cost_usd: number }[];
  audit: AuditRow[];
}

export interface Expense {
  id: number;
  spent_on: string; // YYYY-MM-DD
  category: string; // free text, e.g. "Domain", "Instagram ads"
  note: string;
  amount: number; // rupees
  created_at?: string;
}

export interface ExpenseMonth {
  month: string; // YYYY-MM
  expenses: Expense[];
  total: number;
  by_category: Record<string, number>;
  categories: string[]; // used before, most used first: suggestions for the input
}

export interface AdminRevenue {
  month: {
    sales: number;
    refunds: number;
    razorpay_fees: number;
    ai_cost: number;
    expenses: number; // costs added by hand under Expenses (domain, email, marketing...)
    profit: number;
    payers: number;
    new_payers: number;
    arpu: number;
  };
  by_item: { item: string; name: string; kind: "coins"; sold: number; revenue: number }[];
  coins_outstanding: number;
  coins_spent_month: number;
  users: number;
  paying_ever: number;
  conversion_pct: number;
  renewal_pct: number;
  usd_to_inr: number;
  series: { day: string; revenue: number; ai_cost: number; signups: number }[];
  note: string;
}

/** Admin -> Coins (backend admin_api._coin_config). */
export interface CoinEconomicsRow {
  kind: CoinKind;
  label: string;
  coins: number;
  uses: number;
  avg_cost_inr: number | null;
  max_cost_inr: number | null;
  income_inr: number;
  margin_pct: number | null;
}

export interface CoinConfig {
  rates: { kind: CoinKind; label: string; coins: number; default: number }[];
  packs: (CoinPack & { default_price_inr: number; default_coins: number })[];
  signup_coins: number;
  /** Validity in days; 0 = never expire. */
  signup_days: number;
  purchase_days: number;
  daily_enabled: number;
  daily_coins: number;
  daily_days: number;
  streak_days: number;
  streak_bonus: number;
  custom_enabled: number;
  custom_min_inr: number;
  custom_max_coins: number;
  referral_enabled: number;
  referral_coins: number;
  referral_max_month: number;
  defaults: {
    signup_coins: number;
    signup_days: number;
    purchase_days: number;
    daily_enabled: number;
    daily_coins: number;
    daily_days: number;
    streak_days: number;
    streak_bonus: number;
    custom_enabled: number;
    custom_min_inr: number;
    custom_max_coins: number;
    referral_enabled: number;
    referral_coins: number;
    referral_max_month: number;
  };
  economics: {
    days: number;
    /** Claude's real bill / our own figure; costs are already scaled by it when set */
    bill_factor?: number | null;
    net_per_coin_inr: number;
    gross_per_coin_inr: number;
    avg_cost_per_coin_inr?: number | null;
    worst_cost_per_coin_inr?: number | null;
    monthly_signups?: number;
    gst_rate?: number;
    razorpay_fee?: number;
    usd_to_inr: number;
    rows: CoinEconomicsRow[];
    note: string;
  };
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
export interface TalentProject {
  title: string;
  text: string;
  link: string;
}
export interface GithubRepo {
  name: string;
  description: string;
  language: string;
  stars: number;
  url: string;
  homepage: string;
  pushed_at: string;
}
/** A public talent page as visitors see it (backend agent/talent.py page()). */
export interface TalentPage {
  slug: string;
  name: string;
  role: string;
  experience: string;
  city: string;
  open_to: string[];
  notice: string;
  about: string;
  skills: string[];
  projects: TalentProject[];
  github: { username: string; repos: GithubRepo[] } | null;
  listed: boolean;
  updated_at: string | null;
}
export interface TalentSettings {
  slug: string;
  published: boolean;
  listed: boolean;
  about: string;
  skills: string[];
  projects: TalentProject[];
  github: string;
}
export interface TalentOwnerView {
  settings: TalentSettings;
  preview: TalentPage;
  views: number;
  github_synced_at: string | null;
  suggest: { skills: string[]; achievements: string[]; github: string };
}
export interface ProofPost {
  post: string;
  dm: string;
  tips: string[];
  removed: string[];
}

export type ProfilePortal = "naukri" | "linkedin" | "instahyre" | "foundit";
/** When a job-portal profile was last updated, as the user marked it (backend agent/freshness.py). */
export interface PortalFreshness {
  portal: ProfilePortal;
  name: string;
  refreshed_at: string | null;
  via: "web" | "extension" | null;
  /** null = not tracked (the user hasn't said they use it). */
  days: number | null;
  stale_after: number;
  stale: boolean;
}

export interface FollowUp {
  job: Job;
  message: { subject: string; body: string; number: number; last: boolean };
  /** The first mail for this job went out from Gmail here: the follow-up can reply in that thread. */
  mail?: { to: string[]; subject: string } | null;
}

export type LiveState = "open" | "closed" | "unknown";
export interface LiveCheck {
  state: LiveState | null;
  reason: string | null;
  checked_at: string | null;
}

/** Admin: job source health and API quota use (backend admin_api.sources_health). */
export interface SourceHealth {
  /** False for company discovery (API calls only): never counted as a source finding jobs. */
  jobs_source?: boolean;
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
  /** Auto-fix GitHub issue (backend agent/autofix.py): issue_at = claimed/opened, issue_url once GitHub answered. */
  issue_at?: string | null;
  issue_url?: string | null;
  /** Read from GitHub on every list load (agent/autofix.with_status). A merged fix removes the row. */
  autofix_status?: "sending" | "working" | "pr_open" | "needs_human" | "closed" | "came_back" | "unknown" | null;
  autofix_pr_url?: string | null;
  autofix_agent?: string | null;
}

/** Job-alert email import (backend agent/alerts.py). */
export interface AlertImportResult {
  found: number;
  added: number;
  duplicates: number;
  left_out?: number;
}
export type AlertSite = "linkedin" | "naukri" | "indeed";
export interface AlertSiteState {
  state: "" | "on" | "skip" | "later" | "off";
  at: string | null;
  last: string | null;
  /** Jobs it added in the last 7 days. */
  week: number;
  /** Nothing came for 7 days although it is on. */
  quiet: boolean;
  /** Most of its last jobs were for another role, city or level. */
  wrong: { out: number; of: number } | null;
}
export interface AlertSettings {
  /** Null = this site doesn't take in alert emails (or the account isn't verified yet). */
  address: string | null;
  plan: { roles: string[]; places: string[]; remote: boolean; years: number | null; alerts: Record<AlertSite, { role: string; place: string; remote: boolean }[]> };
  sites: Record<AlertSite, AlertSiteState>;
  /** "working" only once an alert really came through. */
  gmail: { state: "" | "on" | "working" | "skip" | "later" | "off"; at: string | null; last: string | null; confirm: string | null; asked_at: string | null };
  recent: { received_at: string; subject: string; found: number; added: number; confirmation: string | null }[];
}

/** What only the person can say before their job sites are set up (backend profile_setup.py). */
export interface SetupAnswers {
  accounts: AlertSite[];
  open_to_work: "no" | "recruiters" | "everyone";
  hide_from: "yes" | "no" | "left";
  salary: boolean;
  indeed_visible: boolean;
  notice_days?: number | null;
}
export interface SetupState {
  answers: SetupAnswers | null;
  /** "" = not gone through yet, "left" = gone through but something was skipped or not seen there. */
  sites: Record<AlertSite, { state: "" | "done" | "left"; at: string | null; steps: { id: string; title: string; status: "saved" | "right" | "skip" | "unseen" }[] }>;
  company: string;
  notice_days: number | null;
  expected_ctc_lpa: number | null;
  /** Alert emails can come in here, and the person hasn't connected Gmail or said no to it. */
  gmail_left: boolean;
  /** The sites whose job alerts nobody said yes or no to (empty while alert emails can't come in). */
  alerts_left: AlertSite[];
}

/** Coins and payments (backend api.billing_status). */
export interface BillingStatus {
  enabled: boolean;
  interview_prep_enabled?: boolean;
  coins: CoinSummary;
  lots: CoinLot[];
  history: CoinMove[];
  payments: { order_id: string; item: string | null; coins: number | null; amount_paise: number; status: string; created_at: string; paid_at: string | null }[];
  packs: CoinPack[];
  /** Buying a number of sparks of your choice (priced at the packs' rates by the server). */
  custom?: { enabled: boolean; min_inr: number; min_coins: number; max_coins: number };
  signup_coins: number;
  /** Validity in days; 0 = never expire. */
  signup_days: number;
  purchase_days: number;
  refund_hours: number;
  refund_max_use_pct: number;
}

export interface AdminPayments {
  payments: {
    order_id: string;
    payment_id: string | null;
    amount_paise: number;
    coins: number | null;
    paid_at: string | null;
    created_at: string;
    status: string;
    /** null: the account was deleted (its payments are kept for the books) */
    email: string | null;
    user_id: number | null;
    item: string | null;
    /** money given back so far (partial or full refund) */
    refunded_paise?: number | null;
    refunded_at?: string | null;
  }[];
  revenue_month_paise: number;
  paying_users: number;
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
  actions: { kind: string; key?: string; gain: number; title: string; detail: string }[];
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
  id: "greenhouse" | "lever" | "ashby" | "recruitee" | "smartrecruiters" | "workable" | "zoho" | "careers";
  name: string;
  example: string;
  jobs_7d: number;
  /** Companies in the shared catalog on this system (only the first 40 are listed). */
  total: number;
  companies: { slug: string; name: string; url: string }[];
}

/** A company in the shared catalog (backend agent/catalog.py): read every day for all users. */
export interface CatalogCompany {
  id: number;
  name: string;
  system: BoardInfo["id"];
  ident: string;
  url: string;
  active: boolean;
  added_by: number | null;
  created_at: string;
  last_fetched_at: string | null;
  last_jobs: number | null;
  last_india_jobs: number | null;
  last_error: string | null;
}
export interface CatalogResponse {
  companies: CatalogCompany[];
  summary: {
    companies: number;
    india_jobs: number;
    by_system: Record<string, { companies: number; india_jobs: number }>;
    last_sweep: { started_at: string; finished_at: string; companies_read: number; due: number; seconds: number } | null;
  };
  sweeping: boolean;
  /** The checked list of company boards, added a few at a time (backend catalog.add_known). */
  known?: { total: number; left: number; step: number };
  /** Finding more company boards from Google results (backend catalog.discover). */
  discovery?: {
    running: boolean;
    available: boolean;
    last: {
      started_at: string;
      finished_at?: string;
      searches: number;
      found: number;
      checked: number;
      added: string[];
      rejected: number;
    } | null;
  };
}
/** What the shared job pool really holds (backend admin_api._coverage): measured, not estimated. */
export interface SourceCoverage {
  per_source: { source: string; live_week: number; new_today: number }[];
  new_today: number;
  new_today_india_or_remote: number;
  new_today_direct: number;
  new_today_agency: number;
  duplicates_today: number;
  duplicates_week: number;
}
export interface SourcesStatus {
  sources: SourceInfo[];
  boards: BoardInfo[];
  other_7d: number;
}

/** What the extension fills into job application forms (backend agent/apply.py). Sensitive fields don't exist. */
export interface ApplyProfile {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  postal_code: string;
  address_line: string;
  country: string;
  linkedin: string;
  github: string;
  portfolio: string;
  current_company: string;
  current_title: string;
  experience_years: number | "";
  relevant_experience_years: number | "";
  notice_period_days: number | "";
  current_ctc_lpa: number | "";
  current_fixed_lpa: number | "";
  expected_ctc_lpa: number | "";
  relocate: YesNo;
  degree: string;
  college: string;
  graduation_year: number | "";
  /** 1-12: with the year, fills "graduation date" boxes */
  graduation_month: number | "";
  work_authorized: YesNo;
  needs_sponsorship: YesNo;
  office_ok: YesNo;
  shifts_ok: YesNo;
  has_laptop: YesNo;
  bond_ok: YesNo;
  /** Years per skill, for "How many years of React experience?" */
  skill_years: { skill: string; years: number | "" }[];
}

export type YesNo = "" | "yes" | "no";
export type ApplyFieldKey = Exclude<keyof ApplyProfile, "skill_years">;

export interface ApplyProfileResponse {
  profile: ApplyProfile;
  suggested: ApplyProfile;
  suggested_past_companies?: string[];
  saved: boolean;
  missing: ApplyFieldKey[];
  fields: Record<ApplyFieldKey, { label: string; kind: string }>;
  essential: ApplyFieldKey[];
  remember_answers: boolean;
}

/** An answer the user gave on an application form, filled again when the same question comes up. */
export interface SavedAnswer {
  id: number;
  question: string;
  answer: string;
  kind: "text" | "textarea" | "select" | "radio" | "checkbox";
  /** "" = fits any job; else the company it names (used for that company only). */
  company: string;
  uses: number;
  updated_at: string;
}

/** One application form the extension filled for a job: which resume went in, and whether it was submitted. */
export interface ApplicationRecord {
  id: number;
  resume_kind: "tailored" | "master";
  file_name: string;
  page_url: string | null;
  site: string | null;
  /** The application system the form was on: Workday, Greenhouse, LinkedIn Easy Apply, Company careers page... */
  ats: string;
  fields_filled: number;
  resume_attached: boolean;
  cover_letter_attached: boolean;
  has_cover_letter: boolean;
  from_memory: number;
  by_ai: number;
  filled_at: string;
  submitted_at: string | null;
}

export type SeoSeverity = "critical" | "warning" | "recommendation";

export interface SeoIssue {
  code: string;
  severity: SeoSeverity;
  message: string;
  page_id?: number;
  slug?: string;
  page_title?: string;
}

export interface CmsAuditReport {
  page_id: number;
  slug: string;
  title: string;
  counts: { critical: number; warning: number; recommendation: number };
  issues: SeoIssue[];
}

export interface EffectiveSeo {
  title: string;
  description: string;
  canonical_url: string;
  robots: { index: boolean; follow: boolean };
  og_title: string;
  og_description: string;
  og_image: string;
  og_image_alt: string;
  used_fallbacks: {
    title: boolean;
    description: boolean;
    og_image: boolean;
    canonical: boolean;
  };
}

export interface CmsPage {
  id: number;
  slug: string;
  builtin_key: string | null;
  is_builtin: boolean;
  title: string;
  excerpt: string;
  content_html: string;
  status: "draft" | "published";
  is_public: boolean;
  seo_title: string;
  meta_description: string;
  focus_keyword: string;
  canonical_url: string;
  robots_index: boolean;
  robots_follow: boolean;
  og_title: string;
  og_description: string;
  og_image: string;
  og_image_alt: string;
  schema_type: string;
  schema_json: string;
  audit: CmsAuditReport | null;
  effective_seo: EffectiveSeo;
  structured_data: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  slug_changed?: { from: string; to: string } | null;
}

export interface CmsNavItem {
  id: number;
  menu_group: "main" | "tools" | "pages_guide" | "pages_legal";
  parent_id: number | null;
  label: string;
  subtitle: string;
  page_id: number | null;
  external_url: string;
  sort_order: number;
  visible: boolean;
  open_in_new_tab: boolean;
  resolved_href: string;
  broken_target: boolean;
  page_slug?: string | null;
  page_status?: string | null;
  page_title?: string | null;
  updated_at: string;
}

export interface SeoRedirect {
  id: number;
  source_path: string;
  destination_url: string;
  status_code: 301 | 302;
  enabled: boolean;
  hits: number;
  note: string;
  chain_target: string | null;
  created_at: string;
  updated_at: string;
  last_hit_at: string | null;
}

export interface SeoGlobalConfig {
  brand_name: string;
  canonical_domain: string;
  resolved_base_url: string;
  default_title: string;
  default_description: string;
  default_og_image: string;
  default_og_image_alt: string;
  default_language: string;
  default_index: boolean;
  default_follow: boolean;
  sitemap_enabled: boolean;
  robots_custom_rules: string;
  org_logo_url: string;
  org_social_urls: string[];
  org_alternate_names: string[];
  org_founding_date: string;
  org_founder_name: string;
  org_area_served: string;
  org_languages: string[];
  authors: CmsAuthor[];
  /** Organization + WebSite JSON-LD exactly as served (admin responses only). */
  organization_graph?: Record<string, unknown>[];
  google_verification: string;
  bing_verification: string;
  indexnow_key?: string;
  ga4_measurement_id: string;
  ga4_property_id: string;
  gtm_container_id: string;
  clarity_project_id: string;
  cookie_consent_required: boolean;
  ga4_respect_consent: boolean;
  operator_name: string;
  contact_email: string;
  operator_address: string;
  operator_phone: string;
  integrations: {
    search_console_connected: boolean;
    search_console_api_connected: boolean;
    ga4_connected: boolean;
    ga4_data_api_connected: boolean;
    gtm_connected: boolean;
    clarity_connected: boolean;
    pagespeed_api_configured: boolean;
  };
}

export interface PageSpeedStrategyReport {
  strategy: "mobile" | "desktop";
  final_url: string;
  scores: {
    performance: number | null;
    accessibility: number | null;
    best_practices: number | null;
    seo: number | null;
  };
  vitals: Record<
    "lcp" | "cls" | "inp" | "fcp" | "ttfb",
    { label: string; display: string; score: number | null } | null
  >;
  opportunities: { id: string; title: string; display: string; savings_ms: number }[];
}

export interface PageSpeedAnalysisResult {
  url: string;
  api_key_used: boolean;
  reports: {
    mobile?: PageSpeedStrategyReport;
    desktop?: PageSpeedStrategyReport;
  };
}

export interface Ga4ReportResult {
  connected: boolean;
  reason?: string;
  measurement_id_configured?: boolean;
  property_id_configured?: boolean;
  service_account_configured?: boolean;
  days?: number;
  property_id?: string;
  summary?: {
    visitors: number;
    sessions: number;
    page_views: number;
    conversions: number;
  };
  traffic_sources?: { sessionDefaultChannelGroup: string; sessions: number; totalUsers: number }[];
  top_landing_pages?: { landingPagePlusQueryString: string; sessions: number; screenPageViews: number }[];
  devices?: { deviceCategory: string; sessions: number }[];
  geography?: { country: string; totalUsers: number; sessions: number }[];
  conversion_events?: { eventName: string; eventCount: number }[];
}

export interface SearchConsoleStatusResult {
  connected: boolean;
  verification_meta_set: boolean;
  sitemap_url: string | null;
  sitemaps: Array<{ path?: string; lastSubmitted?: string; isPending?: boolean; warnings?: string; errors?: string }>;
  reason?: string;
}

export interface SeoDashboardPageRef {
  id: number;
  slug: string;
  title: string;
  status: string;
  broken?: string[];
}

export interface SeoDashboardData {
  stats: {
    total_public_pages: number;
    published_pages: number;
    draft_pages: number;
    indexable_pages: number;
    noindex_pages: number;
    sitemap_urls: number;
    missing_seo_titles: number;
    missing_meta_descriptions: number;
    duplicate_seo_titles: number;
    duplicate_descriptions: number;
    missing_canonical_urls: number;
    missing_h1_pages: number;
    broken_internal_link_pages: number;
    redirects_total: number;
    redirects_enabled: number;
    redirects_hits: number;
  };
  lists: {
    missing_title: SeoDashboardPageRef[];
    missing_description: SeoDashboardPageRef[];
    duplicate_titles: SeoDashboardPageRef[][];
    duplicate_descriptions: SeoDashboardPageRef[][];
    missing_canonical: SeoDashboardPageRef[];
    missing_h1: SeoDashboardPageRef[];
    broken_links: SeoDashboardPageRef[];
  };
  integrations: SeoGlobalConfig["integrations"];
}

export interface SeoAuditRunResult {
  ran_at: string;
  totals: { critical: number; warning: number; recommendation: number };
  issues: SeoIssue[];
  pages: CmsAuditReport[];
}

export interface SitemapPreviewData {
  entries: {
    url: string;
    lastModified: string;
    changeFrequency: string;
    priority: number;
    slug: string;
    title: string;
  }[];
  robots: {
    base_url: string;
    sitemap_url: string | null;
    allow: string[];
    disallow: string[];
    custom_rules: string;
  };
}

export interface CmsPostFaq {
  question: string;
  answer: string;
}

export interface CmsPostSeoCheck {
  word_count: number;
  h2_count: number;
  image_count: number;
  has_video: boolean;
  internal_link_count: number;
  issues: Array<{
    code: string;
    severity: "critical" | "warning" | "recommendation";
    message: string;
  }>;
}

/** A blog author (Admin → SEO → Global). The first one is the default byline. */
export interface CmsAuthor {
  slug: string;
  name: string;
  job_title: string;
  bio: string;
  photo_url: string;
  same_as: string[];
  knows_about: string[];
  /** Absolute profile URL (/authors/<slug>); present on public responses. */
  url?: string;
}

export interface CmsPost {
  id: number;
  slug: string;
  post_type: "blog" | "news";
  category: string;
  tags: string[];
  title: string;
  excerpt: string;
  content_html: string;
  cover_image: string;
  cover_image_alt: string;
  author_name: string;
  /** The configured author behind the byline, when one matches (links to /authors/<slug>). */
  author?: CmsAuthor | null;
  reading_time_min: number;
  featured: boolean;
  status: "draft" | "published";
  seo_title: string;
  meta_description: string;
  focus_keyword: string;
  canonical_url: string;
  robots_index: boolean;
  robots_follow: boolean;
  og_title: string;
  og_description: string;
  og_image: string;
  og_image_alt: string;
  faqs: CmsPostFaq[];
  schema_type: "BlogPosting" | "NewsArticle";
  created_at: string;
  updated_at: string;
  published_at: string | null;
  /** Last real change to title/body/excerpt/FAQ after publishing (null if never edited since). */
  content_updated_at?: string | null;
  effective_seo: EffectiveSeo & { public_path: string };
  structured_data: Record<string, unknown>[];
  seo_check: CmsPostSeoCheck;
  slug_changed?: { from: string; to: string };
}

export interface CmsMediaItem {
  id: number;
  filename: string;
  mime_type: string;
  size_bytes: number;
  alt_text: string;
  url: string;
  created_at: string;
}

export interface BlogAiTopic {
  title: string;
  slug: string;
  post_type: "blog" | "news";
  category: string;
  focus_keyword: string;
  secondary_keywords: string[];
  angle: string;
  search_intent: string;
}

export interface BlogExtractSeoResult {
  title: string;
  slug: string;
  excerpt: string;
  seo_title: string;
  meta_description: string;
  reading_time_min: number;
  word_count: number;
  faqs: CmsPostFaq[];
  schema_type: "BlogPosting" | "NewsArticle";
}

/** A job a user added by hand, waiting for (or after) admin review. */
export interface AdminJobRequest {
  id: number;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  posted: string;
  status: "pending" | "approved" | "rejected";
  reason: string;
  created_at: string;
  reviewed_at: string | null;
  curated_id: number | null;
  user_email: string;
  user_name: string;
  /** Other pending requests for the same job (same link, or same title and company). */
  same_pending: number;
}

/** Claude's real daily cost (Anthropic Usage and Cost API) next to our own figure (admin). */
export interface ClaudeBill {
  connected: boolean;
  error?: string | null;
  fetched_at?: string;
  days_requested?: number;
  days?: { date: string; real_usd: number; ours_usd: number }[];
  real_total_usd?: number;
  ours_total_usd?: number;
  compared_real_usd?: number;
  compared_ours_usd?: number;
  factor?: number | null;
  usd_to_inr: number;
}

/** Admin: autofill per application system (Workday, Greenhouse, LinkedIn Easy Apply...). */
export interface AutofillStatRow {
  ats: string;
  forms: number;
  filled: number;
  left: number;
  from_memory: number;
  by_ai: number;
  resume: number;
  submitted: number;
  nothing: number;
  fill_rate: number | null;
  resume_rate: number;
  submit_rate: number;
}
export interface AutofillStats {
  days: number;
  forms: number;
  fill_rate: number | null;
  items: AutofillStatRow[];
}

/** Titles for the Portals searches: AI titles for this profile, and the user's own switches. */
export interface SearchTitles {
  ai: string[] | null;
  ai_for: string;
  ai_at: string;
  removed: string[];
  added: string[];
  /** the profile changed since the AI titles were made (or there are none yet) */
  stale: boolean;
  /** titles switched off just now: the user keeps skipping their jobs */
  auto_off?: string[];
}

/** Per job site: jobs the user saved from it, and what their searches there showed (the extension's match %). */
export interface PortalUsage {
  host: string;
  saved: number;
  applied: number;
  avg_score: number | null;
  titles: string[];
  searches?: number;
  results_match?: number | null;
  results_good?: number;
  results_cards?: number;
}

/* ------------------------------------------------------------------ Public job-market pages (/jobs-in/...) */
export interface JobMarketRef {
  slug: string;
  name: string;
}

export interface JobMarketSummary {
  city: JobMarketRef;
  role: JobMarketRef;
  openings: number;
  companies: number;
  /** Enough openings and companies to be worth a search engine's time (else noindex, out of the sitemap). */
  indexable: boolean;
}

export interface JobMarketPage extends JobMarketSummary {
  levels: { fresher: number; mid: number; senior: number; unknown: number };
  skills: { skill: string; pct: number; category: string }[];
  skills_sample: number;
  top_companies: { name: string; openings: number }[];
  latest: { title: string; company: string; location: string; url: string; first_seen: string | null; level: string }[];
  updated_at: string;
  window_days: number;
  same_role_other_cities: JobMarketSummary[];
  same_city_other_roles: JobMarketSummary[];
}

export interface JobMarketCity {
  city: JobMarketRef;
  roles: JobMarketSummary[];
  indexable: boolean;
  updated_at: string;
  other_cities: JobMarketRef[];
}

export interface JobMarketIndex {
  cities: (JobMarketRef & { roles: JobMarketSummary[]; indexable: boolean })[];
  updated_at: string;
  rules: { window_days: number; index_min_jobs: number; index_min_companies: number };
}

/* ------------------------------------------------------------------ Free tool pages (agent/routes_tools.py) */
/** A visitor without an account gets the headline numbers; `next_step` says what unlocks the rest. */
export interface ToolLock {
  locked: true;
  next_step: "signup" | "verify_email" | string;
  /** The resume text the server read (the visitor's own input), kept in the browser for after sign-up. */
  resume_text?: string;
}

export type KeywordSkill = { skill: string; mentions: number; category: string };
export type KeywordCheck =
  | (ToolLock & { match_pct: number; matched_count: number; missing_count: number; jd_years: [number, number] | null })
  | {
      locked: false;
      match_pct: number;
      matched: KeywordSkill[];
      missing: KeywordSkill[];
      jd_years: [number, number] | null;
      resume_years: number | null;
      extra_skills: string[];
    };

export type ScamLevel = "high" | "medium" | "low";
export type FakeJobCheck =
  | (ToolLock & { level: ScamLevel; verdict: string; counts: { scam: number; ghost: number; caution: number } })
  | {
      locked: false;
      level: ScamLevel;
      verdict: string;
      counts: { scam: number; ghost: number; caution: number };
      flags: { scam: string[]; ghost: string[]; caution: string[] };
    };

export type AtsCheck =
  | (ToolLock & { score: number; passed: number; total: number })
  | {
      locked: false;
      score: number;
      passed: number;
      total: number;
      items: { id: string; ok: boolean; text: string; fix: string }[];
      examples: { weak: string[]; no_numbers: string[] };
    };

/** /resume-bullet-checker (agent/bullet_check.py). Without an account: the score, issue counts and the weakest bullet. */
export type BulletItem = { id: string; ok: boolean; text: string; fix: string };
export type BulletResult = { text: string; score: number; items: BulletItem[] };
type BulletSummary = { score: number; count: number; counts: Record<string, number>; repeated: string[] };
export type BulletCheck =
  | (ToolLock & BulletSummary & { weakest: BulletResult; bullets_text?: string })
  | (BulletSummary & { locked: false; bullets: BulletResult[] });

/** /resume-length-checker (agent/length_check.py). */
export type LengthBand = { label: string; min: number; max: number; pages: number };
type LengthSummary = {
  words: number;
  est_pages: number;
  pdf_pages: number | null;
  level: "fresher" | "mid" | "senior";
  band: LengthBand;
  verdict: "short" | "good" | "long";
};
export type LengthCheck =
  | (ToolLock & LengthSummary & { fix_count: number })
  | (LengthSummary & {
      locked: false;
      sections: { name: string; words: number }[];
      summary_words: number | null;
      long_bullets: string[];
      long_bullet_count: number;
      paragraph_count: number;
      fixes: string[];
    });

export type ProfilePlatform = "linkedin" | "naukri";
type ProfileRoleRef = { slug: string; name: string };
export type ProfileCheck =
  | (ToolLock & {
      platform: ProfilePlatform;
      score: number;
      passed: number;
      total: number;
      role: { role: ProfileRoleRef; have: number; missing: number; sample: number } | null;
    })
  | {
      locked: false;
      platform: ProfilePlatform;
      score: number;
      passed: number;
      total: number;
      items: { id: string; ok: boolean; text: string; fix: string }[];
      role: {
        role: ProfileRoleRef;
        have: number;
        missing: number;
        sample: number;
        window_days: number;
        skills: { skill: string; pct: number; category: string; have: boolean }[];
      } | null;
    };

/** The public /resume-score teaser for visitors without an account. */
export type PublicScoreLocked = ToolLock & {
  total: number;
  band: "fresher" | "mid" | "senior";
  years: number | null;
  role: string;
  market: { n: number; enough: boolean };
  fixes: number;
};

/** User feedback (backend agent/feedback.py). */
export type FeedbackReason = "offer" | "interview" | "tailored" | "manual";
export interface FeedbackPrompt {
  ask: boolean;
  reason: FeedbackReason | null;
  /** "Priya S.": what the review would be signed with unless they change it */
  name: string;
}
export interface FeedbackInput {
  rating: number;
  body: string;
  public_ok: boolean;
  display_name: string;
  role_label: string;
  reason: FeedbackReason;
}
export interface MyFeedback {
  id: number;
  rating: number;
  body: string;
  public_ok: boolean;
  display_name: string;
  role_label: string;
  status: "new" | "approved" | "hidden";
  created_at: string;
}
export interface AdminFeedback extends MyFeedback {
  email: string;
  reason: string;
  reviewed_at: string | null;
}
export interface AdminFeedbackList {
  items: AdminFeedback[];
  count: number;
  average: number | null;
  by_star: Record<string, number>;
}
export interface Testimonial {
  name: string;
  role: string;
  rating: number;
  text: string;
  month: string;
}

/** The daily job search for the signed-in user (GET /api/daily). */
export interface DailyStatus {
  /** Really running: switched on, set up, and the site's daily search is on. */
  on: boolean;
  /** The user's own switch. */
  chosen: boolean;
  admin_on: boolean;
  ready: boolean;
  steps: { search: boolean; verified: boolean; email: boolean };
  /** Hour (India time) the list arrives by. */
  hour: number;
  custom_hour: boolean;
  default_hour: number;
  hours: number[];
  email_digest: boolean;
  next_at: string | null;
  /** Switched on after today's slot: today's search starts in a minute or two. */
  soon: boolean;
  last: {
    date: string;
    status: "queued" | "running" | "done" | "skipped" | "failed";
    reason: string | null;
    new_jobs: number;
    emailed: boolean;
    started_at: string | null;
    finished_at: string | null;
  } | null;
}

/** What "Start" goes through, best match first (GET /api/jobs/start-list): only jobs that can still be applied to. */
export interface StartJob {
  id: number;
  title: string;
  company: string;
  location: string | null;
  url: string;
  score: number | null;
  skills: string[];
  skill_count: number;
  /** Which of the user's roles it is; null = none of them by its title. */
  role: string | null;
  /** The site whose alert email brought it ("LinkedIn"), else "". */
  from?: string;
}
export interface StartList {
  jobs: StartJob[];
  roles: { role: string; count: number }[];
}

export interface DailyJob {
  id: number;
  title: string;
  company: string;
  location: string | null;
  status: JobStatus;
  score: number | null;
  skills: string[];
  skill_count: number;
}

/** The bell (backend notify.py): newest notices for one side (user or admin) and the unread count. */
export interface AppNotification {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string;
  created_at: string;
  read_at: string | null;
}
export interface NotificationList {
  items: AppNotification[];
  unread: number;
  off: string[];
  kinds: Record<string, string>;
}

/** GET /api/referral (agent/referral.py). Off: only enabled/coins/max_month. */
export interface Referral {
  enabled: boolean;
  /** sparks each of them gets */
  coins: number;
  /** most invite bonuses a month, 0 = no limit */
  max_month: number;
  code?: string;
  link?: string;
  /** friends who signed up with the link */
  joined?: number;
  /** of those, verified (bonus given) */
  verified?: number;
  /** sparks this user earned from invites */
  earned?: number;
}

export interface DirectEmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  button_label: string;
  button_path: string;
  respect_consent: boolean;
  updated_at?: string;
}

export interface DirectEmailTemplatesResponse {
  templates: DirectEmailTemplate[];
  merge_tags: { key: string; label: string }[];
  email_configured: boolean;
}

export interface DirectEmailPreview {
  subject: string;
  html: string;
  vars: Record<string, string>;
}

/** Admin -> Auto emails (backend agent/auto_emails.py). */
export interface AutoEmailDraft {
  name: string;
  conditions: { key: string; value?: number | null }[];
  after_days: number;
  new_only: boolean;
  subject: string;
  body: string;
  button_label: string;
  button_path: string;
  reasons: string[];
}

export interface AutoEmailRule extends AutoEmailDraft {
  id: number;
  enabled: boolean;
  sent: number;
  /** Got the email and no longer fit its conditions (added the resume, came back...). */
  moved_on: number;
  answers: [string, number][];
  notes: { user_id: number; name: string; reason: string; note: string }[];
}

export interface AutoEmailList {
  rules: AutoEmailRule[];
  email_configured: boolean;
  consent_text: string;
  agreed: number;
  people: number;
  conditions: { key: string; label: string; unit: string | null }[];
  pages: { path: string; label: string }[];
  limits: { week: number; from_hour: number; to_hour: number };
}

export interface StuckUsers {
  stages: { key: string; label: string; count: number }[];
  users: { id: number; name: string; email: string; created_at: string; last_seen_at: string; emails_ok: boolean }[];
}

/** Admin -> Users -> Activity (backend agent/activity.py). Minutes = active time (screen in front, used in the last
 *  minute); a visit ends after 30 minutes without activity. Admins are left out of the totals. */
export interface AdminActivity {
  days: number;
  people: number;
  visits: number;
  minutes: number;
  extension_minutes: number;
  today: number;
  week: number;
  minutes_per_person: number;
  visits_per_person: number;
  people_list: { id: number; name: string; email: string; visits: number; minutes: number; actions: number; days: number; last_at: string | null }[];
  top_pages: { client: string; page: string; n: number; people: number }[];
  top_actions: { client: string; page: string; label: string; n: number; people: number; failed: number }[];
  funnel: { key: string; label: string; n: number; pct: number }[];
  /** errors, failed actions, "Cancel" at a spark price, closed payment window...: most people first */
  walls: { label: string; n: number; people: number }[];
}

export interface AdminUserActivity {
  visits: number;
  minutes: number;
  days_active: number;
  visits_30: number;
  minutes_30: number;
  extension_minutes: number;
  first_at: string | null;
  last_at: string | null;
  sessions: { client: string; started_at: string; last_at: string; minutes: number; views: number; actions: number }[];
  timeline: { client: string; at: string; kind: string; label: string; page: string; failed: boolean; detail: string }[];
}

/** GET /api/dashboard (backend agent/dashboard.py): the dashboard's job cards. Counts are exact (SQL, no cap);
 *  lists are each card's top jobs with scams left out. `keyword` = jobs with no AI score yet, most of the user's
 *  skills first: the first match shown before anything is scored. */
export interface DashboardContinueItem {
  id: number;
  title: string;
  company: string;
  kind: "stale_score" | "tailored_draft" | "saved_unscored" | "saved_ready";
  label: string;
  at: string;
  href: string;
  cta: string;
}

export interface DashboardActivityItem {
  text: string;
  at: string;
  tone: "accent" | "success" | "deep" | "danger" | "muted";
}

export interface ExpiringSparkLot {
  coins: number;
  expires_at: string;
  kind: string;
}

export interface PublicJobsPreview {
  roles: { slug: string; name: string; openings: number }[];
  cities: { slug: string; name: string; distance_km: number | null; openings: number }[];
  selected: {
    role: string;
    role_name: string;
    city: string;
    city_name: string;
    detected_city: string | null;
    detected_slug: string | null;
    widened: boolean;
    widened_label: string;
  };
  total: number;
  companies: number;
  skills: string[];
  jobs: {
    title: string;
    company: string;
    location: string;
    city_slug: string;
    city_name: string;
    distance_km: number | null;
    nearby: boolean;
    remote: boolean;
    level: string;
    first_seen: string | null;
  }[];
  more_count: number;
  updated_at: string | null;
}

/** Jobs that reached each stage (all time), and how many were sent in each of the last weeks (from Monday). */
export interface DashboardApplications {
  applied: number;
  replied: number;
  interview: number;
  offer: number;
  weeks: { start: string; count: number }[];
}

export interface DashboardCards {
  threshold: number;
  counts: {
    total: number;
    reviewable: number;
    unscored: number;
    matched: number;
    saved: number;
    skipped: number;
    interviews: number;
    acted: number;
    since_new: number;
  };
  today: { count: number; new: number; scams: number };
  /** Missing from an older server. */
  applications?: DashboardApplications;
  best: Job[];
  keyword: Job[];
  /** One list, best to weakest: good scores, not scored yet, weak scores. Missing from an older server. */
  ranked?: Job[];
  saved: Job[];
  interview: Job | null;
  last_tailored: Job | null;
  last_scam: Job | null;
  continue_items?: DashboardContinueItem[];
  recent_activity?: DashboardActivityItem[];
  /** `today`: the run was today (else its jobs aren't labelled "Today"). Only new/saved, no scams. */
  daily_jobs?: { date: string | null; jobs: DailyJob[]; today?: boolean };
  daily_status?: DailyStatus;
  expiring_sparks?: ExpiringSparkLot[];
}
