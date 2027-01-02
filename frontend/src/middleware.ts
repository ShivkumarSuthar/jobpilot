import { NextResponse, type NextRequest } from "next/server";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN, isWebAppPath } from "@/lib/siteMode";

// Only for logged-out visitors (a logged-in user is sent to the dashboard).
const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];
// Work either way: the landing page (`/`) and email/legal links work whether logged in or not.
const OPEN_PAGES = [
  "/welcome",
  "/talent",
  "/features",
  "/ai-resume-job-matching",
  "/ai-resume-tailoring",
  "/recruiter-outreach",
  "/naukri-auto-apply",
  "/linkedin-easy-apply-autofill",
  "/best-ai-job-search-tools-india",
  "/profile-optimizer",
  "/job-application-tracker",
  "/pricing",
  "/chrome-extension",
  "/about",
  "/reset-password",
  "/verify-email",
  "/unsubscribe",
  "/email-reply",
  "/privacy",
  "/terms",
  "/security",
  "/status",
  "/resume-score",
  "/resume-builder",
  "/resume-keyword-checker",
  "/fake-job-checker",
  "/ats-resume-checker",
  "/resume-bullet-checker",
  "/resume-length-checker",
  "/naukri-profile-checker",
  "/fresher-resume-checker",
  "/linkedin-profile-checker",
  "/blog",
  "/authors",
  "/jobs-in",
  "/resume-keywords",
  "/compare",
  "/guides",
  "/contact",
  "/refund-policy",
  "/extension/download",
  "/extension/pay",
  "/extension/signed-in",
];

const SEO_FILES = [
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/icon.svg",
  "/apple-icon",
  "/opengraph-image",
  "/og-image",
  "/favicon.ico",
  "/llms.txt",
  "/llms-full.txt",
  "/indexnow-key.txt",
];

const APP_PRIVATE_PREFIXES = [
  "/onboarding",
  "/dashboard",
  "/jobs",
  "/tracker",
  "/settings",
  "/account",
  "/score",
  "/portals",
  "/share",
  "/guide",
  "/admin",
  "/print",
  "/extension/continue", // after the login back here, then back to the extension (lib/fromExtension.ts)
];

type RedirectRule = { source_path: string; destination_url: string; status_code: 301 | 302 };
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
let cachedBootstrap: { redirects: RedirectRule[]; cmsSlugs: Set<string>; loaded: boolean } = {
  redirects: [],
  cmsSlugs: new Set(),
  loaded: false,
};
let cacheExpiresAt = 0;

async function getBootstrap(): Promise<{ redirects: RedirectRule[]; cmsSlugs: Set<string>; loaded: boolean }> {
  const now = Date.now();
  if (now < cacheExpiresAt) return cachedBootstrap;
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/seo/middleware-bootstrap`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        redirects?: RedirectRule[];
        slugs?: string[];
        pages?: Array<{ slug: string; status?: string; is_public?: boolean }>;
      };
      const slugs = new Set<string>();
      if (Array.isArray(data.slugs)) {
        for (const s of data.slugs) {
          if (s) slugs.add(s.toLowerCase());
        }
      } else if (Array.isArray(data.pages)) {
        for (const p of data.pages) {
          if (p.slug && p.status === "published" && p.is_public !== false) {
            slugs.add(p.slug.toLowerCase());
          }
        }
      }
      cachedBootstrap = {
        redirects: Array.isArray(data.redirects) ? data.redirects : [],
        cmsSlugs: slugs,
        loaded: true,
      };
      cacheExpiresAt = now + 300_000;
    } else {
      cacheExpiresAt = now + 30_000;
    }
  } catch {
    cacheExpiresAt = now + 30_000;
  }
  return cachedBootstrap;
}

/**
 * Enforce CMS SEO redirects (301/302) server-side, normalize trailing slashes,
 * and protect authenticated app routes from unauthenticated visitors.
 */
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // Canonicalize www -> apex domain (308) so search engines only index the primary host.
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.hostname || "")
    .split(":")[0]
    .toLowerCase();
  if (host.startsWith("www.") && host !== "www.localhost") {
    const target = req.nextUrl.clone();
    target.protocol = "https:";
    target.host = host.slice(4);
    target.port = "";
    return NextResponse.redirect(target, { status: 308 });
  }

  // extension.<domain> shows only the extension landing page (same deploy). Every other path (login, pay,
  // account, tools) goes to the main domain, so there is one login cookie and one copy of each page for search.
  if (host.startsWith("extension.")) {
    if (pathname === "/") return NextResponse.rewrite(new URL("/chrome-extension", req.url));
    const target = req.nextUrl.clone();
    target.protocol = "https:";
    target.host = host.slice("extension.".length);
    target.port = "";
    return NextResponse.redirect(target, { status: 308 });
  }

  if (SEO_FILES.some((p) => pathname === p || pathname.startsWith(p))) return NextResponse.next();

  // Trailing slash consistency on non-root public/app paths
  if (pathname.length > 1 && pathname.endsWith("/")) {
    const clean = new URL(pathname.replace(/\/+$/, "") + search, req.url);
    return NextResponse.redirect(clean, { status: 308 });
  }

  // Server-side SEO redirects
  const normPath = pathname.toLowerCase();
  const isProtectedSystem =
    normPath === "/" ||
    normPath.startsWith("/api/") ||
    normPath.startsWith("/_next/") ||
    APP_PRIVATE_PREFIXES.some((p) => normPath === p || normPath.startsWith(`${p}/`));

  let bootstrap: { redirects: RedirectRule[]; cmsSlugs: Set<string>; loaded: boolean } = {
    redirects: [],
    cmsSlugs: new Set(),
    loaded: false,
  };
  if (!isProtectedSystem) {
    bootstrap = await getBootstrap();
    const match = bootstrap.redirects.find((r) => r.source_path === normPath);
    if (match) {
      const dest = match.destination_url;
      const targetUrl = dest.startsWith("http")
        ? new URL(dest)
        : new URL(dest + (dest.includes("?") ? "" : search), req.url);
      if (targetUrl.pathname.toLowerCase() !== normPath || targetUrl.origin !== req.nextUrl.origin) {
        // Record hit asynchronously without delaying redirect response
        fetch(`${BACKEND_URL}/api/public/seo/redirect-hit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source_path: normPath }),
          signal: AbortSignal.timeout(800),
        }).catch(() => {});
        return NextResponse.redirect(targetUrl, { status: match.status_code === 302 ? 302 : 301 });
      }
    }
  }

  const hasSession = req.cookies.has("session");
  if (pathname === "/" || pathname === "/not-found-page") return NextResponse.next();
  if (OPEN_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  const isPublic = AUTH_PAGES.some((p) => pathname.startsWith(p));
  const sessionExpired = req.nextUrl.searchParams.get("expired") === "1";
  const isPrivateAppRoute = APP_PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!isPublic && !isPrivateAppRoute && bootstrap.loaded && !bootstrap.cmsSlugs.has(normPath)) {
    return NextResponse.rewrite(new URL("/not-found-page", req.url), { status: 404 });
  }

  if (!hasSession && !isPublic) {
    if (!isPrivateAppRoute) return NextResponse.next();

    if (EXTENSION_ONLY && isWebAppPath(pathname)) {
      return NextResponse.redirect(new URL("/chrome-extension", req.url));
    }
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  if (hasSession && isPublic) {
    // Coming from a backend 401 redirect: clear the stale session cookie and show /login instead of looping.
    if (sessionExpired) {
      const res = NextResponse.next();
      res.cookies.delete("session");
      return res;
    }
    return NextResponse.redirect(new URL(HOME_AFTER_LOGIN, req.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except API proxy, Next internals, the backend's refresh call and static files.
  matcher: ["/((?!api|_next|site-refresh$|favicon.ico|.*\\..*).*)"],
};
