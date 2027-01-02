import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildBreadcrumbJsonLd, fetchJobMarketCity, fetchPublicBootstrap } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

/* /jobs-in/<city>: every role with recent openings in one city, linking to its /jobs-in/<city>/<role> page. */
// Cached and rebuilt in the background (ISR); see lib/siteFetch.ts.
export const revalidate = 86400;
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
  const totalOpenings = c.roles.reduce((acc, r) => acc + r.openings, 0);
  const topRoles = (listed.length > 0 ? listed : c.roles).slice(0, 4);
  const where = c.city.slug === "remote" ? "remotely for India" : `in ${c.city.name}`;
  const updatedLabel = (() => {
    const d = new Date(c.updated_at);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  })();
  const faqs = [
    {
      q: `Which roles are hiring most ${where}?`,
      a:
        topRoles.length > 0
          ? `Over the last 30 days, the busiest hiring categories ${where} include ${topRoles
              .map((r) => `${r.role.name} (${r.openings} openings across ${r.companies} companies)`)
              .join(", ")}.`
          : `ApplyAlter tracks live tech and business roles ${where} daily.`,
    },
    {
      q: `How does ApplyAlter count job openings ${where}?`,
      a: `Every opening is deduplicated by company and role title over a rolling 30-day window across direct company career pages, ATS boards, and Indian job feeds so repeated reposts only count once.`,
    },
    {
      q: `How can I improve my shortlist rate for jobs ${where}?`,
      a: `Open any role below to see exact skill frequencies asked by hiring teams ${where}, benchmark your CV on the free Resume Score tool, and tailor your summary and project bullets to match verified requirements before applying.`,
    },
  ];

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
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }}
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
          Openings seen in the last 30 days {where}, counted once per company and title. Pick a role for its skills,
          experience levels, hiring companies and latest posts.
        </p>

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-[16px] border border-border bg-surface px-4 py-3.5">
            <dt className="text-xs text-muted">Recent openings</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{totalOpenings}</dd>
          </div>
          <div className="rounded-[16px] border border-border bg-surface px-4 py-3.5">
            <dt className="text-xs text-muted">Active roles</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{listed.length || c.roles.length}</dd>
          </div>
          {updatedLabel && (
            <div className="col-span-2 rounded-[16px] border border-border bg-surface px-4 py-3.5 sm:col-span-1">
              <dt className="text-xs text-muted">Last refreshed</dt>
              <dd className="mt-1 text-xl font-bold">{updatedLabel}</dd>
            </div>
          )}
        </dl>

        {listed.length > 0 && (
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {listed.map((r) => (
              <li key={r.role.slug}>
                <Link
                  href={`/jobs-in/${r.city.slug}/${r.role.slug}`}
                  className="flex items-center justify-between gap-3 rounded-[16px] border border-border bg-surface p-4 transition hover:border-foreground/30"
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

        <section className="mt-12 rounded-[16px] border border-border bg-surface p-6">
          <h2 className="text-lg font-semibold">Prepare your application {where}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
            Before sending applications across {c.city.slug === "remote" ? "remote teams" : c.city.name}, benchmark your
            resume against active postings, verify required keywords, and install the Chrome extension to tailor your CV
            and autofill forms safely.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5 text-sm font-medium">
            <Link href="/resume-score" className="rounded-full border border-border bg-background px-3.5 py-1.5 hover:bg-surface-2">
              Free Resume Score →
            </Link>
            <Link href="/ats-resume-checker" className="rounded-full border border-border bg-background px-3.5 py-1.5 hover:bg-surface-2">
              ATS Resume Checker →
            </Link>
            <Link href="/resume-keywords" className="rounded-full border border-border bg-background px-3.5 py-1.5 hover:bg-surface-2">
              Resume Keywords by Role →
            </Link>
            <Link href="/chrome-extension" className="rounded-full border border-border bg-background px-3.5 py-1.5 hover:bg-surface-2">
              Chrome Extension →
            </Link>
          </div>
        </section>

        <section className="mt-10 border-t border-border pt-8">
          <h2 className="text-lg font-semibold">Frequently asked questions</h2>
          <div className="mt-4 divide-y divide-border border-y border-border">
            {faqs.map((f) => (
              <div key={f.q} className="py-4">
                <h3 className="text-base font-semibold">{f.q}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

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
