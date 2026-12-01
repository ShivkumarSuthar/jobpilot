import type { Metadata } from "next";
import { ArrowLeft, Calendar, Clock, FileCheck2, FilePenLine, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BlogShareBar } from "@/components/BlogShareBar";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { fetchPublicBlogPost, serializeJsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

/** Add stable id="..." anchors on H2 elements and extract Table of Contents links. */
function injectTocAndAnchors(html: string): { html: string; toc: { id: string; text: string }[] } {
  const toc: { id: string; text: string }[] = [];
  const seen = new Set<string>();
  const updated = (html || "").replace(/<h2([^>]*)>(.*?)<\/h2>/gi, (_full, attrs: string, inner: string) => {
    const plain = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!plain) return `<h2${attrs}>${inner}</h2>`;
    let id = slugifyHeading(plain) || `section-${toc.length + 1}`;
    while (seen.has(id)) id = `${id}-${toc.length + 1}`;
    seen.add(id);
    toc.push({ id, text: plain });
    const cleanAttrs = attrs.replace(/\s+id=["'][^"']*["']/gi, "");
    return `<h2${cleanAttrs} id="${id}">${inner}</h2>`;
  });
  return { html: updated, toc };
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchPublicBlogPost(slug);
  if (!data) {
    return { title: "Article not found", robots: { index: false, follow: false } };
  }
  const { post, global: g } = data;
  const eff = post.effective_seo;
  return {
    title: { absolute: eff.title },
    description: eff.description,
    keywords: post.tags.length > 0 ? post.tags : undefined,
    authors: [{ name: post.author_name || g.brand_name || SITE.name }],
    alternates: { canonical: eff.canonical_url },
    robots: eff.robots,
    openGraph: {
      type: "article",
      siteName: g.brand_name || SITE.name,
      title: eff.og_title,
      description: eff.og_description,
      url: eff.canonical_url,
      publishedTime: post.published_at || post.created_at,
      modifiedTime: post.updated_at,
      authors: [post.author_name || g.brand_name || SITE.name],
      section: post.category,
      tags: post.tags,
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

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await fetchPublicBlogPost(slug);
  if (!data) notFound();

  const { post, related } = data;
  const { html: renderedHtml, toc } = injectTocAndAnchors(post.content_html);

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />

      {post.structured_data.map((doc, idx) => (
        <script
          key={idx}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(doc) }}
        />
      ))}

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:py-12">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5">
            <Link href="/" className="hover:text-foreground">
              Home
            </Link>
            <span>/</span>
            <Link href="/blog" className="hover:text-foreground">
              Blog &amp; News
            </Link>
            <span>/</span>
            <span className="truncate font-medium text-foreground max-w-[200px] sm:max-w-md">{post.title}</span>
          </nav>
          <Link href="/blog" className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to all articles
          </Link>
        </div>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
          {/* Article Column */}
          <article className="min-w-0">
            <header className="border-b border-border pb-6">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-semibold text-accent">
                  {post.post_type === "news" ? "Latest News" : "Career Guide"}
                </span>
                <Link
                  href={`/blog?category=${encodeURIComponent(post.category)}`}
                  className="rounded-full bg-surface-2 px-2.5 py-0.5 font-medium text-muted hover:text-foreground"
                >
                  {post.category}
                </Link>
              </div>

              <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl sm:leading-[1.15]">
                {post.title}
              </h1>

              {post.excerpt && <p className="mt-3 text-base leading-relaxed text-muted sm:text-lg">{post.excerpt}</p>}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-muted">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <UserIcon className="h-3.5 w-3.5 text-muted" aria-hidden />
                    {post.author_name}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" aria-hidden />
                    {formatDate(post.published_at || post.updated_at)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {post.reading_time_min} min read
                  </span>
                </div>
                <BlogShareBar title={post.title} url={post.effective_seo.canonical_url} />
              </div>
            </header>

            {post.cover_image && (
              <figure className="mt-7 overflow-hidden rounded-2xl border border-border bg-surface-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={post.cover_image}
                  alt={post.cover_image_alt || post.title}
                  className="max-h-[460px] w-full object-cover"
                />
                {post.cover_image_alt && (
                  <figcaption className="border-t border-border bg-surface px-4 py-2 text-xs text-muted">
                    {post.cover_image_alt}
                  </figcaption>
                )}
              </figure>
            )}

            {/* Mobile TOC */}
            {toc.length >= 2 && (
              <div className="mt-7 rounded-2xl border border-border bg-surface p-4 lg:hidden">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">In this article</p>
                <ul className="mt-2.5 space-y-1.5 text-sm">
                  {toc.map((item) => (
                    <li key={item.id}>
                      <a href={`#${item.id}`} className="text-muted transition hover:text-foreground hover:underline">
                        {item.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Rich Article Body */}
            <div className="blog-prose mt-8" dangerouslySetInnerHTML={{ __html: renderedHtml }} />

            {/* Tags */}
            {post.tags.length > 0 && (
              <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-border pt-6">
                <span className="text-xs font-medium text-muted">Topics:</span>
                {post.tags.map((tag) => (
                  <Link
                    key={tag}
                    href={`/blog?q=${encodeURIComponent(tag)}`}
                    className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted transition hover:text-foreground"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            )}

            {/* FAQ Section */}
            {post.faqs.length > 0 && (
              <section className="mt-10 rounded-2xl border border-border bg-surface p-6">
                <h2 className="text-xl font-bold tracking-tight">Frequently Asked Questions</h2>
                <div className="mt-4 divide-y divide-border">
                  {post.faqs.map((faq, idx) => (
                    <div key={idx} className="py-4 first:pt-0 last:pb-0">
                      <h3 className="text-base font-semibold text-foreground">{faq.question}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted">{faq.answer}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* End-of-article Product CTA */}
            <section className="mt-10 rounded-2xl border border-border bg-surface-2/40 p-6 sm:p-7">
              <h2 className="text-lg font-bold tracking-tight">Get shortlisted faster with ApplyAlter</h2>
              <p className="mt-1.5 text-sm text-muted">
                Check how well your resume scores against real job postings or build a clean ATS-friendly resume in
                minutes.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href="/resume-builder" className={buttonClass("primary", "sm")}>
                  <FilePenLine className="h-4 w-4" /> Free Resume Builder
                </Link>
                <Link href="/resume-score" className={buttonClass("secondary", "sm")}>
                  <FileCheck2 className="h-4 w-4" /> Free Resume Score
                </Link>
              </div>
            </section>
          </article>

          {/* Sticky Sidebar (TOC + Quick Tool Links) */}
          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-6">
              {toc.length >= 2 && (
                <div className="card p-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">Table of contents</p>
                  <ul className="mt-3 space-y-2 text-xs leading-relaxed">
                    {toc.map((item) => (
                      <li key={item.id}>
                        <a href={`#${item.id}`} className="block text-muted transition hover:text-foreground hover:underline">
                          {item.text}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="card space-y-3 p-5">
                <p className="text-sm font-semibold">Free ApplyAlter Tools</p>
                <p className="text-xs leading-relaxed text-muted">
                  Benchmark your CV against active Indian roles or generate a clean ATS resume without signing up.
                </p>
                <div className="flex flex-col gap-2">
                  <Link href="/resume-score" className={buttonClass("primary", "sm", "w-full")}>
                    Check Resume Score
                  </Link>
                  <Link href="/resume-builder" className={buttonClass("secondary", "sm", "w-full")}>
                    Open Resume Builder
                  </Link>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Related Articles */}
        {related.length > 0 && (
          <section className="mt-14 border-t border-border pt-10">
            <h2 className="text-xl font-bold tracking-tight">More from ApplyAlter Blog &amp; News</h2>
            <div className="mt-5 grid gap-5 sm:grid-cols-3">
              {related.map((item) => (
                <Link
                  key={item.id}
                  href={`/blog/${item.slug}`}
                  className="card group flex flex-col justify-between p-5 transition hover:border-foreground/30"
                >
                  <div>
                    <span className="text-[11px] font-medium text-muted">
                      {item.post_type === "news" ? "News" : "Guide"} · {item.category}
                    </span>
                    <h3 className="mt-2 line-clamp-2 text-base font-semibold group-hover:underline">{item.title}</h3>
                  </div>
                  <p className="mt-4 text-xs text-muted">{item.reading_time_min} min read</p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
