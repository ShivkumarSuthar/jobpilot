import { NextResponse, type NextRequest } from "next/server";

// Only for logged-out visitors (a logged-in user is sent to the dashboard).
const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];
// Work either way: the landing page (`/`) and email/legal links work whether logged in or not.
const OPEN_PAGES = ["/welcome", "/reset-password", "/verify-email", "/privacy", "/terms", "/resume-score",
  "/resume-builder", "/contact", "/refund-policy", "/extension/download"];

const SEO_FILES = ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/icon.svg", "/apple-icon",
  "/opengraph-image", "/favicon.ico"];

/**
 * Fast redirect for logged-out visitors. This only checks that a session cookie exists;
 * the backend verifies the token on every API call, so a fake cookie gets nothing.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has("session");
  if (pathname === "/") return NextResponse.next();
  // Search engines and link previews must reach these without logging in.
  if (SEO_FILES.some((p) => pathname === p || pathname.startsWith(p))) return NextResponse.next();
  if (OPEN_PAGES.some((p) => pathname.startsWith(p))) return NextResponse.next();
  const isPublic = AUTH_PAGES.some((p) => pathname.startsWith(p));
  const sessionExpired = req.nextUrl.searchParams.get("expired") === "1";

  if (!hasSession && !isPublic) {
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
