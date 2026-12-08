import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

export default function nextConfig(phase: string): NextConfig {
  const distDir =
    process.env.NEXT_DIST_DIR || (phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : undefined);

  return {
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
    experimental: { proxyTimeout: 300_000 },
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
      return [
        {
          source: "/(.*)",
          headers: [
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "X-Frame-Options", value: "DENY" },
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          ],
        },
      ];
    },
  };
}
