import path from "node:path";
import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // The repo root has its own package.json (for `npm run dev`); pin tracing to this app.
  outputFileTracingRoot: path.join(__dirname),
  // Production build and dev server use separate folders. Sharing one made `next dev`
  // serve 404s after a `next build` (seen on 25 Nov).
  distDir: process.env.NODE_ENV === "production" ? ".next-prod" : ".next",
  // Hide the floating Next.js dev badge; it overlaps the sidebar.
  devIndicators: false,
  // Browser calls /api/* on the Next.js server, which forwards to FastAPI.
  // Same origin for the browser -> no CORS issues, backend URL stays server-side.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};

export default nextConfig;
