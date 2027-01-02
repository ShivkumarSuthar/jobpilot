import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildBreadcrumbJsonLd, fetchJobMarketCity, fetchPublicBootstrap } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

/* /resume-keywords: every role with an India-wide job-market page, linking to its resume-keywords page. */
export const revalidate = 86400;

const TITLE = "Resume keywords by role, from real job posts in India";
const DESCRIPTION =
  "The skills employers in India ask for most, role by role, counted from recent job posts. Pick your role, see its top resume keywords and check your resume free.";

/* This page is prerendered at build time. If the backend doesn't answer then (slow or redeploying at the same
   moment), a throw would fail the whole Vercel build, and there is no older copy to keep yet. So during the build
   only, fall back to "no roles" (the page's own empty state, noindex); it is rebuilt within `revalidate` seconds.
   After the build, keep throwing: a backend hiccup then keeps the last good copy instead of an empty page. */
async function indiaMarket() {
  try {
    return await fetchJobMarketCity("india");
  } catch (e) {
    if (process.env.NEXT_PHASE === "phase-production-build") return null;
    throw e;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const [c, boot] = await Promise.all([indiaMarket(), fetchPublicBootstrap()]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  const any = c?.roles.some((r) => r.indexable) ?? false;
  return {
    title: { absolute: `Resume Keywords by Role (India) · ${boot?.global.brand_name || SITE.name}` },
    description: DESCRIPTION,
    alternates: { canonical: `${base}/resume-keywords` },
    robots: { index: any && (boot ? boot.global.default_index : true), follow: true },
    openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: `${base}/resume-keywords` },
  };
}

export default async function ResumeKeywordsIndexPage() {
  const [c, boot] = await Promise.all([indiaMarket(), fetchPublicBootstrap()]);
  const base = boot?.global.resolved_base_url || SITE_URL;
  const roles = (c?.roles ?? []).filter((r) => r.indexable).sort((a, b) => b.openings - a.openings);

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={buildBreadcrumbJsonLd([{ name: "Resume keywords", path: "/resume-keywords" }], base)} />
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:py-14">
        <header className="border-b border-border pb-8">
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{TITLE}</h1>
          <p className="mt-4 max-w-2xl leading-relaxed text-body">
            Pick your role to see the skills recent job posts ask for most, where to put them in your resume, and a free check of
            your own resume.
          </p>
        </header>
        {roles.length > 0 ? (
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((r) => (
              <li key={r.role.slug}>
                <Link
                  href={`/resume-keywords/${r.role.slug}`}
                  className="card block p-5 transition hover:border-foreground"
                >
                  <p className="font-semibold">{r.role.name} resume keywords</p>
                  <p className="mt-1 text-xs text-muted tabular-nums">From {r.openings} recent posts</p>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-8 text-muted">Role pages appear here once there are enough recent job posts.</p>
        )}
        <p className="mt-10 text-sm text-body">
          Checking for one job?{" "}
          <Link href="/resume-keyword-checker" className="font-semibold underline underline-offset-2">
            Paste the job post into the free keyword checker
          </Link>
          .
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
