import type { Metadata } from "next";
import { SITE, SITE_URL } from "@/lib/site";
import type {
  CmsAuthor,
  CmsNavItem,
  CmsPage,
  CmsPost,
  EffectiveSeo,
  JobMarketCity,
  JobMarketIndex,
  JobMarketPage,
} from "@/lib/types";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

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

export async function fetchPublicBootstrap(): Promise<PublicBootstrap | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/seo/bootstrap`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicBootstrap;
  } catch {
    return null;
  }
}

export async function fetchPublicCmsPage(
  slug: string,
): Promise<{ page: CmsPage; global: PublicBootstrap["global"] } | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/cms/page?slug=${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    return (await res.json()) as { page: CmsPage; global: PublicBootstrap["global"] };
  } catch {
    return null;
  }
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

/** Fetch a public blog endpoint with a 10s timeout and one retry on transient errors/timeouts. */
async function fetchPublicBlogJson<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        cache: "no-store",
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
  return null;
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
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/blog/posts/${encodeURIComponent(slug)}`);
}

export async function fetchPublicAuthor(slug: string): Promise<{
  author: CmsAuthor & { url: string };
  posts: CmsPost[];
  structured_data: Record<string, unknown>[];
  global: PublicBootstrap["global"];
} | null> {
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/authors/${encodeURIComponent(slug)}`);
}

/* Job-market pages: /jobs-in, /jobs-in/<city>, /jobs-in/<city>/<role>. Slugs are checked before they reach the API. */
const MARKET_SLUG = /^[a-z0-9-]{2,40}$/;

export async function fetchJobMarketIndex(): Promise<JobMarketIndex | null> {
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/job-market`);
}

export async function fetchJobMarketCity(city: string): Promise<JobMarketCity | null> {
  if (!MARKET_SLUG.test(city)) return null;
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/job-market/${city}`);
}

export async function fetchJobMarketPage(city: string, role: string): Promise<JobMarketPage | null> {
  if (!MARKET_SLUG.test(city) || !MARKET_SLUG.test(role)) return null;
  return fetchPublicBlogJson(`${BACKEND_URL}/api/public/job-market/${city}/${role}`);
}

export async function fetchJobMarketSitemap(): Promise<PublicBootstrap["sitemap"]> {
  const data = await fetchPublicBlogJson<{ entries: PublicBootstrap["sitemap"] }>(`${BACKEND_URL}/api/public/job-market/sitemap`);
  return data?.entries ?? [];
}

/** "React Developer jobs in Bangalore" / "Remote React Developer jobs" / "React Developer jobs in India". */
export function jobMarketTitle(role: string, city: { slug: string; name: string }): string {
  return city.slug === "remote" ? `Remote ${role} jobs` : `${role} jobs in ${city.name}`;
}
