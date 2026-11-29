import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// AI assistants that answer questions from the web (ChatGPT, Perplexity, Claude, Gemini, Copilot...). Named so
// they're welcome on the public pages even where a host blocks unknown bots by default.
const AI_CRAWLERS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Perplexity-User", "ClaudeBot", "Claude-User",
  "Claude-SearchBot", "Google-Extended", "Applebot-Extended", "Bingbot", "CCBot", "meta-externalagent",
];

// Public pages are indexed. The logged-in app (dashboard, jobs, settings, admin, API) is not.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: ["*", ...AI_CRAWLERS],
        allow: ["/", "/resume-score", "/contact", "/privacy", "/terms", "/refund-policy", "/login", "/signup"],
        disallow: ["/api/", "/dashboard", "/admin", "/jobs", "/tracker", "/settings", "/portals", "/guide", "/score", "/share", "/print/", "/reset-password", "/verify-email", "/forgot-password", "/extension/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
