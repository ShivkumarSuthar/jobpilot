/**
 * Extension-only web mode.
 * When true, regular users stay on the Chrome extension + public pages + /account (for Sparks,
 * billing history, phone/email/2FA checks, data export and account deletion) and /extension/pay.
 * All web-app code (/dashboard, /jobs, /tracker, /score, /portals, /share, /guide, /settings)
 * stays intact in the repo. The mode is off unless NEXT_PUBLIC_EXTENSION_ONLY=true.
 */
// Off by default since 2026-12-19 (user: the full web app is back, as before). NEXT_PUBLIC_EXTENSION_ONLY=true
// turns extension-only mode on again.
export const EXTENSION_ONLY = process.env.NEXT_PUBLIC_EXTENSION_ONLY === "true";

/** Authenticated web-app prefixes hidden from non-admin users in EXTENSION_ONLY mode. */
export const WEB_APP_PREFIXES = [
  "/dashboard",
  "/jobs",
  "/tracker",
  "/score",
  "/portals",
  "/auto-apply",
  "/share",
  "/guide",
  "/settings",
  "/print",
] as const;

export function isWebAppPath(pathname: string): boolean {
  return WEB_APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export const HOME_AFTER_LOGIN = EXTENSION_ONLY ? "/account" : "/dashboard";
