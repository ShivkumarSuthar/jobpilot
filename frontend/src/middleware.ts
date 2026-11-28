import { NextResponse, type NextRequest } from "next/server";

// Only for logged-out visitors (a logged-in user is sent to the dashboard).
const AUTH_PAGES = ["/welcome", "/login", "/signup", "/forgot-password"];
// Work either way: the link in an email may be opened while logged in or not.
const OPEN_PAGES = ["/reset-password", "/verify-email", "/privacy", "/terms", "/resume-score", "/contact",
  "/refund-policy", "/extension/download"];

const SEO_FILES = ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/icon.svg", "/apple-icon",
  "/opengraph-image", "/favicon.ico"];

/**
 * Fast redirect for logged-out visitors. This only checks that a session cookie exists;
 * the backend verifies the token on every API call, so a fake cookie gets nothing.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has("session");
  // Search engines and link previews must reach these without logging in.
  if (SEO_FILES.some((p) => pathname === p || pathname.startsWith(p))) return NextResponse.next();
  if (OPEN_PAGES.some((p) => pathname.startsWith(p))) return NextResponse.next();
  const isPublic = AUTH_PAGES.some((p) => pathname.startsWith(p));

  if (!hasSession && !isPublic) {
    // The home page explains the product to new visitors; deeper links go to login and come back after.
    if (pathname === "/") return NextResponse.redirect(new URL("/welcome", req.url));
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  if (hasSession && isPublic) {
    return NextResponse.redirect(new URL("/", req.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except API proxy, Next internals and static files.
  matcher: ["/((?!api|_next|favicon.ico|.*\\..*).*)"],
};
