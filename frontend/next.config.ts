import path from "node:path";
import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // The repo root has its own package.json (for `npm run dev`); pin tracing to this app.
  outputFileTracingRoot: path.join(__dirname),
  // Self-contained server build for Docker (node server.js); no effect on `npm run dev`.
  output: "standalone",
  // The extension download route zips these files at request time; ship them with the standalone server.
  outputFileTracingIncludes: { "/extension/download": ["./extension/**/*"] },
  // A second dev server (e.g. a test copy on another port) needs its own build folder, or it breaks the first.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Hide the floating Next.js dev badge; it overlaps the sidebar.
  devIndicators: false,
  // Browser calls /api/* on the Next.js server, which forwards to FastAPI.
  // Same origin for the browser -> no CORS issues, backend URL stays server-side.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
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

export default nextConfig;
