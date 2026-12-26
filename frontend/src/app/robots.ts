import type { MetadataRoute } from "next";
import { fetchPublicBootstrap } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";

// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;

const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Perplexity-User",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "Google-Extended",
  "Applebot",
  "Applebot-Extended",
  "Bingbot",
  "DuckDuckBot",
  "YouBot",
  "MojeekBot",
  "Yandex",
  "CCBot",
  "meta-externalagent",
];

const DEFAULT_ALLOW = [
  "/",
  "/features",
  "/how-it-works",
  "/why-no-interview-calls",
  "/naukri-auto-apply",
  "/linkedin-easy-apply-autofill",
  "/best-ai-job-search-tools-india",
  "/ai-resume-job-matching",
  "/ai-resume-tailoring",
  "/recruiter-outreach",
  "/profile-optimizer",
  "/talent/",
  "/job-application-tracker",
  "/pricing",
  "/chrome-extension",
  "/about",
  "/blog",
  "/authors/",
  "/jobs-in",
  "/guides",
  "/resume-builder",
  "/resume-score",
  "/resume-keyword-checker",
  "/fake-job-checker",
  "/ats-resume-checker",
  "/resume-bullet-checker",
  "/resume-length-checker",
  "/naukri-profile-checker",
  "/fresher-resume-checker",
  "/linkedin-profile-checker",
  "/contact",
  "/privacy",
  "/terms",
  "/refund-policy",
  "/security",
  "/status",
  "/signup",
  "/llms.txt",
  "/llms-full.txt",
];
const DEFAULT_DISALLOW = [
  "/api/",
  "/dashboard",
  "/admin",
  "/jobs$", // the in-app job list only: a bare "/jobs" would also block the public /jobs-in pages
  "/jobs/",
  "/tracker",
  "/settings",
  "/account",
  "/portals",
  "/auto-apply",
  "/guide$", // the in-app guide only: a bare "/guide" would also block the public /guides pages
  "/guide/",
  "/score$",
  "/score/",
  "/share",
  "/print/",
  "/reset-password",
  "/verify-email",
  "/forgot-password",
  "/extension/",
  "/not-found-page",
];

function parseCustomDisallows(raw: string): { allow: string[]; disallow: string[] } {
  const allow: string[] = [];
  const disallow: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.split("#", 1)[0].trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (low.startsWith("disallow:")) {
      const val = clean.slice(9).trim();
      if (val && val !== "/" && val !== "/*" && !val.startsWith("/_next")) disallow.push(val);
    } else if (low.startsWith("allow:")) {
      const val = clean.slice(6).trim();
      if (val) allow.push(val);
    }
  }
  return { allow, disallow };
}

export default async function robots(): Promise<MetadataRoute.Robots> {
  const boot = await fetchPublicBootstrap();
  const r = boot?.robots;
  const custom = parseCustomDisallows(r?.custom_rules || "");
  const base = r?.base_url || SITE_URL;

  return {
    rules: [
      {
        userAgent: ["*", ...AI_CRAWLERS],
        allow: Array.from(new Set([...(r?.allow || DEFAULT_ALLOW), ...custom.allow])),
        disallow: Array.from(new Set([...(r?.disallow || DEFAULT_DISALLOW), ...custom.disallow])),
      },
    ],
    ...(r?.sitemap_url ? { sitemap: r.sitemap_url } : !r ? { sitemap: `${base}/sitemap.xml` } : {}),
    host: base,
  };
}
