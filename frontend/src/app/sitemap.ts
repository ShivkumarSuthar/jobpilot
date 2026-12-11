import type { MetadataRoute } from "next";
import { fetchJobMarketSitemap, fetchPublicBootstrap } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";

// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [boot, market] = await Promise.all([fetchPublicBootstrap(), fetchJobMarketSitemap()]);
  if (boot) {
    // Job-market pages come from their own endpoint (kept out of the bootstrap the middleware reads).
    const seen = new Set(boot.sitemap.map((e) => e.url));
    return [...boot.sitemap, ...market.filter((e) => !seen.has(e.url))].map((entry) => ({
      url: entry.url,
      lastModified: entry.lastModified ? new Date(entry.lastModified) : new Date(),
      changeFrequency: entry.changeFrequency,
      priority: entry.priority,
    }));
  }

  // Fallback when backend API is unavailable during build/startup
  const now = new Date();
  const pages: { path: string; priority: number; freq: "daily" | "weekly" | "monthly" | "yearly" }[] = [
    { path: "/", priority: 1, freq: "weekly" },
    { path: "/features", priority: 0.9, freq: "monthly" },
    { path: "/how-it-works", priority: 0.9, freq: "monthly" },
    { path: "/why-no-interview-calls", priority: 0.9, freq: "monthly" },
    { path: "/ai-resume-job-matching", priority: 0.9, freq: "monthly" },
    { path: "/ai-resume-tailoring", priority: 0.9, freq: "monthly" },
    { path: "/recruiter-outreach", priority: 0.9, freq: "monthly" },
    { path: "/profile-optimizer", priority: 0.9, freq: "monthly" },
    { path: "/job-application-tracker", priority: 0.9, freq: "monthly" },
    { path: "/pricing", priority: 0.9, freq: "monthly" },
    { path: "/chrome-extension", priority: 0.9, freq: "monthly" },
    { path: "/blog", priority: 0.9, freq: "daily" },
    { path: "/guides", priority: 0.9, freq: "weekly" },
    { path: "/resume-builder", priority: 0.9, freq: "monthly" },
    { path: "/resume-score", priority: 0.9, freq: "monthly" },
    { path: "/resume-keyword-checker", priority: 0.9, freq: "monthly" },
    { path: "/fake-job-checker", priority: 0.9, freq: "monthly" },
    { path: "/ats-resume-checker", priority: 0.9, freq: "monthly" },
    { path: "/linkedin-profile-checker", priority: 0.9, freq: "monthly" },
    { path: "/about", priority: 0.7, freq: "monthly" },
    { path: "/careers", priority: 0.7, freq: "weekly" },
    { path: "/contact", priority: 0.4, freq: "yearly" },
    { path: "/privacy", priority: 0.3, freq: "yearly" },
    { path: "/terms", priority: 0.3, freq: "yearly" },
    { path: "/refund-policy", priority: 0.3, freq: "yearly" },
    { path: "/security", priority: 0.4, freq: "yearly" },
    { path: "/status", priority: 0.3, freq: "daily" },
  ];
  return pages.map((p) => ({
    url: `${SITE_URL}${p.path}`,
    lastModified: now,
    changeFrequency: p.freq,
    priority: p.priority,
  }));
}
