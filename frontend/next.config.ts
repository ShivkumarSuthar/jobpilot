import path from "node:path";
import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // The repo root has its own package.json (for `npm run dev`); pin tracing to this app.
  outputFileTracingRoot: path.join(__dirname),
  // Self-contained server build for Docker (node server.js); no effect on `npm run dev`.
  output: "standalone",
  // Hide the floating Next.js dev badge; it overlaps the sidebar.
  devIndicators: false,
  // Browser calls /api/* on the Next.js server, which forwards to FastAPI.
  // Same origin for the browser -> no CORS issues, backend URL stays server-side.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};

export default nextConfig;
