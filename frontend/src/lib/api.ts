import { forgetKept } from "./kept";
import { trackStep, tracked } from "./analytics";
import { HOME_AFTER_LOGIN } from "./siteMode";
import type {
  AutoEmailDraft,
  AutoEmailList,
  StuckUsers,
  NotificationList,
  Referral,
  DailyJob,
  DailyStatus,
  GithubRepo,
  PortalFreshness,
  ProofPost,
  TalentOwnerView,
  TalentSettings,
  ProfilePortal,
  Expense,
  JdRequirementsView,
  SkillAnswer,
  SkillBankItem,
  SkillGap,
  ClaudeBill,
  ResumeVersionMatch,
  ExpenseMonth,
  EmailChannel,
  EmailStatus,
  EmailTransport,
  AdminOverview,
  AdminPayments,
  AdminRevenue,
  AdminUserDetail,
  AdminUsersPage,
  PhoneRolloutStatus,
  SignupInsights,
  DashboardCards,
  AdminActivity,
  AdminUserActivity,
  DirectEmailPreview,
  DirectEmailTemplate,
  DirectEmailTemplatesResponse,
  PublicJobsPreview,
  Announcement,
  AuditRow,
  CoinConfig,
  SourcesStatus,
  AlertImportResult,
  AlertSettings,
  AlertSite,
  SetupAnswers,
  SetupState,
  BillingStatus,
  AdminUser,
  AppConfig,
  CatalogCompany,
  CatalogResponse,
  ApplicationRecord,
  ApplyProfile,
  ApplyProfileResponse,
  ApplyFieldKey,
  SearchTitles,
  PortalUsage,
  AutofillStats,
  SavedAnswer,
  AppErrorRow,
  AdminFeedbackList,
  FeedbackInput,
  FeedbackPrompt,
  FollowUp,
  MyFeedback,
  Funnel,
  Job,
  MarketScore,
  KeywordCheck,
  FakeJobCheck,
  AtsCheck,
  BulletCheck,
  LengthCheck,
  ProfileCheck,
  DailyCoins,
  PublicScoreLocked,
  JobReportRow,
  LiveCheck,
  JobStatus,
  PeopleResponse,
  PlatformKeyName,
  PlatformKeyStatus,
  PlatformSettings,
  ContactMessage,
  ContactMessagesResponse,
  ContactMessageStatus,
  ContactTopic,
  TeamMember,
  PostedJob,
  AdminJobRequest,
  ReportReason,
  ResumeCheckResult,
  SocialPosts,
  SourceHealth,
  SourceQuota,
  SourceCoverage,
  RunState,
  StartList,
  Stats,
  HrEmail,
  MailAccountInfo,
  MailSent,
  InterviewPrepPack,
  InterviewPrompts,
  MockStepResponse,
  ResumeAiReview,
  ResumeBuilderResponse,
  ResumeTemplateId,
  TailorAudit,
  TailorConfirmations,
  TailorCoverage,
  ResumeIssue,
  StrongerQuestion,
  SeoAuditRunResult,
  SeoDashboardData,
  SeoGlobalConfig,
  SeoRedirect,
  SitemapPreviewData,
  CmsAuditReport,
  CmsMediaItem,
  CmsNavItem,
  CmsPage,
  CmsPost,
  BlogAiTopic,
  BlogExtractSeoResult,
  Ga4ReportResult,
  PageSpeedAnalysisResult,
  SearchConsoleStatusResult,
  TailoredResume,
  LoginResponse,
  User,
  UserWithRecoveryCodes,
  WarmResponse,
} from "./types";

export type BulkUserAction = "grant_coins" | "disable" | "enable" | "verify" | "resend_verification" | "reset_password" | "delete";

/** Fired (with the message as detail) when the backend says there are not enough coins (HTTP 402). */
export const UPGRADE_EVENT = "applyalter:upgrade";
/** The user chose to buy coins: opens the same coin-pack popup as UPGRADE_EVENT, without the "not enough" note. */
export const BUY_COINS_EVENT = "applyalter:buy-coins";
export function openBuyCoins() {
  window.dispatchEvent(new Event(BUY_COINS_EVENT));
}
/** Fired when a protected AI/Sparks action needs phone OTP or email confirmation first (403 X-Next-Step). */
export const VERIFY_EVENT = "applyalter:verify-needed";
export interface VerifyPromptDetail {
  step?: "verify_phone" | "verify_email";
  title?: string;
  company?: string;
  actionLabel?: string;
  /** True when the queued action actually executes right after OTP; false when it navigates to the page. */
  autoRuns?: boolean;
  /** Runs automatically right after the user finishes OTP verification. */
  onVerified?: () => void | Promise<void>;
  /** An account from before phone checks (user.phone_prompt): add a number by this date; may close for now. */
  legacyDeadline?: string | null;
}
export function openVerifyModal(detail: VerifyPromptDetail = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<VerifyPromptDetail>(VERIFY_EVENT, { detail }));
  }
}
/* One browser, one account. The backend tags every signed-in answer with its account (X-Account). Each tab
   remembers its account; when an answer comes from another one (someone logged in as somebody else in another
   tab), or another tab logs in or out, this tab drops the old account at once instead of mixing two people's
   data: it reloads as whoever is logged in now (or goes to the login page). */
const ACCOUNT_KEY = "applyalter:account";
export const SWITCHED_KEY = "applyalter:switched";
let myAccount: string | null = null;

function leaveAccount(loggedOut: boolean) {
  if (typeof window === "undefined") return;
  forgetMe();
  try {
    sessionStorage.setItem(SWITCHED_KEY, loggedOut ? "out" : "switched");
  } catch {
    /* private mode: no notice, the switch still happens */
  }
  window.location.href = loggedOut ? "/login" : HOME_AFTER_LOGIN;
}

/* The last /api/auth/me answer, kept for this tab (sessionStorage: gone when the tab closes). After a refresh the
   app draws at once from it while the fresh answer loads, instead of a blank skeleton. It only decides what to
   draw: the backend still checks every request. Dropped on logout and on an account switch. */
const ME_KEY = "applyalter:me";

export function rememberMe(u: unknown) {
  try {
    sessionStorage.setItem(ME_KEY, JSON.stringify(u));
  } catch {
    /* storage blocked: the app just waits for /me as before */
  }
}

export function rememberedMe<T>(): T | null {
  try {
    const raw = sessionStorage.getItem(ME_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function forgetMe() {
  forgetKept();
  try {
    sessionStorage.removeItem(ME_KEY);
  } catch {
    /* nothing kept */
  }
}

/** This tab is now this account (after login, signup or the first answer); other tabs hear about it. */
export function setAccount(id: number | string | null) {
  const next = id === null ? null : String(id);
  // Logged out, or someone else: never draw the old person's details.
  const kept = rememberedMe<{ id?: number }>();
  if (kept && String(kept.id) !== next) forgetMe();
  myAccount = next;
  try {
    if (myAccount) localStorage.setItem(ACCOUNT_KEY, myAccount);
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    /* storage blocked: X-Account still catches the switch on the next request */
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== ACCOUNT_KEY || !myAccount) return;
    if (e.newValue === null) leaveAccount(true); // logged out in another tab
    else if (e.newValue !== myAccount) leaveAccount(false); // another account logged in in another tab
  });
}

/** Fired after anything that may change the coin balance (an AI action, a purchase): the balance in the nav refreshes. */
export const COINS_EVENT = "applyalter:coins";
/** Requests that may spend coins: every POST/PUT under /jobs/, plus resume review and social posts. */
const SPENDS = /^\/(jobs\/|resume\/review|resume\/builder\/ai-|social\/post)/;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public adminDetail: string | null = null,
    public nextStep: string | null = null,
  ) {
    super(message);
  }
}

let redirectingToLogin = false;

function goToLogin() {
  if (typeof window === "undefined" || redirectingToLogin) return;
  const here = window.location.pathname + window.location.search;
  if (!here.startsWith("/login") && !here.startsWith("/signup")) {
    redirectingToLogin = true;
    setAccount(null);
    window.location.replace(`/login?expired=1&next=${encodeURIComponent(here)}`);
  }
}

/* Users never see raw errors ("Request failed (502)", stack traces, provider codes). These are the words they
   see instead; the backend records the real cause for the admin (Admin -> Errors, plus an email). */
export const MSG = {
  offline: "You seem to be offline. Check your internet connection and try again.",
  busy: "Our server is under heavy load right now. Please try again in a minute.",
  timeout: "This request took too long to respond. Please try again in a moment.",
  broken: "Our server is under heavy load right now. Please try again in a minute.",
  tooMany: "Too many tries in a short time. Please wait a minute and try again.",
  invalid: "Some details didn't look right. Please check what you entered and try again.",
  notFound: "We couldn't find that. It may have been removed. Please refresh the page.",
  tooLarge: "That file is too large. Please upload a smaller one.",
  other: "That didn't work. Please try again. If it keeps happening, contact support.",
};

function friendlyMessage(status: number, detail: string | null): string {
  if (status === 0) return typeof navigator !== "undefined" && navigator.onLine === false ? MSG.offline : MSG.busy;
  if (status === 502 || status === 503 || status === 504) return detail || MSG.busy; // backend asleep / overloaded
  if (status >= 500) return detail || MSG.broken;
  if (status === 422) return detail || MSG.invalid; // FastAPI field errors (detail only populated for verified admin routes)
  if (detail) return detail; // our own 4xx messages are written for users
  if (status === 429) return MSG.tooMany;
  if (status === 404) return MSG.notFound;
  if (status === 413) return MSG.tooLarge;
  return MSG.other;
}

/* The last problem that was on our side (server error, or the server couldn't be reached). Error messages showing
   it offer "Report this problem" (components/ReportProblem). */
let lastProblem: { message: string; at: number } | null = null;
export function isOurProblem(message: string | null | undefined): boolean {
  return !!message && !!lastProblem && lastProblem.message === message && Date.now() - lastProblem.at < 30 * 60_000;
}

/* Scrubbed technical traceback returned by the backend only when the caller is a verified admin session. */
let lastAdminDebug: { message: string; detail: string; at: number } | null = null;
export function adminDebugFor(message: string | null | undefined): string | null {
  if (!message || !lastAdminDebug) return null;
  if (lastAdminDebug.message !== message || Date.now() - lastAdminDebug.at > 30 * 60_000) return null;
  return lastAdminDebug.detail;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The web server couldn't get an answer from the API (asleep, restarting, overloaded): 502/503/504, or a 5xx
 *  that isn't our API's JSON (the proxy's own error page). */
function proxyFailed(res: Response): boolean {
  if (res.status === 502 || res.status === 503 || res.status === 504) return true;
  return res.status >= 500 && !(res.headers.get("content-type") || "").includes("application/json");
}

/* Reads already on their way, by path. When two parts of a page ask for the same thing at once (the top bar and
   the dashboard both want /stats), they share one request instead of sending two. */
const inFlight = new Map<string, Promise<unknown>>();
let forceFreshDepth = 0;

/** Execute a callback while bypassing in-flight GET dedupe, browser HTTP cache, and upstream caches. */
export function withFreshFetch<T>(fn: () => T): T {
  forceFreshDepth += 1;
  try {
    return fn();
  } finally {
    forceFreshDepth -= 1;
  }
}

export function isFreshFetchActive(): boolean {
  return forceFreshDepth > 0;
}

function appendCacheBuster(path: string): string {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}_ts=${Date.now()}`;
}

function request<T>(path: string, init?: RequestInit, opts: { redirectOn401?: boolean } = {}): Promise<T> {
  const fresh = forceFreshDepth > 0;
  const method = (init?.method || "GET").toUpperCase();
  const targetPath = fresh && method === "GET" ? appendCacheBuster(path) : path;
  const plainRead = method === "GET" && !init?.body && !init?.signal;
  const key = `${path}|${opts.redirectOn401 === false ? 0 : 1}`;
  if (fresh) {
    inFlight.delete(key);
    return send<T>(targetPath, init, { ...opts, bypassCache: true });
  }
  if (!plainRead) return send<T>(targetPath, init, opts);
  const going = inFlight.get(key);
  if (going) return going as Promise<T>;
  const p = send<T>(targetPath, init, opts).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

const READ_TIMEOUT_MS = 35_000;
const WRITE_TIMEOUT_MS = 120_000;

async function send<T>(
  path: string,
  init?: RequestInit,
  opts: { redirectOn401?: boolean; bypassCache?: boolean } = {},
): Promise<T> {
  let res: Response | null = null;
  let timedOut = false;
  const method = (init?.method || "GET").toUpperCase();
  const timeoutMs = method === "GET" || method === "HEAD" ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
  // Reading is safe to repeat: when the server is waking up (free hosting sleeps) or overloaded, wait and retry
  // quietly before showing anything. Changes (POST/PUT/DELETE) are never retried, so nothing happens twice.
  const waits = method === "GET" ? [1500, 4000] : [];
  for (let attempt = 0; ; attempt++) {
    timedOut = false;
    const ctrl = new AbortController();
    const onParentAbort = () => ctrl.abort();
    if (init?.signal) {
      if (init.signal.aborted) ctrl.abort();
      else init.signal.addEventListener("abort", onParentAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    try {
      const baseHeaders =
        init?.body instanceof FormData
          ? init.headers
          : { "Content-Type": "application/json", ...init?.headers };
      const headers = opts.bypassCache
        ? { "Cache-Control": "no-cache, no-store, max-age=0", Pragma: "no-cache", ...baseHeaders }
        : baseHeaders;
      res = await fetch(`/api${path}`, {
        ...init,
        signal: ctrl.signal,
        credentials: "same-origin",
        headers,
        cache: "no-store",
      });
    } catch {
      res = null;
    } finally {
      clearTimeout(timer);
      init?.signal?.removeEventListener("abort", onParentAbort);
    }
    if (init?.signal?.aborted) break;
    const retryable = !res || proxyFailed(res);
    if (!retryable || attempt >= waits.length) break;
    await sleep(waits[attempt]);
  }
  if (!res) {
    const message = timedOut ? MSG.timeout : friendlyMessage(0, null);
    lastProblem = { message, at: Date.now() };
    throw new ApiError(message, 0);
  }
  if (res.status === 401 && opts.redirectOn401 !== false) {
    goToLogin();
  }
  const answeredAs = res.headers.get("X-Account");
  if (answeredAs) {
    if (myAccount && answeredAs !== myAccount) {
      leaveAccount(false);
      throw new ApiError("Another account logged in on this browser. Switching…", 409);
    }
    if (!myAccount) setAccount(answeredAs);
  }
  if (!res.ok) {
    let detail: string | null = null;
    let adminDetail: string | null = null;
    try {
      const body = await res.json();
      if (typeof body.detail === "string" && body.detail.trim()) detail = body.detail;
      if (typeof body.admin_detail === "string" && body.admin_detail.trim()) adminDetail = body.admin_detail;
    } catch {
      /* non-JSON error body (a proxy's HTML error page): never shown */
    }
    const message = proxyFailed(res) ? detail || MSG.busy : friendlyMessage(res.status, detail);
    if (adminDetail) {
      lastAdminDebug = { message, detail: adminDetail, at: Date.now() };
    }
    // Our side failed: a server error, or one of the backend's "AI / search is down or busy" messages
    // (backend llm.py BUSY_MSG/DOWN_MSG/FAILED_MSG, people.py), which come back as 400 so coins are handled.
    if (res.status >= 500 || /heavy load|contact support|been told|couldn't reach our/i.test(message)) {
      lastProblem = { message, at: Date.now() };
    }
    // 402 = not enough coins for this AI action: offer coin packs (components/UpgradeModal).
    if (res.status === 402 && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: message }));
    }
    // 403 + X-Next-Step = just-in-time verify modal instead of locking the entire app at signup.
    const nextStep = res.headers.get("X-Next-Step");
    if (res.status === 403 && (nextStep === "verify_phone" || nextStep === "verify_email") && typeof window !== "undefined") {
      openVerifyModal({ step: nextStep });
    }
    throw new ApiError(message, res.status, adminDetail, nextStep);
  }
  if (method !== "GET" && SPENDS.test(path) && typeof window !== "undefined") {
    window.setTimeout(() => window.dispatchEvent(new Event(COINS_EVENT)), 0);
  }
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

/** Fired after a result worth asking about (Interview / Offer, a tailored resume): FeedbackPrompt checks then. */
export const FEEDBACK_EVENT = "applyalter:feedback-check";
const feedbackCheck = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(FEEDBACK_EVENT));
};

export const api = {
  // auth
  /** tips = the "email me reminders" checkbox; null when it wasn't shown. */
  /** emailSure: true = the person was asked "did you mean gmail.com?" and says the address is right. */
  signup: (
    name: string,
    email: string,
    password: string,
    tips: boolean | null = null,
    terms: boolean | null = null,
    emailSure = false,
  ) =>
    request<User>("/auth/signup", json("POST", { name, email, password, tips, terms, email_sure: emailSure }), {
      redirectOn401: false,
    }),
  emailConsentText: () => request<{ text: string }>("/public/email-consent", undefined, { redirectOn401: false }),
  emailConsent: (yes: boolean, source: "prompt" | "settings") =>
    request<{ yes: boolean }>("/auth/email-consent", json("POST", { yes, source })),
  emailReplyOptions: (u: string, r: string, t: string) =>
    request<{ reasons: string[]; answered: string | null }>(
      `/email/reply?${new URLSearchParams({ u, r, t })}`,
      undefined,
      { redirectOn401: false },
    ),
  emailReply: (u: string, r: string, t: string, choice: number, note: string) =>
    request<{ ok: boolean }>(`/email/reply?${new URLSearchParams({ u, r, t })}`, json("POST", { choice, note }), {
      redirectOn401: false,
    }),
  /** The first step of the one log-in / sign-up form: what this address needs next (backend account.login_step). */
  emailCheck: (email: string, emailSure = false) =>
    request<{ account: "new" | "password" | "google" }>(
      "/auth/email-check",
      json("POST", { email, email_sure: emailSure }),
      { redirectOn401: false },
    ),
  login: (email: string, password: string) =>
    request<LoginResponse>("/auth/login", json("POST", { email, password }), { redirectOn401: false }),
  /** mfa_token is empty after a Google sign-in: the server reads it from its own httpOnly cookie. */
  mfaVerify: (mfa_token: string, code: string) =>
    request<User>("/auth/mfa/verify", json("POST", { mfa_token, code }), { redirectOn401: false }),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }).finally(() => setAccount(null)),
  // "Report this problem" on an error: the admin is told at once; may give bonus coins (backend report_problem)
  reportProblem: (message: string, page: string, note: string) =>
    request<{ ok: boolean; coins: number }>("/report-problem", json("POST", { message, page, note }), {
      redirectOn401: false,
    }),
  // "Continue with Google / GitHub / LinkedIn": only the providers the admin set up
  oauthProviders: () =>
    request<{ providers: { id: string; name: string }[] }>("/auth/oauth/providers", undefined, { redirectOn401: false }),
  me: () => request<User>("/auth/me"),
  claimDailyCoins: () =>
    request<{ coins: number; bonus: number; streak: number; balance: number; daily: DailyCoins; repaid?: number; owed?: number }>("/coins/daily", {
      method: "POST",
    }),
  firstTouch: (t: { source: string; medium: string; campaign: string; referrer: string; landing: string }) =>
    request<{ saved: boolean }>(
      "/auth/first-touch",
      json("POST", { source: t.source, medium: t.medium, campaign: t.campaign, referrer: t.referrer, landing: t.landing }),
      { redirectOn401: false },
    ),
  // Invite a friend (agent/referral.py): this user's link + counts, and the friend's code sent once after sign-up
  referral: () => request<Referral>("/referral"),
  referralClaim: (code: string) =>
    request<{ saved: boolean; reason?: string }>("/auth/referral", json("POST", { code }), { redirectOn401: false }),
  aiTouch: (t: { source: string; landing: string }) =>
    request<{ saved: boolean }>("/auth/ai-touch", json("POST", { source: t.source, landing: t.landing }), { redirectOn401: false }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>("/auth/forgot", json("POST", { email }), { redirectOn401: false }),
  /** An admin with 2-step login gets mfa_required + mfa_token instead of the user: the password is already changed,
   *  and the login finishes with mfaVerify. */
  resetPassword: (token: string, password: string) =>
    request<User | { ok: boolean; mfa_required: true; mfa_token: string }>(
      "/auth/reset",
      json("POST", { token, password }),
      { redirectOn401: false },
    ),
  contact: (body: { name: string; email: string; topic: string; message: string; website: string }) =>
    request<{ ok: boolean }>("/contact", json("POST", body), { redirectOn401: false }),
  unsubscribeCheck: (u: string, t: string, k = "") =>
    request<{ ok: boolean; email: string; subscribed: boolean }>(
      `/email/unsubscribe?${new URLSearchParams({ u, t, k })}`,
      undefined,
      { redirectOn401: false },
    ),
  unsubscribe: (u: string, t: string, k = "") =>
    request<{ ok: boolean; email: string; subscribed: boolean }>(
      `/email/unsubscribe?${new URLSearchParams({ u, t, k })}`,
      { method: "POST" },
      { redirectOn401: false },
    ),
  verifyEmail: (token: string) =>
    tracked(
      request<{ ok: boolean; email: string }>("/auth/verify", json("POST", { token }), { redirectOn401: false }),
      (r) => r.ok && trackStep("email_verified"),
    ),
  resendVerification: () => request<{ ok: boolean; message: string }>("/auth/resend-verification", { method: "POST" }),
  /** keep: the popup opened by itself, so an earlier code that still works is not sent again. */
  sendEmailOtp: (keep = false) =>
    request<{ ok: boolean; email: string; resend_in: number; expires_in?: number; already_verified?: boolean; channel?: string }>(
      "/auth/email-otp/send",
      json("POST", { keep }),
    ),
  /** What became of the newest code (backend email_otp.status). */
  emailCodeStatus: () =>
    request<{ state: "waiting" | "sent" | "delivered" | "failed" | "bounced" | "verified" }>("/auth/email-otp/status"),
  /** A wrong address typed at sign-up: corrected in the same account, and the code goes to the new one. */
  changeUnverifiedEmail: (email: string, emailSure = false) =>
    request<{ ok: boolean; email: string; resend_in: number }>(
      "/auth/email-otp/change",
      json("POST", { email, email_sure: emailSure }),
    ),
  verifyEmailOtp: (code: string) =>
    request<{ ok: boolean; user: User }>("/auth/email-otp/verify", json("POST", { code })),
  // mobile number: a 6-digit WhatsApp or SMS code, then verified (backend agent/sms_otp.py)
  phoneSend: (phone: string) =>
    request<{ ok: boolean; phone: string; resend_in: number; expires_in: number; channel?: "sms" | "whatsapp" }>(
      "/auth/phone/send",
      json("POST", { phone }),
    ),
  phoneVerify: (code: string) =>
    tracked(request<User>("/auth/phone/verify", json("POST", { code })), (u) => u.phone_verified && trackStep("phone_verified")),

  // dashboard + jobs
  publicJobsPreview: (role?: string, city?: string, limit = 3) => {
    const q = new URLSearchParams();
    if (role) q.set("role", role);
    if (city) q.set("city", city);
    q.set("limit", String(limit));
    return request<PublicJobsPreview>(`/public/jobs-preview?${q.toString()}`, undefined, { redirectOn401: false });
  },
  seedJobsFromPreview: (role: string, city: string, choseRole = false, choseCity = false) =>
    request<{ ok: boolean; seeded: number }>(
      "/jobs/seed-from-preview",
      json("POST", { role, city, chose_role: choseRole, chose_city: choseCity }),
    ),
  stats: () => request<Stats>("/stats"),
  dashboard: (since?: string | null) =>
    request<DashboardCards>(`/dashboard${since ? `?since=${encodeURIComponent(since)}` : ""}`),
  /* `tracked` = every applied/interview/offer/rejected job with no 300 cap (the Tracker must never lose old ones);
     `tailored` = only jobs with a tailored resume; `limit` = 1-1000 rows (default list stops at 300). */
  jobs: (
    params: { status?: JobStatus; minScore?: number; tracked?: boolean; tailored?: boolean; limit?: number } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.minScore !== undefined) q.set("min_score", String(params.minScore));
    if (params.tracked) q.set("tracked", "1");
    if (params.tailored) q.set("tailored", "1");
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    const qs = q.toString();
    return request<Job[]>(`/jobs${qs ? `?${qs}` : ""}`);
  },
  /** Jobs per status in one small query (the Tracker's "Show all N saved jobs"), no rows. */
  jobCounts: () => request<{ counts: Partial<Record<JobStatus, number>>; total: number }>("/jobs/counts"),
  job: (id: number) => request<Job>(`/jobs/${id}`),
  scoreJob: (id: number) =>
    tracked(request<Job>(`/jobs/${id}/score`, { method: "POST" }), (j) => trackStep("job_scored", { score: j.score ?? null })),
  checkOpen: (id: number, force = false) =>
    request<LiveCheck>(`/jobs/${id}/check-open${force ? "?force=true" : ""}`, { method: "POST" }),
  setStatus: (id: number, status: JobStatus, note = "") =>
    tracked(request<Job>(`/jobs/${id}`, json("PATCH", { status, note })), () => {
      // applied → interview → offer is the outcome we optimise for; count each job's step once
      if (status === "applied" || status === "interview" || status === "offer")
        trackStep("application_status", { status }, `status:${id}:${status}`);
      if (status === "interview" || status === "offer") feedbackCheck();
    }),
  setReplied: (id: number, replied: boolean) => request<Job>(`/jobs/${id}/replied`, json("POST", { replied })),
  funnel: (days = 0) => request<Funnel>(`/stats/funnel?days=${days}`),
  followups: () => request<FollowUp[]>("/followups"),
  notifications: (admin = false) => request<NotificationList>(`/notifications${admin ? "?admin=1" : ""}`),
  notificationsRead: (ids: number[], admin = false) =>
    request<{ ok: boolean }>("/notifications/read", json("POST", { ids, admin })),
  notificationSettings: (off: string[]) => request<{ off: string[] }>("/notifications/settings", json("PUT", { off })),
  notifyTaskDone: (title: string, link: string) =>
    request<{ ok: boolean }>("/notifications/task-done", json("POST", { title, link })),
  resumeCheck: () => request<ResumeCheckResult>("/resume/check"),
  resumeReview: () => request<{ review: ResumeAiReview; cost_summary: string }>("/resume/review", { method: "POST" }),
  marketScore: () => request<MarketScore>("/resume/market-score"),
  publicResumeScore: (form: FormData) =>
    request<(MarketScore & { locked: false }) | PublicScoreLocked>("/public/resume-score", { method: "POST", body: form }, { redirectOn401: false }),
  // Free tool pages: a teaser without an account, the full result when logged in (agent/routes_tools.py).
  keywordCheck: (form: FormData) =>
    request<KeywordCheck>("/public/tools/keyword-check", { method: "POST", body: form }, { redirectOn401: false }),
  fakeJobCheck: (form: FormData) =>
    request<FakeJobCheck>("/public/tools/fake-job-check", { method: "POST", body: form }, { redirectOn401: false }),
  atsCheck: (form: FormData) =>
    request<AtsCheck>("/public/tools/ats-check", { method: "POST", body: form }, { redirectOn401: false }),
  bulletCheck: (form: FormData) =>
    request<BulletCheck>("/public/tools/bullet-check", { method: "POST", body: form }, { redirectOn401: false }),
  lengthCheck: (form: FormData) =>
    request<LengthCheck>("/public/tools/length-check", { method: "POST", body: form }, { redirectOn401: false }),
  profileRoles: () => request<{ roles: { slug: string; name: string }[] }>("/public/tools/profile-roles", {}, { redirectOn401: false }),
  profileCheck: (form: FormData) =>
    request<ProfileCheck>("/public/tools/profile-check", { method: "POST", body: form }, { redirectOn401: false }),
  socialPost: () => request<SocialPosts>("/social/post"),
  portalFreshness: () => request<{ portals: PortalFreshness[] }>("/profile/freshness"),
  proofOptions: () => request<{ achievements: string[] }>("/social/proof"),
  writeProofPost: (achievement: string, note = "", platform: "linkedin_post" | "whatsapp" = "linkedin_post") =>
    request<ProofPost & { cost_summary?: string }>("/social/proof", json("POST", { achievement, note, platform })),
  talent: () => request<TalentOwnerView>("/talent"),
  saveTalent: (s: TalentSettings) => request<TalentOwnerView>("/talent", json("PUT", s)),
  syncGithub: (username: string) =>
    request<{ repos: GithubRepo[]; synced_at: string }>("/talent/github/sync", json("POST", { username })),
  contactTalent: (slug: string, body: { name: string; email: string; company: string; message: string; website: string }) =>
    request<{ ok: boolean; to?: string }>(`/public/talent/${encodeURIComponent(slug)}/contact`, json("POST", body), {
      redirectOn401: false,
    }),
  markPortalRefreshed: (portal: ProfilePortal) =>
    request<{ portals: PortalFreshness[] }>("/profile/refreshed", json("POST", { portal, via: "web" })),
  untrackPortal: (portal: ProfilePortal) =>
    request<{ portals: PortalFreshness[] }>(`/profile/refreshed/${portal}`, { method: "DELETE" }),
  generateSocialPost: () => request<{ linkedin: string; x: string; cost_summary: string }>("/social/post", { method: "POST" }),
  /** One post for one place, audience and reason (Get found). */
  writePost: (brief: {
    platform: string;
    audience: string;
    goal: string;
    note: string;
    platform_other?: string;
    audience_other?: string;
    goal_other?: string;
  }) =>
    request<{ post: string; tips: string[]; platform: string; cost_summary: string }>("/social/post", json("POST", brief)),
  billing: () => request<BillingStatus>("/billing"),
  announcement: () => request<{ announcement: Announcement | null }>("/announcement"),
  sourcesStatus: () => request<SourcesStatus>("/sources/status"),
  billingOrder: (item: string, sparks?: number) =>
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
    }>("/billing/order", json("POST", sparks ? { item, sparks } : { item })),
  billingVerify: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) =>
    request<BillingStatus>("/billing/verify", json("POST", r)),
  alertSettings: () => request<AlertSettings>("/alerts"),
  setup: () => request<SetupState>("/setup"),
  saveSetup: (a: SetupAnswers) => request<SetupState>("/setup", json("PUT", a)),
  noteAlertSetup: (part: AlertSite | "gmail", state: "on" | "skip" | "later" | "off") =>
    request<Pick<AlertSettings, "sites" | "gmail">>("/alerts/setup", json("POST", { part, state })),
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
  addJob: (body: { url: string; title: string; company: string; location: string; description: string; posted: string; applied?: boolean }) =>
    request<{ job: Job; duplicate: boolean; scored: boolean; note: string }>("/jobs/manual", json("POST", body)),
  followupSent: (id: number) => request<Job>(`/jobs/${id}/followup`, { method: "POST" }),
  people: (id: number) => request<PeopleResponse>(`/jobs/${id}/people`),
  findPeople: (id: number) => request<PeopleResponse>(`/jobs/${id}/people`, { method: "POST" }),
  // Verified work email of one listed person (coins only when a verified email is found)
  findPersonEmail: (id: number, url: string) =>
    request<{ email: string | null; status: "valid" | "none"; charged: boolean }>(
      `/jobs/${id}/people/email`,
      json("POST", { url }),
    ),
  reportBounced: (emails: string[]) => request<{ hidden: number }>("/people/email/bounced", json("POST", { emails })),
  // Follow-up from Gmail, in the same thread as the first mail
  sendFollowup: (id: number, body: { subject: string; body: string }) =>
    request<{ sent: MailSent }>(`/jobs/${id}/followup/send`, json("POST", body)),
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
  /** Emails a 6-digit code for changing the password without the current one. */
  sendPasswordCode: () => request<{ ok: boolean; email: string; minutes: number }>("/account/password/code", json("POST", {})),
  changePasswordWithCode: (code: string, new_password: string) =>
    request<User>("/account/password", json("POST", { code, new_password })),
  mfaSetup: () => request<{ secret: string; otpauth_url: string }>("/account/mfa/setup", { method: "POST" }),
  mfaEnable: (code: string) => request<UserWithRecoveryCodes>("/account/mfa/enable", json("POST", { code })),
  mfaRecoveryCodes: (code: string) =>
    request<UserWithRecoveryCodes>("/account/mfa/recovery-codes", json("POST", { code })),
  mfaDisable: (password: string, code: string) =>
    request<User>("/account/mfa/disable", json("POST", { password, code })),
  legalInfo: () =>
    request<{
      operator_name: string;
      contact_email: string;
      operator_address?: string;
      operator_phone?: string;
      contact_whatsapp?: string;
      contact_hours?: string;
      contact_response_time?: string;
      contact_intro?: string;
      contact_form_enabled?: boolean;
      contact_form_title?: string;
      contact_topics?: ContactTopic[];
      team_members?: TeamMember[];
      contact_form?: boolean;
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
        /** Free daily sparks on weekdays (optional until deployed). */
        daily_enabled?: boolean;
      };
    }>("/public/legal"),
  reportJob: (id: number, reason: ReportReason | null) => request<Job>(`/jobs/${id}/report`, json("POST", { reason })),

  updateJobDescription: (id: number, body: { description: string; title?: string; company?: string; location?: string }) =>
    request<Job>(`/jobs/${id}/description`, json("PUT", body)),
  jobRequirements: (id: number) => request<JdRequirementsView | { ready: false }>(`/jobs/${id}/requirements`),
  checkJobRequirements: (id: number, refresh = false) =>
    request<JdRequirementsView>(`/jobs/${id}/requirements`, json("POST", { refresh })),
  answerJobRequirements: (id: number, answers: ({ id: string; has: boolean } & Partial<Omit<SkillAnswer, "has" | "id">>)[]) =>
    request<JdRequirementsView>(`/jobs/${id}/requirements/answers`, json("POST", { answers })),
  portalStats: () =>
    request<{ items: PortalUsage[] }>("/portal-stats"),
  portalTitles: () => request<{ titles: string[]; from_jobs: number }>("/portal-titles"),
  searchTitles: () => request<SearchTitles>("/search-titles"),
  /** Roles the resume and these skills fit, under every name employers use (free, no AI). */
  suggestRoles: (skills: string[], current_title = "") =>
    request<{ roles: string[]; more: string[]; areas: string[] }>("/roles/suggest", json("POST", { skills: skills.slice(0, 60), current_title: current_title.slice(0, 120) })),
  makeSearchTitles: () => request<SearchTitles>("/search-titles/ai", { method: "POST" }),
  saveSearchTitles: (removed: string[], added: string[]) => request<SearchTitles>("/search-titles", json("PUT", { removed, added })),
  skillGaps: () => request<{ total_jobs: number; items: SkillGap[] }>("/skill-gaps"),
  skillBank: () => request<{ items: SkillBankItem[] }>("/skill-bank"),
  saveSkill: (body: { label: string; kind?: string; has: boolean } & Partial<Omit<SkillAnswer, "has" | "id">>) =>
    request<{ items: SkillBankItem[] }>("/skill-bank", json("PUT", body)),
  deleteSkill: (id: number) => request<{ items: SkillBankItem[] }>(`/skill-bank/${id}`, { method: "DELETE" }),
  analyzeJobResume: (id: number, force = false) =>
    request<{ session_id: string; consumed: boolean; audit: TailorAudit; cached?: boolean; cost_usd?: number; cost_summary?: string }>(
      `/jobs/${id}/resume/analyze`,
      json("POST", { force }),
    ),
  createJobResume: (
    id: number,
    body?: { session_id?: string; confirmations?: TailorConfirmations; save_to_master?: boolean },
  ) =>
    tracked(request<{
      tailored_resume: TailoredResume;
      master_resume?: TailoredResume | null;
      coverage?: TailorCoverage;
      refinements_left?: number;
      master_updated?: boolean;
      master_changes?: string[];
      cost_usd: number;
      cost_summary: string;
    }>(`/jobs/${id}/resume`, body ? json("POST", body) : { method: "POST" }), () => {
      trackStep("resume_tailored", {}, `tailor:${id}`);
      feedbackCheck();
    }),
  resumeQuestions: (id: number) => request<{ questions: StrongerQuestion[] }>(`/jobs/${id}/resume/questions`, { method: "POST" }),
  refineJobResume: (id: number, body: { updates: TailorConfirmations; save_to_master?: boolean }) =>
    request<{
      tailored_resume: TailoredResume;
      master_resume?: TailoredResume | null;
      coverage?: TailorCoverage;
      refinements_left?: number;
      master_updated?: boolean;
      master_changes?: string[];
      cost_usd: number;
      cost_summary: string;
    }>(`/jobs/${id}/resume/refine`, json("POST", body)),
  similarResumes: (id: number) => request<{ items: ResumeVersionMatch[] }>(`/jobs/${id}/resume/similar`),
  reuseResume: (id: number, fromJobId: number, adapt: boolean) =>
    request<{ tailored_resume: TailoredResume; coverage?: TailorCoverage; refinements_left?: number; cost_usd: number; cost_summary: string }>(
      `/jobs/${id}/resume/reuse`,
      json("POST", { from_job_id: fromJobId, adapt }),
    ),
  // the tailored resume's match % as it is now (after edits / a free reuse); costs one fit check
  rescoreTailored: (id: number) => request<Job>(`/jobs/${id}/resume/rescore`, { method: "POST" }),
  saveJobResume: (id: number, resume: TailoredResume) =>
    request<{ tailored_resume: TailoredResume; coverage?: TailorCoverage | null; issues?: ResumeIssue[] }>(`/jobs/${id}/resume`, json("PUT", resume)),
  createCoverLetter: (id: number) =>
    request<{ cover_letter: string; cost_summary: string }>(`/jobs/${id}/cover-letter`, { method: "POST" }),
  saveCoverLetter: (id: number, text: string) =>
    request<{ cover_letter: string }>(`/jobs/${id}/cover-letter`, json("PUT", { text })),
  createHrEmail: (id: number) =>
    request<{ hr_email: HrEmail; cost_summary: string }>(`/jobs/${id}/email`, { method: "POST" }),
  saveHrEmail: (id: number, email: HrEmail) => request<{ hr_email: HrEmail }>(`/jobs/${id}/email`, json("PUT", email)),
  // Send the recruiter mail from the user's own Gmail, resume attached
  mailAccount: (jobId?: number) => request<MailAccountInfo>(`/mail/account${jobId ? `?job_id=${jobId}` : ""}`),
  disconnectMail: () => request<{ ok: boolean }>("/mail/account", { method: "DELETE" }),
  mailConnectUrl: (next: string) => `/api/mail/google/start?next=${encodeURIComponent(next)}`,
  sendHrEmail: (
    id: number,
    body: {
      to: string[];
      subject: string;
      body: string;
      resume: "tailored" | "version" | "master" | "none";
      from_job_id?: number;
      cover_letter: boolean;
    },
  ) => request<{ sent: MailSent; status: JobStatus; hr_email: HrEmail }>(`/jobs/${id}/email/send`, json("POST", body)),

  // Apply profile (filled into application forms by the extension) and the forms filled for a job
  applyProfile: () => request<ApplyProfileResponse>("/apply/profile"),
  saveApplyProfile: (p: ApplyProfile) =>
    request<{ profile: ApplyProfile; saved: boolean; missing: ApplyFieldKey[] }>("/apply/profile", json("PUT", p)),
  applications: (jobId: number) => request<ApplicationRecord[]>(`/jobs/${jobId}/applications`),
  savedAnswers: () => request<{ answers: SavedAnswer[]; remember_answers: boolean }>("/apply/answers"),
  editSavedAnswer: (id: number, answer: string) => request<{ ok: boolean }>(`/apply/answers/${id}`, json("PATCH", { answer })),
  deleteSavedAnswer: (id: number) => request<{ ok: boolean }>(`/apply/answers/${id}`, { method: "DELETE" }),
  deleteAllSavedAnswers: () => request<{ deleted: number }>("/apply/answers", { method: "DELETE" }),
  setRememberAnswers: (on: boolean) => request<{ remember_answers: boolean }>("/apply/remember", json("PUT", { on })),

  builtinCompanies: () => request<{ count: number; companies: string[] }>("/sources/companies"),

  // agent runs
  /** `first` = right after setup: the server also AI-scores the 10 best jobs it finds (once per account). */
  startRun: (useAi: boolean, first = false) => request<RunState>("/run", json("POST", { use_ai: useAi, first })),
  runStatus: () => request<RunState>("/run"),
  scoreTopJobs: (limit = 10) =>
    request<{ scored: number; failed: number; no_sparks: boolean; remaining: number; error: string }>(
      "/jobs/score-top",
      json("POST", { limit }),
    ),

  // settings
  daily: () => request<DailyStatus>("/daily"),
  saveDaily: (b: { on?: boolean; hour?: number; default_hour?: boolean; email_digest?: boolean }) =>
    request<DailyStatus>("/daily", json("PUT", b)),
  startList: () => request<StartList>("/jobs/start-list"),
  dailyJobs: () => request<{ date: string | null; finished_at?: string | null; jobs: DailyJob[] }>("/daily/jobs"),
  config: () => request<AppConfig>("/config"),
  saveConfig: (cfg: AppConfig) => request<AppConfig>("/config", json("PUT", cfg)),
  resume: () =>
    request<{ name: string | null; characters: number; preview: string; text?: string; template?: ResumeTemplateId; has_builder?: boolean; file_kind?: "docx" | "pdf" | null }>("/resume"),
  resumeBuilder: () => request<ResumeBuilderResponse>("/resume/builder"),
  saveResumeBuilder: (resume: TailoredResume, template: ResumeTemplateId) =>
    request<{
      resume: TailoredResume;
      template: ResumeTemplateId;
      saved_as: string;
      characters: number;
      preview: string;
      text: string;
      personalized: { role: string | null; skills: string[]; keywords: string[]; experience_years: number | null } | null;
    }>("/resume/builder", json("PUT", { resume, template })),
  importResumeToBuilder: () => request<{ resume: TailoredResume }>("/resume/builder/import", { method: "POST" }),
  aiImportResumeToBuilder: () =>
    request<{ resume: TailoredResume; cost_summary: string }>("/resume/builder/ai-import", { method: "POST" }),
  aiBuilderBullet: (bullet: string, role = "", context = "") =>
    request<{ after: string; ask_metric: string; cost_summary: string }>(
      "/resume/builder/ai-bullet",
      json("POST", { bullet, role, context }),
    ),
  aiBuilderSummary: (resume: TailoredResume) =>
    request<{ summary: string; cost_summary: string }>("/resume/builder/ai-summary", json("POST", { resume })),
  applyResumeFix: (kind: "summary" | "bullet", before: string, after: string) =>
    request<{ applied: boolean; used_builder: boolean }>("/resume/builder/apply-fix", json("POST", { kind, before, after })),
  fillBuilderFromProfile: (resume: TailoredResume) =>
    request<{ resume: TailoredResume }>("/resume/builder/fill-from-profile", json("POST", { resume })),
  downloadResumePdf: async (resume: TailoredResume, template: ResumeTemplateId | "original"): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch("/api/resume/pdf", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume, template }),
      cache: "no-store",
    });
    if (res.status === 401) goToLogin();
    if (!res.ok) {
      let detail = "Could not generate PDF";
      try {
        const b = await res.json();
        if (typeof b.detail === "string" && b.detail.trim()) detail = b.detail;
      } catch {
        /* ignore */
      }
      throw new ApiError(detail, res.status);
    }
    const disp = res.headers.get("content-disposition") || "";
    const m = /filename="([^"]+)"/i.exec(disp);
    return { blob: await res.blob(), filename: m?.[1] || "Resume.pdf" };
  },
  saveResumeText: (text: string, name = "") =>
    request<{
      saved_as: string;
      characters: number;
      preview: string;
      text: string;
      personalized: { role: string | null; skills: string[]; keywords: string[]; experience_years: number | null } | null;
    }>("/resume", json("PUT", { text, name })).then((r) => {
      trackStep("resume_uploaded", { method: "paste" });
      return r;
    }),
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
    }).then((r) => {
      trackStep("resume_uploaded", { method: "file" });
      return r;
    });
  },

  // admin
  feedbackPrompt: () => request<FeedbackPrompt>("/feedback/prompt"),
  sendFeedback: (body: FeedbackInput) => request<{ saved: boolean; public_ok: boolean }>("/feedback", json("POST", body)),
  dismissFeedback: (reason: string) => request<{ ok: boolean }>("/feedback/dismiss", json("POST", { reason })),
  myFeedback: () => request<MyFeedback[]>("/feedback/mine"),
  deleteFeedback: (id: number) => request<{ deleted: boolean }>(`/feedback/${id}`, { method: "DELETE" }),
  admin: {
    feedback: () => request<AdminFeedbackList>("/admin/feedback"),
    setFeedback: (id: number, status: "new" | "approved" | "hidden") =>
      request<{ id: number; status: string }>(`/admin/feedback/${id}`, json("PATCH", { status })),
    overview: () => request<AdminOverview>("/admin/overview"),
    users: (p: { q?: string; plan?: string; status?: string; stage?: string; sort?: string; limit?: number; offset?: number } = {}) => {
      const qs = new URLSearchParams(
        Object.entries(p).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]),
      ).toString();
      return request<AdminUsersPage>(`/admin/users${qs ? `?${qs}` : ""}`);
    },
    user: (id: number) => request<AdminUserDetail>(`/admin/users/${id}`),
    verifyUser: (id: number) => request<AdminUser>(`/admin/users/${id}/verify`, { method: "POST" }),
    clearPhone: (id: number) => request<AdminUser>(`/admin/users/${id}/clear-phone`, { method: "POST" }),
    phoneRollout: () => request<PhoneRolloutStatus>("/admin/phone-rollout"),
    signupInsights: (days = 30) => request<SignupInsights>(`/admin/signup-insights?days=${days}`),
    activity: (days = 30) => request<AdminActivity>(`/admin/activity?days=${days}`),
    userActivity: (id: number) => request<AdminUserActivity>(`/admin/activity/user/${id}`),
    startPhoneRollout: (email: boolean) =>
      request<{ ok: boolean; deadline: string; emails: number; email_configured: boolean }>(
        "/admin/phone-rollout",
        json("POST", { email }),
      ),
    resendVerification: (id: number) =>
      request<{ ok: boolean; email_configured: boolean }>(`/admin/users/${id}/resend-verification`, { method: "POST" }),
    sendReset: (id: number) =>
      request<{ ok: boolean; email_configured: boolean }>(`/admin/users/${id}/reset-password`, { method: "POST" }),
    bulkUsers: (body: { ids: number[]; action: BulkUserAction; coins?: number; note?: string; confirm?: string }) =>
      request<{ done: number; skipped: { id: number; reason: string }[]; email_configured?: boolean }>(
        "/admin/users/bulk",
        json("POST", body),
      ),
    sendUsersEmail: (body: {
      user_ids: number[];
      subject: string;
      body: string;
      button_label?: string;
      button_path?: string;
      respect_consent: boolean;
      template_id?: string;
    }) =>
      request<{ sent: number; skipped_no_consent: number; skipped_missing: number; email_configured: boolean }>(
        "/admin/users/send-email",
        json("POST", body),
      ),
    emailTemplates: () => request<DirectEmailTemplatesResponse>("/admin/email-templates"),
    createEmailTemplate: (body: Omit<DirectEmailTemplate, "id" | "updated_at">) =>
      request<DirectEmailTemplate>("/admin/email-templates", json("POST", body)),
    updateEmailTemplate: (id: string, body: Omit<DirectEmailTemplate, "id" | "updated_at">) =>
      request<DirectEmailTemplate>(`/admin/email-templates/${encodeURIComponent(id)}`, json("PUT", body)),
    deleteEmailTemplate: (id: string) =>
      request<{ ok: boolean }>(`/admin/email-templates/${encodeURIComponent(id)}`, { method: "DELETE" }),
    previewEmailTemplate: (body: {
      subject: string;
      body: string;
      button_label?: string;
      button_path?: string;
      respect_consent: boolean;
      user_id?: number;
    }) => request<DirectEmailPreview>("/admin/email-templates/preview", json("POST", body)),
    deleteUser: (id: number, confirm_email: string) =>
      request<{ ok: boolean }>(`/admin/users/${id}`, json("DELETE", { confirm_email })),
    markRefunded: (orderId: string) =>
      request<{ ok: boolean }>(`/admin/payments/${encodeURIComponent(orderId)}/refunded`, { method: "POST" }),
    revenue: (days = 30, month = "") =>
      request<AdminRevenue>(
        `/admin/revenue?days=${days}${month ? `&month=${encodeURIComponent(month)}` : ""}`,
      ),
    actAsUser: (on: boolean) =>
      request<{ act_as_user: boolean; coins: number | null }>("/admin/act-as-user", json("POST", { on })),
    grantCoins: (id: number, coins: number, note: string) =>
      request<{ ok: boolean; balance: number }>(`/admin/users/${id}/coins`, json("POST", { coins, note })),
    coins: () => request<CoinConfig>("/admin/coins"),
    saveCoins: (patch: {
      rates?: Record<string, number>;
      packs?: Record<string, { price_inr?: number; coins?: number }>;
      signup_coins?: number;
      signup_days?: number;
      purchase_days?: number;
      daily_enabled?: number;
      daily_coins?: number;
      daily_days?: number;
      streak_days?: number;
      streak_bonus?: number;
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
    autoEmails: () => request<AutoEmailList>("/admin/auto-emails"),
    saveAutoEmail: (id: number | null, d: AutoEmailDraft) =>
      request<{ id: number }>(id ? `/admin/auto-emails/${id}` : "/admin/auto-emails", json(id ? "PUT" : "POST", d)),
    switchAutoEmail: (id: number, on: boolean) => request<{ id: number }>(`/admin/auto-emails/${id}/switch`, json("POST", { on })),
    deleteAutoEmail: (id: number) => request<{ ok: boolean }>(`/admin/auto-emails/${id}`, { method: "DELETE" }),
    previewAutoEmail: (d: AutoEmailDraft) =>
      request<{ subject: string; html: string; fits: number; can_email: number }>("/admin/auto-emails/preview", json("POST", d)),
    testAutoEmail: (d: AutoEmailDraft) => request<{ ok: boolean; to: string }>("/admin/auto-emails/test", json("POST", d)),
    stuckUsers: (stage: string) => request<StuckUsers>(`/admin/stuck-users?stage=${encodeURIComponent(stage)}`),
    clearAnnouncement: () => request<{ ok: boolean }>("/admin/announce", { method: "DELETE" }),
    emailStatus: () => request<EmailStatus>("/admin/email/status"),
    testEmail: (channel: EmailChannel) =>
      request<{ ok: boolean; to: string; channel: EmailChannel; transport: EmailTransport; from: string }>(
        "/admin/email/test",
        json("POST", { channel }),
      ),
    updateUser: (
      id: number,
      patch: Partial<Pick<AdminUser, "role" | "disabled">>,
    ) => request<AdminUser>(`/admin/users/${id}`, json("PATCH", patch)),
    settings: () => request<PlatformSettings>("/admin/settings"),
    saveSettings: (patch: Partial<PlatformSettings>) => request<PlatformSettings>("/admin/settings", json("PUT", patch)),
    autofill: (days = 30) => request<AutofillStats>(`/admin/autofill?days=${days}`),
    claudeBill: (refresh = false) =>
      request<ClaudeBill>(`/admin/claude-bill${refresh || forceFreshDepth > 0 ? "?refresh=true" : ""}`),
    keys: () => request<PlatformKeyStatus>("/admin/keys"),
    reports: () => request<JobReportRow[]>("/admin/reports"),
    sources: () =>
      request<{ sources: SourceHealth[]; quotas: SourceQuota[]; coverage?: SourceCoverage }>("/admin/sources"),
    catalog: () => request<CatalogResponse>("/admin/catalog"),
    addCatalog: (url: string, name = "") => request<CatalogCompany>("/admin/catalog", json("POST", { url, name })),
    setCatalogActive: (id: number, active: boolean) => request<{ ok: boolean }>(`/admin/catalog/${id}`, json("PATCH", { active })),
    removeCatalog: (id: number) => request<{ ok: boolean }>(`/admin/catalog/${id}`, { method: "DELETE" }),
    expenses: (month?: string) => request<ExpenseMonth>(`/admin/expenses${month ? `?month=${month}` : ""}`),
    addExpense: (e: Omit<Expense, "id" | "created_at">) => request<Expense>("/admin/expenses", json("POST", e)),
    removeExpense: (id: number) => request<{ ok: boolean }>(`/admin/expenses/${id}`, { method: "DELETE" }),
    sweepCatalog: () => request<{ started: boolean; sweeping: boolean }>("/admin/catalog/sweep", { method: "POST" }),
    addKnownCatalog: () => request<{ added: number; left: number }>("/admin/catalog/known", { method: "POST" }),
    discoverCatalog: () => request<{ started: boolean; running: boolean }>("/admin/catalog/discover", { method: "POST" }),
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
    jobRequests: (status: AdminJobRequest["status"] = "pending") =>
      request<{ items: AdminJobRequest[]; counts: Record<AdminJobRequest["status"], number> }>(
        `/admin/job-requests?status=${status}`,
      ),
    reviewJobRequest: (id: number, body: { approve: boolean; reason?: string; audience?: "match" | "all" }) =>
      request<{ ok: boolean; status: string; users?: number; delivered?: number }>(
        `/admin/job-requests/${id}`,
        json("POST", body),
      ),
    errors: () => request<AppErrorRow[]>("/admin/errors"),
    payments: (status = "", opts: { q?: string; pack?: string; days?: number } = {}) => {
      const sp = new URLSearchParams();
      if (status) sp.set("status", status);
      if (opts.q?.trim()) sp.set("q", opts.q.trim());
      if (opts.pack) sp.set("pack", opts.pack);
      if (opts.days && opts.days > 0) sp.set("days", String(opts.days));
      const qs = sp.toString();
      return request<AdminPayments>(`/admin/payments${qs ? `?${qs}` : ""}`);
    },
    sendErrorToAutofix: (fp: string) =>
      request<{ ok: boolean; issue_url: string }>(`/admin/errors/${fp}/autofix`, { method: "POST" }),
    resolveError: (fp: string) => request<{ ok: boolean }>(`/admin/errors/${fp}`, { method: "DELETE" }),
    resolveAllErrors: () => request<{ ok: boolean; cleared: number }>("/admin/errors", { method: "DELETE" }),
    removePostedJob: (id: number) => request<{ removed_from_lists: number }>(`/admin/jobs/${id}`, { method: "DELETE" }),
    runDailyNow: () => request<{ ok: boolean }>("/admin/auto-run", { method: "POST" }),
    saveKeys: (body: Partial<Record<PlatformKeyName, string>>) =>
      request<PlatformKeyStatus>("/admin/keys", json("PUT", body)),
    seoDashboard: () => request<SeoDashboardData>("/admin/seo/dashboard"),
    seoAudit: () => request<SeoAuditRunResult>("/admin/seo/audit", { method: "POST" }),
    seoGlobal: () => request<SeoGlobalConfig>("/admin/seo/global"),
    saveSeoGlobal: (body: Partial<SeoGlobalConfig>) => request<SeoGlobalConfig>("/admin/seo/global", json("PUT", body)),
    seoSitemapPreview: () => request<SitemapPreviewData>("/admin/seo/sitemap-preview"),
    cmsPages: () => request<{ pages: CmsPage[] }>("/admin/cms/pages"),
    cmsPage: (id: number) => request<CmsPage>(`/admin/cms/pages/${id}`),
    createCmsPage: (body: Partial<CmsPage>) => request<CmsPage>("/admin/cms/pages", json("POST", body)),
    updateCmsPage: (id: number, body: Partial<CmsPage> & { create_redirect_on_slug_change?: boolean }) =>
      request<CmsPage>(`/admin/cms/pages/${id}`, json("PUT", body)),
    deleteCmsPage: (id: number) => request<{ ok: boolean }>(`/admin/cms/pages/${id}`, { method: "DELETE" }),
    auditCmsPage: (id: number) => request<CmsAuditReport>(`/admin/cms/pages/${id}/audit`, { method: "POST" }),
    cmsNav: () => request<{ items: CmsNavItem[] }>("/admin/cms/nav"),
    createCmsNav: (body: Partial<CmsNavItem>) => request<CmsNavItem>("/admin/cms/nav", json("POST", body)),
    updateCmsNav: (id: number, body: Partial<CmsNavItem>) => request<CmsNavItem>(`/admin/cms/nav/${id}`, json("PUT", body)),
    deleteCmsNav: (id: number) => request<{ ok: boolean }>(`/admin/cms/nav/${id}`, { method: "DELETE" }),
    seoRedirects: () => request<{ redirects: SeoRedirect[] }>("/admin/seo/redirects"),
    createSeoRedirect: (body: Partial<SeoRedirect>) => request<SeoRedirect>("/admin/seo/redirects", json("POST", body)),
    updateSeoRedirect: (id: number, body: Partial<SeoRedirect>) =>
      request<SeoRedirect>(`/admin/seo/redirects/${id}`, json("PUT", body)),
    deleteSeoRedirect: (id: number) => request<{ ok: boolean }>(`/admin/seo/redirects/${id}`, { method: "DELETE" }),
    runPageSpeed: (url: string) =>
      request<PageSpeedAnalysisResult>("/admin/integrations/pagespeed", json("POST", { url })),
    ga4Report: (days = 30) => request<Ga4ReportResult>(`/admin/integrations/ga4-report?days=${days}`),
    searchConsoleStatus: () => request<SearchConsoleStatusResult>("/admin/integrations/search-console"),
    submitSearchConsoleSitemap: () =>
      request<{ ok: boolean; submitted: string }>("/admin/integrations/search-console/submit-sitemap", {
        method: "POST",
      }),
    submitIndexNow: (urls?: string[]) =>
      request<{ ok: boolean; status_code: number; submitted_count: number; key_location: string }>(
        "/admin/integrations/indexnow",
        json("POST", urls ? { urls } : {}),
      ),
    blogPosts: (postType = "") =>
      request<{ posts: CmsPost[]; categories: string[] }>(
        `/admin/blog/posts${postType ? `?post_type=${encodeURIComponent(postType)}` : ""}`,
      ),
    blogPost: (id: number) => request<CmsPost>(`/admin/blog/posts/${id}`),
    createBlogPost: (body: Partial<CmsPost>) => request<CmsPost>("/admin/blog/posts", json("POST", body)),
    seedStarterGuides: () =>
      request<{ created: number; skipped: number; slugs: string[] }>("/admin/blog/seed-guides", { method: "POST" }),
    updateBlogPost: (id: number, body: Partial<CmsPost> & { create_redirect_on_slug_change?: boolean }) =>
      request<CmsPost>(`/admin/blog/posts/${id}`, json("PUT", body)),
    setBlogPostsStatus: (ids: number[], status: "draft" | "published") =>
      request<{ updated: number }>("/admin/blog/posts/status", json("POST", { ids, status })),
    deleteBlogPost: (id: number) => request<{ ok: boolean }>(`/admin/blog/posts/${id}`, { method: "DELETE" }),
    aiBlogTopics: (body: { post_type: "blog" | "news"; audience: string; seed_topic: string; count?: number }) =>
      request<{ source: "ai" | "curated_template"; provider?: string; note?: string; topics: BlogAiTopic[] }>(
        "/admin/blog/ai/topics",
        json("POST", body),
      ),
    aiBlogDraft: (body: Record<string, unknown>) =>
      request<{ post: CmsPost; verify: string[]; model: string; market: { role: string; sample: number } | null }>(
        "/admin/blog/ai/draft",
        json("POST", body),
      ),
    aiBlogPrompt: (body: Record<string, unknown>) =>
      request<{ prompt: string }>("/admin/blog/ai/prompt", json("POST", body)),
    aiExtractBlogSeo: (body: { content_html: string; title?: string; post_type?: "blog" | "news" }) =>
      request<BlogExtractSeoResult>("/admin/blog/ai/extract-seo", json("POST", body)),
    mediaList: () => request<{ items: CmsMediaItem[] }>("/admin/media"),
    uploadMedia: (file: File, altText = "") => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("alt_text", altText);
      return request<CmsMediaItem>("/admin/media/upload", { method: "POST", body: fd });
    },
    deleteMedia: (id: number) => request<{ ok: boolean }>(`/admin/media/${id}`, { method: "DELETE" }),
    contactMessages: (status: ContactMessageStatus | "" = "") =>
      request<ContactMessagesResponse>(`/admin/contact-messages${status ? `?status=${encodeURIComponent(status)}` : ""}`),
    updateContactMessage: (id: number, patch: { status?: ContactMessageStatus; admin_note?: string }) =>
      request<ContactMessage>(`/admin/contact-messages/${id}`, json("PATCH", patch)),
    deleteContactMessage: (id: number) =>
      request<{ ok: boolean }>(`/admin/contact-messages/${id}`, { method: "DELETE" }),
  },
};
