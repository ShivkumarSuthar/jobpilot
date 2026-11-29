import type {
  AdminOverview,
  AdminPayments,
  AdminRevenue,
  AdminUserDetail,
  AdminUsersPage,
  Announcement,
  AuditRow,
  CoinConfig,
  SourcesStatus,
  AlertImportResult,
  AlertSettings,
  BillingStatus,
  AdminUser,
  AppConfig,
  AppErrorRow,
  FollowUp,
  Funnel,
  Job,
  MarketScore,
  JobReportRow,
  LiveCheck,
  JobStatus,
  PeopleResponse,
  PlatformKeyName,
  PlatformKeyStatus,
  PlatformSettings,
  PostedJob,
  ReportReason,
  ResumeCheckResult,
  SocialPosts,
  SourceHealth,
  SourceQuota,
  RunState,
  Stats,
  HrEmail,
  InterviewPrepPack,
  InterviewPrompts,
  MockStepResponse,
  ResumeAiReview,
  TailoredResume,
  User,
  WarmResponse,
} from "./types";

/** Fired (with the message as detail) when the backend says there are not enough coins (HTTP 402). */
export const UPGRADE_EVENT = "applyalter:upgrade";
/** Fired after anything that may change the coin balance (an AI action, a purchase): the balance in the nav refreshes. */
export const COINS_EVENT = "applyalter:coins";
/** Requests that may spend coins: every POST/PUT under /jobs/, plus resume review and social posts. */
const SPENDS = /^\/(jobs\/|resume\/review|social\/post)/;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function goToLogin() {
  if (typeof window === "undefined") return;
  const here = window.location.pathname + window.location.search;
  if (!here.startsWith("/login") && !here.startsWith("/signup")) {
    window.location.href = `/login?next=${encodeURIComponent(here)}`;
  }
}

async function request<T>(path: string, init?: RequestInit, opts: { redirectOn401?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: "same-origin",
      headers:
        init?.body instanceof FormData
          ? init.headers
          : { "Content-Type": "application/json", ...init?.headers },
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Could not reach ApplyAlter. Check your internet connection and try again.", 0);
  }
  if (res.status === 401 && opts.redirectOn401 !== false) {
    goToLogin();
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail)) message = body.detail[0]?.msg ?? message;
    } catch {
      /* non-JSON error body */
    }
    // 402 = not enough coins for this AI action: offer coin packs (components/UpgradeModal).
    if (res.status === 402 && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: message }));
    }
    throw new ApiError(message, res.status);
  }
  const method = (init?.method || "GET").toUpperCase();
  if (method !== "GET" && SPENDS.test(path) && typeof window !== "undefined") {
    window.setTimeout(() => window.dispatchEvent(new Event(COINS_EVENT)), 0);
  }
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  // auth
  signup: (name: string, email: string, password: string) =>
    request<User>("/auth/signup", json("POST", { name, email, password }), { redirectOn401: false }),
  login: (email: string, password: string) =>
    request<User>("/auth/login", json("POST", { email, password }), { redirectOn401: false }),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  me: () => request<User>("/auth/me"),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>("/auth/forgot", json("POST", { email }), { redirectOn401: false }),
  resetPassword: (token: string, password: string) =>
    request<User>("/auth/reset", json("POST", { token, password }), { redirectOn401: false }),
  verifyEmail: (token: string) =>
    request<{ ok: boolean; email: string }>("/auth/verify", json("POST", { token }), { redirectOn401: false }),
  resendVerification: () => request<{ ok: boolean; message: string }>("/auth/resend-verification", { method: "POST" }),

  // dashboard + jobs
  stats: () => request<Stats>("/stats"),
  jobs: (params: { status?: JobStatus; minScore?: number } = {}) => {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.minScore !== undefined) q.set("min_score", String(params.minScore));
    const qs = q.toString();
    return request<Job[]>(`/jobs${qs ? `?${qs}` : ""}`);
  },
  job: (id: number) => request<Job>(`/jobs/${id}`),
  scoreJob: (id: number) => request<Job>(`/jobs/${id}/score`, { method: "POST" }),
  checkOpen: (id: number, force = false) =>
    request<LiveCheck>(`/jobs/${id}/check-open${force ? "?force=true" : ""}`, { method: "POST" }),
  setStatus: (id: number, status: JobStatus, note = "") => request<Job>(`/jobs/${id}`, json("PATCH", { status, note })),
  setReplied: (id: number, replied: boolean) => request<Job>(`/jobs/${id}/replied`, json("POST", { replied })),
  funnel: (days = 0) => request<Funnel>(`/stats/funnel?days=${days}`),
  followups: () => request<FollowUp[]>("/followups"),
  resumeCheck: () => request<ResumeCheckResult>("/resume/check"),
  resumeReview: () => request<{ review: ResumeAiReview; cost_summary: string }>("/resume/review", { method: "POST" }),
  marketScore: () => request<MarketScore>("/resume/market-score"),
  publicResumeScore: (form: FormData) =>
    request<MarketScore>("/public/resume-score", { method: "POST", body: form }, { redirectOn401: false }),
  socialPost: () => request<SocialPosts>("/social/post"),
  generateSocialPost: () => request<{ linkedin: string; x: string; cost_summary: string }>("/social/post", { method: "POST" }),
  billing: () => request<BillingStatus>("/billing"),
  announcement: () => request<{ announcement: Announcement | null }>("/announcement"),
  sourcesStatus: () => request<SourcesStatus>("/sources/status"),
  billingOrder: (item: string) =>
    request<{
      order_id: string;
      amount: number;
      currency: string;
      key_id: string;
      item: string;
      coins: number;
      label: string;
      name: string;
      email: string;
    }>("/billing/order", json("POST", { item })),
  billingVerify: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) =>
    request<BillingStatus>("/billing/verify", json("POST", r)),
  alertSettings: () => request<AlertSettings>("/alerts"),
  importAlert: (html: string, text: string) => request<AlertImportResult>("/alerts/import", json("POST", { html, text })),
  uploadAlert: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<AlertImportResult>("/alerts/upload", { method: "POST", body: fd });
  },
  lookupJob: (url: string) =>
    request<{ title: string; company: string; location: string; description: string; posted: string; remote: boolean }>(
      "/jobs/lookup",
      json("POST", { url }),
    ),
  addJob: (body: { url: string; title: string; company: string; location: string; description: string; posted: string }) =>
    request<{ job: Job; duplicate: boolean; scored: boolean; note: string }>("/jobs/manual", json("POST", body)),
  followupSent: (id: number) => request<Job>(`/jobs/${id}/followup`, { method: "POST" }),
  people: (id: number) => request<PeopleResponse>(`/jobs/${id}/people`),
  findPeople: (id: number) => request<PeopleResponse>(`/jobs/${id}/people`, { method: "POST" }),
  warm: (id: number) => request<WarmResponse>(`/jobs/${id}/warm`),
  findWarm: (id: number) => request<WarmResponse>(`/jobs/${id}/warm`, { method: "POST" }),
  suggestColleges: () => request<{ colleges: string[] }>("/profile/suggest-colleges"),
  linkedinNote: (id: number, name = "", headline = "") =>
    request<{ note: string; cost_summary: string }>(`/jobs/${id}/linkedin-note`, json("POST", { name, headline })),
  interviewPrompts: (id: number, round: "mixed" | "technical" | "hr", questions: number) =>
    request<InterviewPrompts>(`/jobs/${id}/interview-prompts?round=${round}&questions=${questions}`),
  createInterviewPrep: (id: number) =>
    request<{ prep: InterviewPrepPack; cost_summary: string }>(`/jobs/${id}/interview-prep`, { method: "POST" }),
  mockInterviewStep: (
    id: number,
    body: {
      round: "mixed" | "technical" | "hr";
      total_questions: number;
      history: { question: string; answer: string }[];
      action: "start" | "answer" | "skip" | "finish";
      user_answer?: string;
      session_id?: string | null;
    },
  ) => request<MockStepResponse>(`/jobs/${id}/mock-interview`, json("POST", body)),
  deleteAccount: (password: string) => request<{ ok: boolean }>("/account/delete", json("POST", { password })),
  updateProfile: (name: string) => request<User>("/account/profile", json("PATCH", { name })),
  changePassword: (current_password: string, new_password: string) =>
    request<User>("/account/password", json("POST", { current_password, new_password })),
  legalInfo: () =>
    request<{
      operator_name: string;
      contact_email: string;
      operator_address?: string;
      operator_phone?: string;
      billing?: {
        enabled: boolean;
        packs: { code: string; name: string; price_inr: number; coins: number }[];
        rates: Record<string, number>;
        labels: Record<string, string>;
        signup_coins: number;
        signup_days: number;
        purchase_days: number;
        refund_hours: number;
        refund_max_use_pct: number;
      };
    }>("/public/legal"),
  reportJob: (id: number, reason: ReportReason | null) => request<Job>(`/jobs/${id}/report`, json("POST", { reason })),

  createJobResume: (id: number) =>
    request<{ tailored_resume: TailoredResume; cost_usd: number; cost_summary: string }>(`/jobs/${id}/resume`, {
      method: "POST",
    }),
  saveJobResume: (id: number, resume: TailoredResume) =>
    request<{ tailored_resume: TailoredResume }>(`/jobs/${id}/resume`, json("PUT", resume)),
  createCoverLetter: (id: number) =>
    request<{ cover_letter: string; cost_summary: string }>(`/jobs/${id}/cover-letter`, { method: "POST" }),
  saveCoverLetter: (id: number, text: string) =>
    request<{ cover_letter: string }>(`/jobs/${id}/cover-letter`, json("PUT", { text })),
  createHrEmail: (id: number) =>
    request<{ hr_email: HrEmail; cost_summary: string }>(`/jobs/${id}/email`, { method: "POST" }),
  saveHrEmail: (id: number, email: HrEmail) => request<{ hr_email: HrEmail }>(`/jobs/${id}/email`, json("PUT", email)),

  builtinCompanies: () => request<{ count: number; companies: string[] }>("/sources/companies"),

  // agent runs
  startRun: (useAi: boolean) => request<RunState>("/run", json("POST", { use_ai: useAi })),
  runStatus: () => request<RunState>("/run"),

  // settings
  config: () => request<AppConfig>("/config"),
  saveConfig: (cfg: AppConfig) => request<AppConfig>("/config", json("PUT", cfg)),
  resume: () => request<{ name: string | null; characters: number; preview: string; text?: string }>("/resume"),
  saveResumeText: (text: string, name = "") =>
    request<{
      saved_as: string;
      characters: number;
      preview: string;
      text: string;
      personalized: { role: string | null; skills: string[]; keywords: string[]; experience_years: number | null } | null;
    }>("/resume", json("PUT", { text, name })),
  uploadResume: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{
      saved_as: string;
      characters: number;
      preview: string;
      /** Set when the upload filled role, skills and experience into settings the user hadn't saved yet. */
      personalized: { role: string | null; skills: string[]; keywords: string[]; experience_years: number | null } | null;
    }>("/resume", {
      method: "POST",
      body: form,
    });
  },

  // admin
  admin: {
    overview: () => request<AdminOverview>("/admin/overview"),
    users: (p: { q?: string; plan?: string; status?: string; limit?: number; offset?: number } = {}) => {
      const qs = new URLSearchParams(
        Object.entries(p).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]),
      ).toString();
      return request<AdminUsersPage>(`/admin/users${qs ? `?${qs}` : ""}`);
    },
    user: (id: number) => request<AdminUserDetail>(`/admin/users/${id}`),
    verifyUser: (id: number) => request<AdminUser>(`/admin/users/${id}/verify`, { method: "POST" }),
    resendVerification: (id: number) =>
      request<{ ok: boolean; email_configured: boolean }>(`/admin/users/${id}/resend-verification`, { method: "POST" }),
    sendReset: (id: number) =>
      request<{ ok: boolean; email_configured: boolean }>(`/admin/users/${id}/reset-password`, { method: "POST" }),
    deleteUser: (id: number, confirm_email: string) =>
      request<{ ok: boolean }>(`/admin/users/${id}`, json("DELETE", { confirm_email })),
    markRefunded: (orderId: string) =>
      request<{ ok: boolean }>(`/admin/payments/${encodeURIComponent(orderId)}/refunded`, { method: "POST" }),
    revenue: (days = 30) => request<AdminRevenue>(`/admin/revenue?days=${days}`),
    grantCoins: (id: number, coins: number, days: number, note: string) =>
      request<{ ok: boolean; balance: number }>(`/admin/users/${id}/coins`, json("POST", { coins, days, note })),
    coins: () => request<CoinConfig>("/admin/coins"),
    saveCoins: (patch: {
      rates?: Record<string, number>;
      packs?: Record<string, { price_inr?: number; coins?: number }>;
      signup_coins?: number;
      signup_days?: number;
      purchase_days?: number;
    }) => request<CoinConfig>("/admin/coins", json("PUT", patch)),
    audit: (limit = 100) => request<AuditRow[]>(`/admin/audit?limit=${limit}`),
    announce: (body: {
      text: string;
      link: string;
      days: number;
      banner: boolean;
      email: boolean;
      subject: string;
      audience: "all" | "free" | "paid";
    }) => request<{ ok: boolean; banner: boolean; emails: number; email_configured: boolean }>("/admin/announce", json("POST", body)),
    clearAnnouncement: () => request<{ ok: boolean }>("/admin/announce", { method: "DELETE" }),
    testEmail: () => request<{ ok: boolean; to: string }>("/admin/email/test", { method: "POST" }),
    updateUser: (
      id: number,
      patch: Partial<Pick<AdminUser, "role" | "disabled">>,
    ) => request<AdminUser>(`/admin/users/${id}`, json("PATCH", patch)),
    settings: () => request<PlatformSettings>("/admin/settings"),
    saveSettings: (patch: Partial<PlatformSettings>) => request<PlatformSettings>("/admin/settings", json("PUT", patch)),
    keys: () => request<PlatformKeyStatus>("/admin/keys"),
    reports: () => request<JobReportRow[]>("/admin/reports"),
    sources: () => request<{ sources: SourceHealth[]; quotas: SourceQuota[] }>("/admin/sources"),
    postJob: (body: {
      url: string;
      title: string;
      company: string;
      location: string;
      description: string;
      posted: string;
      audience: "match" | "all";
    }) => request<{ id: number; users: number; delivered: number }>("/admin/jobs", json("POST", body)),
    postedJobs: () => request<PostedJob[]>("/admin/jobs"),
    errors: () => request<AppErrorRow[]>("/admin/errors"),
    payments: (status = "") => request<AdminPayments>(`/admin/payments${status ? `?status=${status}` : ""}`),
    resolveError: (fp: string) => request<{ ok: boolean }>(`/admin/errors/${fp}`, { method: "DELETE" }),
    removePostedJob: (id: number) => request<{ removed_from_lists: number }>(`/admin/jobs/${id}`, { method: "DELETE" }),
    runDailyNow: () => request<{ ok: boolean }>("/admin/auto-run", { method: "POST" }),
    saveKeys: (body: Partial<Record<PlatformKeyName, string>>) =>
      request<PlatformKeyStatus>("/admin/keys", json("PUT", body)),
  },
};
