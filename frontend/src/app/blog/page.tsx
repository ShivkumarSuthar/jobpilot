import type { Metadata } from "next";
import { ArrowRight, BookOpen, Clock, Newspaper, Rss, Search } from "lucide-react";
import Link from "next/link";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";
import { buildRouteMetadata, fetchPublicBlogPosts } from "@/lib/seo";
import type { CmsPost } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/blog", {
    title: "Career Blog & Latest Hiring News | ApplyAlter",
    description:
      "Practical ATS resume guides, interview prep playbooks, recruiter outreach scripts, and latest Indian tech & fresher hiring updates.",
  });
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

export default async function BlogIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; category?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const postType = sp.type === "blog" || sp.type === "news" ? sp.type : "";
  const category = (sp.category || "").trim();
  const q = (sp.q || "").trim();

  const data = await fetchPublicBlogPosts({
    post_type: postType,
    category,
    q,
    limit: 60,
  });

  const posts: CmsPost[] = data?.posts ?? [];
  const categories = data?.categories ?? [
    "Career Guides",
    "Resume Tips",
    "Interview Prep",
    "Hiring News",
    "Market Trends",
    "Product Updates",
  ];

  const showFeatured = !postType && !category && !q && posts.length > 0;
  const featuredPost = showFeatured ? (posts.find((p) => p.featured) ?? posts[0]) : null;
  const gridPosts = featuredPost ? posts.filter((p) => p.id !== featuredPost.id) : posts;

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        {/* Hero */}
        <section className="border-b border-border pb-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted">
                <Newspaper className="h-3.5 w-3.5 text-accent" aria-hidden />
                Career Guides &amp; Hiring Updates
              </div>
              <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                ApplyAlter Blog &amp; Latest News
              </h1>
              <p className="mt-3 text-base leading-relaxed text-muted">
                Practical playbooks for beating ATS filters, emailing Indian recruiters, preparing for interviews, and
                staying ahead of hiring trends.
              </p>
            </div>
            <Link
              href="/blog/rss.xml"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-foreground"
            >
              <Rss className="h-3.5 w-3.5 text-accent" aria-hidden /> RSS Feed
            </Link>
          </div>

          {/* Filters + Search */}
          <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["", "All"],
                  ["blog", "Blog Guides"],
                  ["news", "Latest News"],
                ] as const
              ).map(([t, label]) => {
                const active = postType === t && !category;
                const href = t ? `/blog?type=${t}` : "/blog";
                return (
                  <Link
                    key={label}
                    href={href}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                      active ? "bg-foreground text-background" : "border border-border bg-surface text-muted hover:text-foreground"
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
            </div>

            <form action="/blog" method="GET" className="relative w-full sm:max-w-xs">
              {postType && <input type="hidden" name="type" value={postType} />}
              {category && <input type="hidden" name="category" value={category} />}
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                name="q"
                defaultValue={q}
                placeholder="Search articles & news..."
                className="focus-ring h-10 w-full rounded-xl border border-border bg-surface pr-3 pl-9 text-sm placeholder:text-muted/70 focus:border-accent"
              />
            </form>
          </div>

          {/* Category pills */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {categories.map((cat) => {
              const active = category.toLowerCase() === cat.toLowerCase();
              return (
                <Link
                  key={cat}
                  href={active ? "/blog" : `/blog?category=${encodeURIComponent(cat)}`}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    active ? "bg-accent-soft text-accent" : "bg-surface-2/70 text-muted hover:text-foreground"
                  }`}
                >
                  {cat}
                </Link>
              );
            })}
          </div>
        </section>

        {/* Featured Post */}
        {featuredPost && (
          <section className="mt-8">
            <Link
              href={`/blog/${featuredPost.slug}`}
              className="card group grid overflow-hidden transition hover:border-foreground/30 md:grid-cols-[1.15fr_1fr]"
            >
              <div className="relative aspect-[16/9] w-full bg-surface-2 md:aspect-auto md:min-h-[280px]">
                {featuredPost.cover_image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={featuredPost.cover_image}
                    alt={featuredPost.cover_image_alt || featuredPost.title}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted">
                    <BookOpen className="h-12 w-12 opacity-40" aria-hidden />
                  </div>
                )}
              </div>
              <div className="flex flex-col justify-between p-6 sm:p-8">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-semibold text-accent">
                      {featuredPost.post_type === "news" ? "Latest News" : "Featured Guide"}
                    </span>
                    <span className="text-muted">{featuredPost.category}</span>
                  </div>
                  <h2 className="mt-3 text-2xl font-bold tracking-tight group-hover:underline">
                    {featuredPost.title}
                  </h2>
                  {featuredPost.excerpt && (
                    <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-muted">{featuredPost.excerpt}</p>
                  )}
                </div>
                <div className="mt-6 flex items-center justify-between text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {featuredPost.reading_time_min} min read · {formatDate(featuredPost.published_at || featuredPost.updated_at)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                    Read article <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </Link>
          </section>
        )}

        {/* Articles Grid */}
        <section className="mt-10">
          {posts.length === 0 ? (
            <div className="card mx-auto max-w-xl p-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
                <Newspaper className="h-6 w-6" aria-hidden />
              </div>
              <p className="mt-4 text-base font-semibold">No articles published yet</p>
              <p className="mt-1.5 text-sm text-muted">
                {q || category || postType
                  ? "No matches for this filter. Clear filters to browse all posts."
                  : "Career guides, ATS resume tips, and Indian hiring updates will appear here soon."}
              </p>
              {(q || category || postType) && (
                <Link href="/blog" className={buttonClass("secondary", "sm", "mt-5")}>
                  View all posts
                </Link>
              )}
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {gridPosts.map((post) => (
                <Link
                  key={post.id}
                  href={`/blog/${post.slug}`}
                  className="card group flex flex-col overflow-hidden transition hover:border-foreground/30"
                >
                  <div className="aspect-[16/9] w-full overflow-hidden bg-surface-2">
                    {post.cover_image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={post.cover_image}
                        alt={post.cover_image_alt || post.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted">
                        <Newspaper className="h-9 w-9 opacity-35" aria-hidden />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center gap-2 text-[11px] font-medium">
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 uppercase text-foreground">
                          {post.post_type === "news" ? "News" : "Guide"}
                        </span>
                        <span className="text-muted">{post.category}</span>
                      </div>
                      <h2 className="mt-2.5 line-clamp-2 text-lg font-semibold tracking-tight group-hover:underline">
                        {post.title}
                      </h2>
                      {post.excerpt && (
                        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted">{post.excerpt}</p>
                      )}
                    </div>
                    <div className="mt-5 flex items-center justify-between border-t border-border/60 pt-3 text-xs text-muted">
                      <span>{formatDate(post.published_at || post.updated_at)}</span>
                      <span>{post.reading_time_min} min read</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
