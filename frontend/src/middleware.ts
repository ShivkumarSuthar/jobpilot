import { NextResponse, type NextRequest } from "next/server";

// Only for logged-out visitors (a logged-in user is sent to the dashboard).
const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];
// Work either way: the landing page (`/`) and email/legal links work whether logged in or not.
const OPEN_PAGES = [
  "/welcome",
  "/features",
  "/pricing",
  "/chrome-extension",
  "/about",
  "/reset-password",
  "/verify-email",
  "/unsubscribe",
  "/privacy",
  "/terms",
  "/resume-score",
  "/resume-builder",
  "/blog",
  "/contact",
  "/refund-policy",
  "/extension/download",
];

const SEO_FILES = [
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/icon.svg",
  "/apple-icon",
  "/opengraph-image",
  "/favicon.ico",
  "/llms.txt",
  "/indexnow-key.txt",
];

const APP_PRIVATE_PREFIXES = [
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
];

type RedirectRule = { source_path: string; destination_url: string; status_code: 301 | 302 };
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";
let cachedRedirects: RedirectRule[] = [];
let cacheExpiresAt = 0;

async function getRedirects(): Promise<RedirectRule[]> {
  const now = Date.now();
  if (now < cacheExpiresAt) return cachedRedirects;
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/seo/bootstrap`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1000),
    });
    if (res.ok) {
      const data = (await res.json()) as { redirects?: RedirectRule[] };
      cachedRedirects = Array.isArray(data.redirects) ? data.redirects : [];
      cacheExpiresAt = now + 15_000;
    }
  } catch {
    cacheExpiresAt = now + 5_000;
  }
  return cachedRedirects;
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

  if (!isProtectedSystem) {
    const rules = await getRedirects();
    const match = rules.find((r) => r.source_path === normPath);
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
  if (pathname === "/") return NextResponse.next();
  if (OPEN_PAGES.some((p) => pathname.startsWith(p))) return NextResponse.next();
  const isPublic = AUTH_PAGES.some((p) => pathname.startsWith(p));
  const sessionExpired = req.nextUrl.searchParams.get("expired") === "1";

  if (!hasSession && !isPublic) {
    // Only require authentication for known private app/admin routes so custom CMS routes or unknown URLs resolve normally (200 or 404).
    const isPrivateAppRoute = APP_PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (!isPrivateAppRoute) return NextResponse.next();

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
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except API proxy, Next internals and static files.
  matcher: ["/((?!api|_next|favicon.ico|.*\\..*).*)"],
};
