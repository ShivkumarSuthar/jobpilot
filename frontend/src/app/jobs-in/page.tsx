import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildBreadcrumbJsonLd, fetchJobMarketIndex, fetchPublicBootstrap } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

/* /jobs-in: every city (and remote) with its busiest roles. Entry point to the job-market pages. */
// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;

const TITLE = "Jobs in India by city and role";
const DESCRIPTION = "Recent openings per role in Bangalore, Hyderabad, Pune, Chennai, Mumbai, Delhi NCR and remote: the skills employers ask for and who is hiring. Updated daily.";

export async function generateMetadata(): Promise<Metadata> {
  const [idx, boot] = await Promise.all([fetchJobMarketIndex(), fetchPublicBootstrap()]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  const any = idx?.cities.some((c) => c.indexable) ?? false;
  return {
    title: { absolute: `${TITLE} · ${boot?.global.brand_name || SITE.name}` },
    description: DESCRIPTION,
    alternates: { canonical: `${base}/jobs-in` },
    robots: { index: any && (boot ? boot.global.default_index : true), follow: true },
    openGraph: {
      type: "website",
      title: TITLE,
      description: DESCRIPTION,
      url: `${base}/jobs-in`,
      images: [{ url: `${base}/opengraph-image`, width: 1200, height: 630 }],
    },
  };
}

export default async function JobMarketIndexPage() {
  const [idx, boot] = await Promise.all([fetchJobMarketIndex(), fetchPublicBootstrap()]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  // India-wide first, cities by how many solid pages they have, remote last.
  const cities = (idx?.cities ?? [])
    .filter((c) => c.indexable)
    .sort((a, b) => {
      const rank = (s: string) => (s === "india" ? 0 : s === "remote" ? 2 : 1);
      return rank(a.slug) - rank(b.slug) || b.roles.filter((r) => r.indexable).length - a.roles.filter((r) => r.indexable).length;
    });

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={buildBreadcrumbJsonLd([{ name: "Jobs by city", path: "/jobs-in" }], base)} />
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{TITLE}</h1>
        <p className="mt-3 max-w-3xl text-muted">
          Counted from job posts {SITE.name} saw in the last {idx?.rules.window_days ?? 30} days, once per company and title.
          Each page shows the skills employers ask for, experience levels, hiring companies and links to the latest posts.
        </p>

        {cities.length === 0 ? (
          <p className="py-20 text-center text-muted">
            {idx ? "Not enough recent job data yet. Check back soon." : "Couldn't load job data. Please try again in a minute."}
          </p>
        ) : (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {cities.map((c) => {
              const roles = c.roles.filter((r) => r.indexable);
              return (
                <section key={c.slug} className="rounded-2xl border border-border bg-surface p-5">
                  <h2 className="text-lg font-bold">
                    <Link href={`/jobs-in/${c.slug}`} className="hover:underline">
                      {c.slug === "remote" ? "Remote (open to India)" : c.slug === "india" ? "All of India" : c.name}
                    </Link>
                  </h2>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {roles.slice(0, 8).map((r) => (
                      <li key={r.role.slug} className="flex justify-between gap-3">
                        <Link href={`/jobs-in/${c.slug}/${r.role.slug}`} className="truncate hover:underline">
                          {r.role.name}
                        </Link>
                        <span className="tabular-nums text-muted">{r.openings}</span>
                      </li>
                    ))}
                  </ul>
                  {roles.length > 8 && (
                    <Link href={`/jobs-in/${c.slug}`} className="mt-3 inline-block text-sm font-semibold hover:underline">
                      All {roles.length} roles →
                    </Link>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
