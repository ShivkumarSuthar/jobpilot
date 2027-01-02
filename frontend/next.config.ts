import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";

// 127.0.0.1, not "localhost": on Windows "localhost" tries IPv6 (::1) first, uvicorn listens on IPv4 only, and
// every server-side fetch and /api proxy call then waits ~2 s before falling back (pages took 8-9 s locally).
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

/* Content-Security-Policy: which sites the pages may load code, frames and data from, so injected HTML can't pull in
   a stranger's script. Allowed: our own origin (the API is proxied at /api), Razorpay Checkout, Google Tag Manager /
   GA4 and Microsoft Clarity (admin's analytics). 'unsafe-inline' scripts: Next.js and the analytics snippets are
   inline. A tag added inside GTM that loads from another site needs its host in CSP_EXTRA_HOSTS (space-separated). */
const EXTRA = process.env.CSP_EXTRA_HOSTS ?? "";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"} https://checkout.razorpay.com https://www.googletagmanager.com https://www.google-analytics.com https://*.clarity.ms ${EXTRA}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://*.razorpay.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.clarity.ms ${EXTRA}`,
  "frame-src 'self' blob: data: https://*.razorpay.com https://www.googletagmanager.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ").replace(/ +/g, " ");

/* The project keeps its settings in backend/.env.<mode>; Next.js only reads frontend/.env*. Read the brand
   variant (NEXT_PUBLIC_PALETTE, see src/lib/palette.ts) from there too, unless it is already set. */
function backendEnv(key: string, dev: boolean): string | undefined {
  if (process.env[key]) return process.env[key]!.trim();
  const file = path.join(__dirname, "..", "backend", dev ? ".env.development" : ".env.production");
  if (!existsSync(file)) return undefined;
  const m = readFileSync(file, "utf8").match(new RegExp(`^[ \t]*${key}[ \t]*=[ \t]*([^\r\n#]*)`, "m"));
  const v = m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
  return v || undefined;
}

export default function nextConfig(phase: string): NextConfig {
  // On a hosted build (Vercel, CI), a missing address would quietly point every /api call, canonical URL, sitemap
  // and OpenGraph tag at localhost. Fail the build instead.
  if (phase === PHASE_PRODUCTION_BUILD && (process.env.VERCEL || process.env.CI)) {
    const missing = ["BACKEND_URL", "NEXT_PUBLIC_SITE_URL"].filter(
      (k) => !process.env[k] || /localhost|127\.0\.0\.1/.test(process.env[k]!),
    );
    if (missing.length) {
      throw new Error(`Set ${missing.join(" and ")} to the live addresses before building for production.`);
    }
  }
  const distDir =
    process.env.NEXT_DIST_DIR || (phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : undefined);

  const palette = backendEnv("NEXT_PUBLIC_PALETTE", phase === PHASE_DEVELOPMENT_SERVER);

  return {
    ...(palette ? { env: { NEXT_PUBLIC_PALETTE: palette } } : {}),
    // The repo root has its own package.json (for `npm run dev`); pin tracing to this app.
    outputFileTracingRoot: path.join(__dirname),
    // Self-contained server build for Docker (node server.js); no effect on `npm run dev`.
    output: "standalone",
    // The extension download route zips these files at request time; ship them with the standalone server.
    outputFileTracingIncludes: { "/extension/download": ["./extension/**/*"] },
    // Isolate `next dev` into `.next-dev` so `next build` (`.next`) never corrupts a running dev server.
    ...(distDir ? { distDir } : {}),
    // Hide the floating Next.js dev badge; it overlaps the sidebar.
    devIndicators: false,
    // Disable streaming metadata so notFound() on dynamic catch-all/blog routes sends true HTTP 404 (not soft-200).
    htmlLimitedBots: /.*/,
    // The /api proxy below cuts a request at 30s by default ("socket hang up" -> Internal Server Error).
    // AI work (tailored resume, cover letter, mail) can take a few minutes: give it 5.
    experimental: {
      proxyTimeout: 300_000,
      // A page opened before is drawn from memory: the app's pages hold no data of their own (each card asks the API), so
      // asking the server for the same empty page again only made the click and the address wait.
      staleTimes: { dynamic: 300, static: 1800 },
    },
    // Browser calls /api/* on the Next.js server, which forwards to FastAPI.
    // Same origin for the browser -> no CORS issues, backend URL stays server-side.
    async rewrites() {
      return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
    },
    async redirects() {
      return [
        { source: "/privacy-policy", destination: "/privacy", permanent: true },
        { source: "/terms-of-service", destination: "/terms", permanent: true },
        { source: "/tos", destination: "/terms", permanent: true },
        { source: "/refunds", destination: "/refund-policy", permanent: true },
        { source: "/career", destination: "/careers", permanent: true },
      ];
    },
    async headers() {
      const noIndexAsset = [{ key: "X-Robots-Tag", value: "noindex, noarchive" }];
      return [
        {
          source: "/(.*)",
          headers: [
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "X-Frame-Options", value: "DENY" },
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
            { key: "Content-Security-Policy", value: CSP },
          ],
        },
        { source: "/og-image", headers: noIndexAsset },
        { source: "/og-image/:path*", headers: noIndexAsset },
        { source: "/opengraph-image", headers: noIndexAsset },
        { source: "/twitter-image", headers: noIndexAsset },
        { source: "/manifest.webmanifest", headers: noIndexAsset },
        { source: "/apple-icon", headers: noIndexAsset },
        { source: "/favicon.ico", headers: noIndexAsset },
        { source: "/icon.svg", headers: noIndexAsset },
        { source: "/blog/rss.xml", headers: [{ key: "X-Robots-Tag", value: "noindex, follow" }] },
      ];
    },
  };
}
