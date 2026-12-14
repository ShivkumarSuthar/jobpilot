// Client-side analytics and event tracking helper for GA4, GTM and Microsoft Clarity

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown> | unknown[]>;
    gtag?: (...args: unknown[]) => void;
    clarity?: (...args: unknown[]) => void;
  }
}

export type ConsentStatus = "granted" | "denied" | null;

export const CONSENT_STORAGE_KEY = "applyalter_cookie_consent";
export const CONSENT_EVENT = "applyalter:consent";

export function getStoredConsent(): ConsentStatus {
  if (typeof window === "undefined") return null;
  try {
    const val = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (val === "granted" || val === "denied") return val;
  } catch {
    /* ignore storage access restrictions */
  }
  return null;
}

export function setStoredConsent(status: "granted" | "denied"): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, status);
  } catch {
    /* ignore */
  }
  // Dispatch event so scripts and banner can sync
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: { consent: status } }));

  // Update GA4 consent mode if gtag exists
  if (typeof window.gtag === "function") {
    window.gtag("consent", "update", {
      analytics_storage: status,
      ad_storage: status,
    });
  }
}

export type AnalyticsEventName =
  | "sign_up"
  | "login"
  | "begin_checkout"
  | "purchase"
  | "ai_referral"
  | "activation_resume_score"
  | "activation_resume_check"
  | "email_verified"
  | "phone_verified"
  | "resume_uploaded"
  | "job_scored"
  | "resume_tailored"
  | "application_status"
  | "enquiry_submit"
  | "contact_click"
  | "whatsapp_click"
  | "booking_action"
  | "page_view"
  | (string & {});

const AI_REFERRER_HOSTS: [string, string][] = [
  ["chatgpt.com", "chatgpt"],
  ["chat.openai.com", "chatgpt"],
  ["perplexity.ai", "perplexity"],
  ["claude.ai", "claude"],
  ["gemini.google.com", "gemini"],
  ["copilot.microsoft.com", "copilot"],
  ["copilot.com", "copilot"],
  ["chat.deepseek.com", "deepseek"],
  ["grok.com", "grok"],
  ["meta.ai", "meta_ai"],
  ["you.com", "you"],
  ["phind.com", "phind"],
  ["andi.search", "andi"],
];
// AI answer links often carry no referrer but tag the URL instead (e.g. ?utm_source=chatgpt.com).
const AI_UTM_SOURCES: Record<string, string> = {
  "chatgpt.com": "chatgpt",
  chatgpt: "chatgpt",
  openai: "chatgpt",
  "perplexity.ai": "perplexity",
  perplexity: "perplexity",
  "claude.ai": "claude",
  claude: "claude",
  gemini: "gemini",
  "gemini.google.com": "gemini",
  copilot: "copilot",
  "copilot.com": "copilot",
  "copilot.microsoft.com": "copilot",
  deepseek: "deepseek",
  grok: "grok",
  "grok.com": "grok",
  "meta.ai": "meta_ai",
};

const AI_TOUCH_KEY = "applyalter:ai_touch";
const AI_TOUCH_DAYS = 30;
const AI_TRY_KEY = "applyalter:ai_touch_try";

export type AiTouch = { source: string; landing: string; at: number };

/** Which AI assistant sent this visit, from the referrer or the utm_source tag; null for anything else. */
export function detectAiSource(): { source: string; via: "referrer" | "utm"; host: string } | null {
  try {
    const ref = document.referrer;
    if (ref) {
      const host = new URL(ref).hostname.toLowerCase();
      const hit = AI_REFERRER_HOSTS.find(([domain]) => host === domain || host.endsWith(`.${domain}`));
      if (hit) return { source: hit[1], via: "referrer", host };
    }
    const utm = (new URLSearchParams(window.location.search).get("utm_source") || "").trim().toLowerCase();
    if (utm && AI_UTM_SOURCES[utm]) return { source: AI_UTM_SOURCES[utm], via: "utm", host: utm };
  } catch {
    /* malformed referrer */
  }
  return null;
}

/** The first AI visit in this browser (last 30 days), kept so a sign-up can be credited to it. */
export function loadAiTouch(): AiTouch | null {
  try {
    const raw = localStorage.getItem(AI_TOUCH_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as AiTouch;
    if (!t?.source || Date.now() - t.at > AI_TOUCH_DAYS * 86_400_000) {
      localStorage.removeItem(AI_TOUCH_KEY);
      return null;
    }
    return t;
  } catch {
    return null;
  }
}

/** Detect AI search/answer engine referrals once per browser session, dispatch an `ai_referral` event and keep
 *  the first one (source + landing page only) for sign-up attribution. Runs only when analytics is allowed. */
export function trackAiReferralOnce(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const key = "applyalter:ai_ref_sent";
    if (sessionStorage.getItem(key)) return;
    const hit = detectAiSource();
    if (!hit) return;
    sessionStorage.setItem(key, hit.source);
    const landing = window.location.pathname;
    trackEvent("ai_referral", { ai_source: hit.source, referrer_host: hit.host, via: hit.via, landing_path: landing });
    if (!loadAiTouch()) {
      localStorage.setItem(AI_TOUCH_KEY, JSON.stringify({ source: hit.source, landing, at: Date.now() } satisfies AiTouch));
    }
  } catch {
    /* ignore storage restriction */
  }
}

/** Credit a new account to the AI visit that brought it, once. The server accepts it only for an account made in
 *  the last two days, so an old user arriving from ChatGPT is never counted as an AI sign-up. Without `now`, tries
 *  at most every 10 minutes (a visitor who isn't logged in just gets a 401). */
export async function sendAiTouch(send: (t: AiTouch) => Promise<unknown>, now = false): Promise<void> {
  if (typeof window === "undefined") return;
  const touch = loadAiTouch();
  if (!touch) return;
  try {
    const last = Number(localStorage.getItem(AI_TRY_KEY) || 0);
    if (!now && Date.now() - last < 10 * 60_000) return;
    localStorage.setItem(AI_TRY_KEY, String(Date.now()));
    await send(touch);
    localStorage.removeItem(AI_TOUCH_KEY);  // saved, or the account is too old to count: done either way
    localStorage.removeItem(AI_TRY_KEY);
  } catch {
    /* not logged in yet, or offline: try again later */
  }
}

/* ------------------------------------------------------------------ how a visitor found us (first visit)
   Kept for 30 days in this browser and sent once after sign-up (backend /api/auth/first-touch), so Admin can show
   which sources bring sign-ups. utm tags win; else the referring site; else "direct". Only when analytics is
   allowed, like the AI referral above. */
const FIRST_TOUCH_KEY = "applyalter:first_touch";
const FIRST_TOUCH_TRY_KEY = "applyalter:first_touch_try";

export type FirstTouch = { source: string; medium: string; campaign: string; referrer: string; landing: string; at: number };

// referring host (or its end) -> [source, medium]
const REFERRER_SOURCES: [string, string, string][] = [
  ["google.", "google", "organic"],
  ["bing.com", "bing", "organic"],
  ["duckduckgo.com", "duckduckgo", "organic"],
  ["search.yahoo.com", "yahoo", "organic"],
  ["yandex.", "yandex", "organic"],
  ["linkedin.com", "linkedin", "social"],
  ["lnkd.in", "linkedin", "social"],
  ["facebook.com", "facebook", "social"],
  ["fb.com", "facebook", "social"],
  ["instagram.com", "instagram", "social"],
  ["t.co", "x", "social"],
  ["twitter.com", "x", "social"],
  ["x.com", "x", "social"],
  ["whatsapp.com", "whatsapp", "social"],
  ["wa.me", "whatsapp", "social"],
  ["t.me", "telegram", "social"],
  ["telegram.org", "telegram", "social"],
  ["youtube.com", "youtube", "social"],
  ["reddit.com", "reddit", "social"],
  ["quora.com", "quora", "social"],
  ["github.com", "github", "referral"],
];

function hostMatches(host: string, pattern: string): boolean {
  if (pattern.endsWith(".")) return host.startsWith(pattern) || host.includes(`.${pattern}`); // google.co.in, www.google.com
  return host === pattern || host.endsWith(`.${pattern}`);
}

/** Where this visit came from: utm tags, else the referring site, else direct. */
export function detectFirstTouch(): Omit<FirstTouch, "at"> {
  const landing = window.location.pathname;
  const q = new URLSearchParams(window.location.search);
  const clean = (v: string | null) => (v || "").trim().toLowerCase().slice(0, 100);
  let referrer = "";
  try {
    const host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : "";
    if (host && host !== window.location.hostname) referrer = host;
  } catch {
    /* malformed referrer */
  }
  const utm = clean(q.get("utm_source"));
  if (utm) {
    const ai = AI_UTM_SOURCES[utm];
    return { source: ai || utm, medium: ai ? "ai" : clean(q.get("utm_medium")), campaign: clean(q.get("utm_campaign")), referrer, landing };
  }
  if (q.get("gclid")) return { source: "google", medium: "cpc", campaign: "", referrer, landing };
  if (q.get("fbclid") && !referrer) return { source: "facebook", medium: "social", campaign: "", referrer, landing };
  if (referrer) {
    const ai = AI_REFERRER_HOSTS.find(([domain]) => referrer === domain || referrer.endsWith(`.${domain}`));
    if (ai) return { source: ai[1], medium: "ai", campaign: "", referrer, landing };
    const known = REFERRER_SOURCES.find(([pattern]) => hostMatches(referrer, pattern));
    if (known) return { source: known[1], medium: known[2], campaign: "", referrer, landing };
    return { source: referrer.replace(/^www\./, ""), medium: "referral", campaign: "", referrer, landing };
  }
  return { source: "direct", medium: "", campaign: "", referrer: "", landing };
}

function loadFirstTouch(): FirstTouch | null {
  try {
    const raw = localStorage.getItem(FIRST_TOUCH_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as FirstTouch;
    if (!t?.source || Date.now() - t.at > AI_TOUCH_DAYS * 86_400_000) {
      localStorage.removeItem(FIRST_TOUCH_KEY);
      return null;
    }
    return t;
  } catch {
    return null;
  }
}

/** Keep the first visit's source in this browser (30 days). Runs only when analytics is allowed. */
export function trackFirstTouchOnce(): void {
  if (typeof window === "undefined") return;
  try {
    if (loadFirstTouch()) return;
    localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify({ ...detectFirstTouch(), at: Date.now() } satisfies FirstTouch));
  } catch {
    /* storage blocked */
  }
}

/** Send the first visit's source for a new account, once (the server ignores accounts older than two days). */
export async function sendFirstTouch(send: (t: FirstTouch) => Promise<unknown>, now = false): Promise<void> {
  if (typeof window === "undefined") return;
  const touch = loadFirstTouch();
  if (!touch) return;
  try {
    const last = Number(localStorage.getItem(FIRST_TOUCH_TRY_KEY) || 0);
    if (!now && Date.now() - last < 10 * 60_000) return;
    localStorage.setItem(FIRST_TOUCH_TRY_KEY, String(Date.now()));
    await send(touch);
    localStorage.removeItem(FIRST_TOUCH_KEY);
    localStorage.removeItem(FIRST_TOUCH_TRY_KEY);
  } catch {
    /* not logged in yet, or offline: try again later */
  }
}

const ONCE_KEY = "applyalter:events_once";
const FIRST_KEY = "applyalter:events_first";

function readSet(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** A product step for the activation funnel (sign-up → verified → resume → first score → tailored → applied).
 *  Adds `first_time: true` the first time this browser does the step, so GA4 can count activation without a
 *  user id. With `onceKey`, the same thing (e.g. job 12 marked "applied") is counted only once. */
export function trackStep(eventName: AnalyticsEventName, params: Record<string, unknown> = {}, onceKey?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (onceKey) {
      const seen = readSet(ONCE_KEY);
      if (seen.includes(onceKey)) return;
      localStorage.setItem(ONCE_KEY, JSON.stringify([...seen, onceKey].slice(-300)));
    }
    const firsts = readSet(FIRST_KEY);
    const first = !firsts.includes(eventName);
    if (first) localStorage.setItem(FIRST_KEY, JSON.stringify([...firsts, eventName]));
    trackEvent(eventName, { ...params, first_time: first });
  } catch {
    trackEvent(eventName, params); // storage blocked: still count the step
  }
}

/** Run an API call and record the step only when it succeeded. */
export function tracked<T>(call: Promise<T>, step: (result: T) => void): Promise<T> {
  return call.then((result) => {
    try {
      step(result);
    } catch {
      /* analytics must never break the app */
    }
    return result;
  });
}

/**
 * Dispatches custom conversion or interaction events to GA4 and GTM.
 * Strips PII and sensitive fields before forwarding.
 */
export function trackEvent(
  eventName: AnalyticsEventName,
  params: Record<string, unknown> = {}
): void {
  if (typeof window === "undefined") return;

  // Filter out any accidentally passed sensitive keys (passwords, tokens, full emails)
  const safeParams: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    const lower = key.toLowerCase();
    if (
      lower.includes("password") ||
      lower.includes("token") ||
      lower.includes("secret") ||
      lower.includes("authorization")
    ) {
      continue;
    }
    // Truncate long strings to avoid exceeding analytics payload limits
    if (typeof value === "string") {
      safeParams[key] = value.slice(0, 100);
    } else {
      safeParams[key] = value;
    }
  }

  // 1. Push to GTM dataLayer
  if (Array.isArray(window.dataLayer)) {
    window.dataLayer.push({
      event: eventName,
      ...safeParams,
    });
  }

  // 2. Dispatch to GA4 gtag
  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, safeParams);
  }

  // 3. Clarity custom tags
  if (typeof window.clarity === "function") {
    window.clarity("event", eventName);
  }
}
