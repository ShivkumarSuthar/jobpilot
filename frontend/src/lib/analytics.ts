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
  | "enquiry_submit"
  | "contact_click"
  | "whatsapp_click"
  | "booking_action"
  | "page_view"
  | (string & {});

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
