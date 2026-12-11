import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildBreadcrumbJsonLd, fetchJobMarketCity, fetchPublicBootstrap } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

/* /jobs-in/<city>: every role with recent openings in one city, linking to its /jobs-in/<city>/<role> page. */
// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;
// No pages at build time: each one is rendered on its first visit, then cached like the others.
export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ city: string }> };

const heading = (slug: string, name: string) => (slug === "remote" ? "Remote jobs by role" : `Jobs in ${name} by role`);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { city } = await params;
  const [c, boot] = await Promise.all([fetchJobMarketCity(city), fetchPublicBootstrap()]);
  if (!c) notFound();
  const base = boot?.global.resolved_base_url || SITE_URL;
  const total = c.roles.filter((r) => r.indexable).length;
  const title = heading(c.city.slug, c.city.name);
  const description = `Recent openings ${c.city.slug === "remote" ? "for remote roles open to India" : `in ${c.city.name}`} across ${total || c.roles.length} roles: how many posts, which skills they ask for, and who is hiring. Updated daily from ${SITE.name}'s job data.`;
  const url = `${base}/jobs-in/${c.city.slug}`;
  return {
    title: { absolute: `${title} · ${boot?.global.brand_name || SITE.name}` },
    description,
    alternates: { canonical: url },
    robots: { index: c.indexable && (boot ? boot.global.default_index : true), follow: true },
    openGraph: {
      type: "website",
      title,
      description,
      url,
      siteName: boot?.global.brand_name || SITE.name,
      images: [{ url: `${base}/opengraph-image`, width: 1200, height: 630 }],
    },
  };
}

export default async function JobMarketCityPage({ params }: Params) {
  const { city } = await params;
  const [c, boot] = await Promise.all([fetchJobMarketCity(city), fetchPublicBootstrap()]);
  if (!c) notFound();
  const base = boot?.global.resolved_base_url || SITE_URL;
  const listed = c.roles.filter((r) => r.indexable);
  const early = c.roles.filter((r) => !r.indexable && r.openings >= 3);

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={buildBreadcrumbJsonLd(
          [
            { name: "Jobs by city", path: "/jobs-in" },
            { name: c.city.name, path: `/jobs-in/${c.city.slug}` },
          ],
          base,
        )}
      />
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-xs text-muted">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link href="/jobs-in" className="hover:text-foreground">Jobs by city</Link>
          <span>/</span>
          <span className="font-medium text-foreground">{c.city.name}</span>
        </nav>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{heading(c.city.slug, c.city.name)}</h1>
        <p className="mt-3 max-w-3xl text-muted">
          Openings seen in the last 30 days, counted once per company and title. Pick a role for its skills, experience
          levels, hiring companies and latest posts.
        </p>

        {listed.length > 0 && (
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {listed.map((r) => (
              <li key={r.role.slug}>
                <Link
                  href={`/jobs-in/${r.city.slug}/${r.role.slug}`}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 transition hover:border-foreground/30"
                >
                  <span className="font-semibold">{r.role.name}</span>
                  <span className="text-sm text-muted tabular-nums">
                    {r.openings} jobs · {r.companies} cos
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {early.length > 0 && (
          <section className="mt-10">
            <h2 className="text-lg font-semibold">Fewer posts so far</h2>
            <ul className="mt-3 flex flex-wrap gap-2 text-sm">
              {early.map((r) => (
                <li key={r.role.slug}>
                  <Link
                    href={`/jobs-in/${r.city.slug}/${r.role.slug}`}
                    className="inline-block rounded-full border border-border px-3 py-1 text-muted hover:text-foreground"
                  >
                    {r.role.name} ({r.openings})
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {c.other_cities.length > 0 && (
          <section className="mt-12 border-t border-border pt-8">
            <h2 className="text-lg font-semibold">Other cities</h2>
            <ul className="mt-3 flex flex-wrap gap-2 text-sm">
              {c.other_cities.map((o) => (
                <li key={o.slug}>
                  <Link href={`/jobs-in/${o.slug}`} className="inline-block rounded-full bg-surface-2 px-3 py-1 font-medium hover:underline">
                    {o.slug === "remote" ? "Remote" : o.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
