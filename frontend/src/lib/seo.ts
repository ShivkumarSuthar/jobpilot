import type { Metadata } from "next";
import { SITE, SITE_URL, SOCIAL_LINKS } from "@/lib/site";
import type {
  CmsAuthor,
  CmsNavItem,
  CmsPage,
  CmsPost,
  EffectiveSeo,
  JobMarketCity,
  JobMarketIndex,
  JobMarketPage,
  Testimonial,
} from "@/lib/types";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

export interface PublicBootstrap {
  global: {
    brand_name: string;
    brand_palette?: string; // Admin -> Brand theme (riso | slate | forest), "" = .env default
    resolved_base_url: string;
    default_title: string;
    default_description: string;
    default_og_image: string;
    default_og_image_alt: string;
    default_language: string;
    default_index: boolean;
    default_follow: boolean;
    google_verification: string;
    bing_verification: string;
    indexnow_key?: string;
    ga4_measurement_id: string;
    gtm_container_id: string;
    clarity_project_id: string;
    cookie_consent_required: boolean;
    ga4_respect_consent: boolean;
    organization_graph: Record<string, unknown>[];
  };
  nav: CmsNavItem[];
  pages: Array<{
    id: number;
    slug: string;
    builtin_key: string | null;
    title: string;
    status: string;
    is_public: boolean;
    effective_seo: EffectiveSeo;
    structured_data: Record<string, unknown> | null;
  }>;
  redirects: Array<{
    source_path: string;
    destination_url: string;
    status_code: 301 | 302;
  }>;
  sitemap: Array<{
    url: string;
    lastModified: string;
    changeFrequency: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
    priority: number;
    slug: string;
    title: string;
  }>;
  robots: {
    base_url: string;
    sitemap_url: string | null;
    allow: string[];
    disallow: string[];
    custom_rules: string;
  };
}

/* Public pages are cached (ISR): a visitor or crawler gets the last good page at once, and Next.js rebuilds it in
   the background at most once a minute. Before this every page view waited on the backend ("no-store").
   Admin edits (SEO, pages, posts) show on the site within this many seconds. */
export const PUBLIC_REVALIDATE = 60;

/** The backend didn't answer (timeout or 5xx). Thrown by detail-page fetchers so that a backend hiccup keeps the
 *  cached page (or shows a temporary error) instead of telling Google the page no longer exists (404). */
export class BackendUnavailableError extends Error {
  constructor(url: string) {
    super(`Backend unavailable: ${url.replace(BACKEND_URL, "")}`);
    this.name = "BackendUnavailableError";
  }
}

export async function fetchPublicBootstrap(): Promise<PublicBootstrap | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/seo/bootstrap`, {
      next: { revalidate: PUBLIC_REVALIDATE },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicBootstrap;
  } catch {
    return null;
  }
}

/** null = no such page (404); throws BackendUnavailableError when the backend can't answer. */
export async function fetchPublicCmsPage(
  slug: string,
): Promise<{ page: CmsPage; global: PublicBootstrap["global"] } | null> {
  return fetchPublicJson(`${BACKEND_URL}/api/public/cms/page?slug=${encodeURIComponent(slug)}`, { strict: true });
}

export async function buildRouteMetadata(
  slug: string,
  fallback: { title: string; description: string; noindex?: boolean },
): Promise<Metadata> {
  const boot = await fetchPublicBootstrap();
  const matched = boot?.pages.find((p) => p.slug === slug);
  if (matched) {
    const eff = matched.effective_seo;
    const robots = fallback.noindex
      ? { ...(typeof eff.robots === "object" && eff.robots ? eff.robots : {}), index: false, follow: eff.robots?.follow ?? true }
      : eff.robots;
    return {
      title: { absolute: eff.title },
      description: eff.description,
      alternates: { canonical: eff.canonical_url },
      robots,
      openGraph: {
        type: "website",
        siteName: boot?.global.brand_name || SITE.name,
        title: eff.og_title,
        description: eff.og_description,
        url: eff.canonical_url,
        images: [{ url: eff.og_image, width: 1200, height: 630, alt: eff.og_image_alt }],
      },
      twitter: {
        card: "summary_large_image",
        title: eff.og_title,
        description: eff.og_description,
        images: [eff.og_image],
      },
    };
  }
  const base = boot?.global.resolved_base_url || SITE_URL;
  const canonical = slug === "/" ? `${base}/` : `${base}${slug}`;
  // A page Admin -> SEO doesn't list yet (e.g. /compare) still needs a share image: setting openGraph here
  // replaces the root layout's one, so without this the link shows no preview on WhatsApp, LinkedIn or X.
  // The card route draws the page's own title once Admin lists it, the brand card until then.
  const ogImage = `${base}/og-image?page=${encodeURIComponent(slug)}`;
  return {
    title: fallback.title,
    description: fallback.description,
    alternates: { canonical },
    ...(fallback.noindex ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: fallback.title,
      description: fallback.description,
      url: canonical,
      type: "website",
      images: [{ url: ogImage, width: 1200, height: 630, alt: fallback.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: fallback.title,
      description: fallback.description,
      images: [ogImage],
    },
  };
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildBreadcrumbJsonLd(
  items: { name: string; path: string }[],
  baseUrl: string = SITE_URL,
): Record<string, unknown> {
  const base = (baseUrl || SITE_URL).replace(/\/+$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: SITE.name, item: `${base}/` },
      ...items.map((item, idx) => ({
        "@type": "ListItem",
        position: idx + 2,
        name: item.name,
        item: item.path.startsWith("http") ? item.path : `${base}${item.path.startsWith("/") ? item.path : `/${item.path}`}`,
      })),
    ],
  };
}

export function buildSoftwareApplicationJsonLd(opts?: {
  name?: string;
  description?: string;
  path?: string;
  baseUrl?: string;
  operatingSystem?: string;
  installUrl?: string;
}): Record<string, unknown> {
  const base = (opts?.baseUrl || SITE_URL).replace(/\/+$/, "");
  const path = opts?.path ?? "/";
  const url = path === "/" ? `${base}/` : `${base}${path}`;
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: opts?.name || SITE.name,
    applicationCategory: "BusinessApplication",
    operatingSystem: opts?.operatingSystem || "Web, Chrome",
    url,
    ...(opts?.installUrl ? { installUrl: opts.installUrl } : {}),
    description: opts?.description || SITE.description,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "INR",
      description: "Free to start with welcome sparks; optional one-time UPI/card spark packs from Rs 99.",
    },
  };
}

/** Fetch a public endpoint (cached for PUBLIC_REVALIDATE seconds) with a 10s timeout and one retry.
 *  Returns null when the backend says the thing doesn't exist (4xx). When the backend can't answer (timeout,
 *  5xx): null for list pages, which have a fallback; `strict` (detail pages) throws BackendUnavailableError. */
async function fetchPublicJson<T>(url: string, opts: { strict?: boolean } = {}): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        next: { revalidate: PUBLIC_REVALIDATE },
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) return (await res.json()) as T;
      if (res.status < 500) return null;
    } catch {
      // Retry once on timeout or connection hiccup (e.g. cold start, ECONNRESET).
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  if (opts.strict) throw new BackendUnavailableError(url);
  return null;
}

/** List endpoints: null when unavailable, so the page can show its fallback. */
async function fetchPublicBlogJson<T>(url: string): Promise<T | null> {
  return fetchPublicJson<T>(url);
}

export async function fetchPublicBlogPosts(params?: {
  post_type?: string;
  category?: string;
  q?: string;
  limit?: number;
}): Promise<{ posts: CmsPost[]; categories: string[]; global: PublicBootstrap["global"] } | null> {
  const qs = new URLSearchParams();
  if (params?.post_type) qs.set("post_type", params.post_type);
  if (params?.category) qs.set("category", params.category);
  if (params?.q) qs.set("q", params.q);
  if (params?.limit) qs.set("limit", String(params.limit));
  const qStr = qs.toString() ? `?${qs.toString()}` : "";
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/blog/posts${qStr}`);
}

export interface PublicBlogPage {
  posts: CmsPost[];
  total: number;
  page: number;
  pages: number;
  per_page: number;
  topics: string[];
}

/** One page of live posts: optional topic, newest or oldest first. Used by /blog and the landing page. */
/** Reviews users allowed on the site and an admin approved (backend agent/feedback.py). [] when none / down. */
export async function fetchPublicTestimonials(): Promise<Testimonial[]> {
  return (await fetchPublicJson<Testimonial[]>(`${BACKEND_URL}/api/public/testimonials`)) ?? [];
}

export async function fetchPublicBlogPage(params: {
  topic?: string;
  sort?: "latest" | "oldest";
  page?: number;
  perPage?: number;
}): Promise<PublicBlogPage | null> {
  const qs = new URLSearchParams({
    page: String(params.page ?? 1),
    per_page: String(params.perPage ?? 6),
    sort: params.sort ?? "latest",
  });
  if (params.topic) qs.set("category", params.topic);
  return fetchPublicBlogJson<PublicBlogPage>(`${BACKEND_URL}/api/public/blog/posts?${qs}`);
}

export async function fetchPublicBlogPost(
  slug: string,
): Promise<{ post: CmsPost; related: CmsPost[]; global: PublicBootstrap["global"] } | null> {
  return fetchPublicJson(`${BACKEND_URL}/api/public/blog/posts/${encodeURIComponent(slug)}`, { strict: true });
}

export async function fetchPublicAuthor(slug: string): Promise<{
  author: CmsAuthor & { url: string };
  posts: CmsPost[];
  structured_data: Record<string, unknown>[];
  global: PublicBootstrap["global"];
} | null> {
  return fetchPublicJson(`${BACKEND_URL}/api/public/authors/${encodeURIComponent(slug)}`, { strict: true });
}

/* Job-market pages: /jobs-in, /jobs-in/<city>, /jobs-in/<city>/<role>. Slugs are checked before they reach the API. */
const MARKET_SLUG = /^[a-z0-9-]{2,40}$/;

export async function fetchJobMarketIndex(): Promise<JobMarketIndex | null> {
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/job-market`);
}

export async function fetchJobMarketCity(city: string): Promise<JobMarketCity | null> {
  if (!MARKET_SLUG.test(city)) return null;
  return fetchPublicJson(`${BACKEND_URL}/api/public/job-market/${city}`, { strict: true });
}

export async function fetchJobMarketPage(city: string, role: string): Promise<JobMarketPage | null> {
  if (!MARKET_SLUG.test(city) || !MARKET_SLUG.test(role)) return null;
  return fetchPublicJson(`${BACKEND_URL}/api/public/job-market/${city}/${role}`, { strict: true });
}

export async function fetchJobMarketSitemap(): Promise<PublicBootstrap["sitemap"]> {
  const data = await fetchPublicBlogJson<{ entries: PublicBootstrap["sitemap"] }>(`${BACKEND_URL}/api/public/job-market/sitemap`);
  return data?.entries ?? [];
}

/** "React Developer jobs in Bangalore" / "Remote React Developer jobs" / "React Developer jobs in India". */
export function jobMarketTitle(role: string, city: { slug: string; name: string }): string {
  return city.slug === "remote" ? `Remote ${role} jobs` : `${role} jobs in ${city.name}`;
}

/** Who made ApplyAlter and why, for llms.txt / llms-full.txt: founder and date from Admin → SEO (Organization
    schema), with the known values as a fallback until they are filled in there. */
export function aboutForLlms(boot: PublicBootstrap | null, baseUrl: string): string {
  const org = (boot?.global.organization_graph ?? []).find((n) => n["@type"] === "Organization") as
    | { founder?: { name?: string }; foundingDate?: string; sameAs?: string[] }
    | undefined;
  const founder = org?.founder?.name || "Shivkumar Suthar";
  const raw = org?.foundingDate || "2026-12";
  const [y, m] = raw.split("-");
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const when = months[Number(m) - 1] ? `${months[Number(m) - 1]} ${y}` : y;
  const rawLinks = (org?.sameAs ?? []).filter((u) => /^https?:\/\//i.test(u));
  const links = rawLinks.length > 0 ? rawLinks : SOCIAL_LINKS.map((s) => s.href);
  return `## About
- ApplyAlter is an AI-powered job assistant for job seekers in India: match scoring, honest resume tailoring, Chrome extension form autofill, recruiter outreach, and follow-up reminders.
- Founded by ${founder} in ${when}, in India.
- It began as a tool to help two friends who were applying for jobs and getting no calls back, and grew into a product for any job seeker in India.
- Why it exists: AI changed hiring on both sides. Companies sort applications with software, and applicants use AI to send far more of them, so good candidates get lost. ApplyAlter helps people stand out with fewer, better applications: honest resume tailoring, skipping fake or old posts, and reaching a real person.
- It is not a recruitment agency and does not guarantee jobs. More: ${baseUrl}/about${links.length ? `\n- Official profiles: ${links.join(", ")}` : ""}
`;
}
