import type { Metadata } from "next";
import { LinkedText } from "@/components/Url";
import Link from "next/link";
import { notFound } from "next/navigation";
import { profileLabel } from "@/components/BlogArticleView";
import { BlogCard } from "@/components/BlogCard";
import { JsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { fetchPublicAuthor } from "@/lib/seo";
import { SITE } from "@/lib/site";

/* /authors/<slug>: who writes the blog (name, role, bio, profiles, topics) and every live post by them.
   Authors are set in Admin → SEO → Global; posts link here from their byline. */
// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;
// No pages at build time: each one is rendered on its first visit, then cached like the others.
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchPublicAuthor(slug);
  if (!data) notFound();
  const { author, posts, global: g } = data;
  const brand = g.brand_name || SITE.name;
  const title = `${author.name}${author.job_title ? `, ${author.job_title}` : ""} · ${brand}`;
  const description =
    author.bio.slice(0, 160) ||
    `Career guides and job search articles by ${author.name} on the ${brand} blog.`;
  // Social card: always the generated author card (a square headshot crops badly at 1200×630).
  const image = `${g.resolved_base_url}/og-image?author=${encodeURIComponent(author.slug)}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: author.url },
    // An author with no live posts yet is a thin page: keep it out of search until there is something to show.
    robots: { index: posts.length > 0 && g.default_index, follow: g.default_follow },
    openGraph: {
      type: "profile",
      siteName: brand,
      title,
      description,
      url: author.url,
      images: [{ url: image, width: 1200, height: 630, alt: `${author.name}, ${brand} author` }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function AuthorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await fetchPublicAuthor(slug);
  if (!data) notFound();
  const { author, posts, structured_data } = data;
  const initials = author.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  return (
    <div className="flex min-h-screen flex-col">
      {structured_data.map((doc, i) => (
        <JsonLd key={i} data={doc} />
      ))}
      <PublicHeader />

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-xs text-muted">
          <Link href="/" className="hover:text-foreground">
            Home
          </Link>
          <span>/</span>
          <Link href="/blog" className="hover:text-foreground">
            Blog &amp; News
          </Link>
          <span>/</span>
          <span className="font-medium text-foreground">{author.name}</span>
        </nav>

        <header className="flex flex-col gap-6 border-b border-border pb-10 sm:flex-row sm:items-start">
          {author.photo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={author.photo_url}
              alt={author.name}
              width={112}
              height={112}
              className="h-28 w-28 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-3xl font-bold text-white">
              {initials}
            </span>
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Author</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{author.name}</h1>
            {author.job_title && <p className="mt-1.5 text-lg font-medium text-muted">{author.job_title}</p>}
            {author.bio && (
              <p className="mt-4 max-w-2xl whitespace-pre-line text-base leading-relaxed text-foreground"><LinkedText text={author.bio} /></p>
            )}
            {author.knows_about.length > 0 && (
              <div className="mt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Writes about</h2>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {author.knows_about.map((k) => (
                    <li key={k} className="rounded-full bg-[var(--mint)] px-3 py-1 text-[13px] font-semibold">
                      {k}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {author.same_as.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-4 text-sm">
                {author.same_as.map((u) => (
                  <li key={u}>
                    <a href={u} target="_blank" rel="noopener noreferrer me" className="font-semibold hover:underline">
                      {profileLabel(u)} ↗
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </header>

        <section className="mt-10">
          <h2 className="text-2xl font-bold tracking-tight">
            Articles by {author.name} <span className="text-base font-medium text-muted">({posts.length})</span>
          </h2>
          {posts.length > 0 ? (
            <div className="mt-6 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {posts.map((p) => (
                <BlogCard key={p.id} post={p} />
              ))}
            </div>
          ) : (
            <p className="mt-4 text-muted">
              No articles yet. <Link href="/blog" className="font-medium text-foreground hover:underline">Browse the blog</Link>.
            </p>
          )}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
