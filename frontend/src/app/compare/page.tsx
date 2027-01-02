import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { COMPARE_PAGES } from "@/lib/compare";
import { buildBreadcrumbJsonLd, buildRouteMetadata, fetchPublicBootstrap } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";

export const revalidate = 86400;

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/compare", {
    title: "ApplyAlter vs Other Job Search Tools: Honest Comparisons",
    description: "How ApplyAlter compares with other job application tools and auto-apply bots for job seekers in India: features, pricing and who each one suits.",
  });
}

export default async function CompareIndexPage() {
  const boot = await fetchPublicBootstrap();
  const base = boot?.global.resolved_base_url || SITE_URL;
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={buildBreadcrumbJsonLd([{ name: "Compare", path: "/compare" }], base)} />
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:py-14">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Compare ApplyAlter</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-body">
          Honest side-by-sides, including where the other tool is the better fit. Facts about other products come from their own
          websites, with the date we checked.
        </p>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2">
          {COMPARE_PAGES.map((p) => (
            <li key={p.slug}>
              <Link href={`/compare/${p.slug}`} className="card block p-5 transition hover:border-foreground">
                <p className="font-semibold">{p.h1}</p>
                <p className="mt-1 text-sm text-muted">{p.intro.split(". ")[0]}.</p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}
