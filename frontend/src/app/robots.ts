import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Public pages are indexed. The logged-in app (dashboard, jobs, settings, admin, API) is not.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/resume-score", "/contact", "/privacy", "/terms", "/refund-policy", "/login", "/signup"],
        disallow: ["/api/", "/dashboard", "/admin", "/jobs", "/tracker", "/settings", "/portals", "/guide", "/score", "/share", "/print/", "/reset-password", "/verify-email", "/forgot-password", "/extension/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
