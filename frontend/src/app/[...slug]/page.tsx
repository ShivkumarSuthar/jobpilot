import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildRouteMetadata, fetchPublicCmsPage, serializeJsonLd } from "@/lib/seo";

// Cached and rebuilt in the background (ISR); see lib/siteFetch.ts.
export const revalidate = 86400;
// No pages at build time: each one is rendered on its first visit, then cached like the others.
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const path = "/" + slug.join("/");
  const data = canExist(path) ? await fetchPublicCmsPage(path) : null;
  if (!data) notFound();
  return buildRouteMetadata(path, {
    title: data.page.effective_seo.title,
    description: data.page.effective_seo.description,
  });
}

/** Could this be a page an admin made? (the backend's slug rule) Bots try thousands of others, like /wp-login.php. */
const canExist = (path: string) => /^\/[a-z0-9][a-z0-9/_-]{0,119}$/.test(path.toLowerCase());

export default async function DynamicCmsPage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const path = "/" + slug.join("/");
  const data = canExist(path) ? await fetchPublicCmsPage(path) : null;
  if (!data) notFound();

  const { page, global: g } = data;
  const base = g.resolved_base_url;
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: g.brand_name || "Home", item: `${base}/` },
      { "@type": "ListItem", position: 2, name: page.title, item: page.effective_seo.canonical_url },
    ],
  };

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      {page.structured_data && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(page.structured_data) }} />
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumb) }} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        <article className="mx-auto max-w-3xl">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{page.title}</h1>
          {page.excerpt && <p className="mt-3 text-base text-muted">{page.excerpt}</p>}
          <div
            className="legal mt-8 space-y-5 text-[15px] leading-relaxed"
            dangerouslySetInnerHTML={{ __html: page.content_html }}
          />
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
