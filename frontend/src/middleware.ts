import { NextResponse, type NextRequest } from "next/server";

// Only for logged-out visitors (a logged-in user is sent to the dashboard).
const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];
// Work either way: the link in an email may be opened while logged in or not.
const OPEN_PAGES = ["/reset-password", "/verify-email"];

/**
 * Fast redirect for logged-out visitors. This only checks that a session cookie exists;
 * the backend verifies the token on every API call, so a fake cookie gets nothing.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has("session");
  if (OPEN_PAGES.some((p) => pathname.startsWith(p))) return NextResponse.next();
  const isPublic = AUTH_PAGES.some((p) => pathname.startsWith(p));

  if (!hasSession && !isPublic) {
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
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
