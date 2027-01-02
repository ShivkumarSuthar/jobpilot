import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { COMPARE_BY_SLUG, COMPARE_PAGES } from "@/lib/compare";
import { loadLandingConfig } from "@/lib/landingConfig";
import { buildBreadcrumbJsonLd, buildRouteMetadata, fetchPublicBootstrap } from "@/lib/seo";
import { CHROME_STORE_URL, SITE_URL } from "@/lib/site";
import { SendToComputer } from "@/components/SendToComputer";

/* /compare/<slug>: an honest side-by-side, data in lib/compare.ts. Our prices come from the live billing config. */
export const revalidate = 86400;
export const dynamicParams = false;

export function generateStaticParams() {
  return COMPARE_PAGES.map((p) => ({ slug: p.slug }));
}

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const c = COMPARE_BY_SLUG[slug];
  if (!c) notFound();
  return buildRouteMetadata(`/compare/${slug}`, { title: c.title, description: c.description });
}

export default async function ComparePageView({ params }: Params) {
  const { slug } = await params;
  const c = COMPARE_BY_SLUG[slug];
  if (!c) notFound();
  const [{ billing, billingEnabled }, boot] = await Promise.all([loadLandingConfig(), fetchPublicBootstrap()]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  const packs = [...billing.packs].sort((a, b) => a.price_inr - b.price_inr);
  // Payments off: say what a user really gets today, like the pricing pages do.
  const ourPrices = !billingEnabled
    ? `Free to start with ${billing.signup_coins} sparks; paid packs not on sale yet`
    : packs.length
      ? `Spark packs ${packs.map((p) => `₹${p.price_inr.toLocaleString("en-IN")}`).join(" / ")}, paid once`
      : "One-time Spark packs";
  const rows = c.rows.map((r) => (r.us === "See the prices below" ? { ...r, us: ourPrices } : r));

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={buildBreadcrumbJsonLd(
          [
            { name: "Compare", path: "/compare" },
            { name: c.h1, path: `/compare/${c.slug}` },
          ],
          base,
        )}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: c.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <PublicHeader />

      <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link href="/compare" className="hover:text-foreground">Compare</Link>
          <span>/</span>
          <span className="font-medium text-foreground">{c.h1}</span>
        </nav>

        <header className="border-b border-border pb-8">
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-5xl">{c.h1}</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-body">{c.intro}</p>
        </header>

        <section className="mt-10 overflow-x-auto rounded-[20px] border border-border">
          <table className="w-full min-w-[620px] border-collapse text-[15px]">
            <thead>
              <tr className="bg-surface text-left">
                <th scope="col" className="w-[22%] px-5 py-4 text-sm font-semibold text-muted"></th>
                <th scope="col" className="px-5 py-4 font-bold">ApplyAlter</th>
                <th scope="col" className="px-5 py-4 font-bold capitalize">{c.name}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-border align-top">
                  <th scope="row" className="px-5 py-4 text-left text-sm font-semibold">{r.label}</th>
                  <td className="px-5 py-4">{r.us}</td>
                  <td className="px-5 py-4 text-body">{r.them}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <p className="mt-3 text-xs text-muted">
          About {c.name}: from {c.source ? <a href={c.source} rel="nofollow noopener" target="_blank" className="underline">its own website</a> : "public information"}, checked {c.checked}. Prices and features change: check before you buy.
        </p>

        <section className="mt-12 grid gap-5 md:grid-cols-2">
          <div className="rounded-[20px] border border-border p-6">
            <h2 className="text-lg font-bold capitalize">Where {c.name} is the better fit</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-body">
              {c.theyAreBetter.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[20px] bg-[var(--deep)] p-6 text-white">
            <h2 className="text-lg font-bold">Where ApplyAlter is the better fit</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-[var(--on-deep-faint)]">
              {c.weAreBetter.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold tracking-tight">The short answer</h2>
          <p className="mt-3 leading-relaxed text-body">{c.pickThem}</p>
          <p className="mt-2 leading-relaxed font-medium">{c.pickUs}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href={CHROME_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring hidden items-center justify-center rounded-[12px] bg-[var(--green)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--green-hover)] lg:inline-flex"
            >
              Add ApplyAlter to Chrome — free
            </a>
            <SendToComputer />
            <Link
              href="/resume-score"
              className="focus-ring inline-flex items-center justify-center rounded-[12px] px-5 py-3 font-semibold shadow-[inset_0_0_0_1.5px_var(--foreground)] transition hover:bg-[var(--mint)]"
            >
              Score my resume first
            </Link>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold tracking-tight">Questions</h2>
          <div className="mt-4 divide-y divide-border border-y border-border">
            {c.faqs.map((f) => (
              <div key={f.q} className="py-5">
                <h3 className="font-semibold">{f.q}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <nav aria-label="Other comparisons" className="mt-10 flex flex-wrap gap-2 text-sm">
          {COMPARE_PAGES.filter((p) => p.slug !== c.slug).map((p) => (
            <Link key={p.slug} href={`/compare/${p.slug}`} className="rounded-full border border-border px-3 py-1.5 font-semibold hover:border-foreground">
              {p.h1}
            </Link>
          ))}
          <Link href="/compare" className="rounded-full border border-border px-3 py-1.5 font-semibold hover:border-foreground">
            All comparisons
          </Link>
        </nav>
      </main>
      <SiteFooter />
    </div>
  );
}
