import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, Rss } from "lucide-react";
import Link from "next/link";
import { BlogCard } from "@/components/BlogCard";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buildRouteMetadata, fetchPublicBlogPage } from "@/lib/seo";

export const dynamic = "force-dynamic";

const PER_PAGE = 6;

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/blog", {
    title: "Career Blog & Latest Hiring News | ApplyAlter",
    description:
      "Practical ATS resume guides, interview prep playbooks, recruiter outreach scripts, and latest Indian tech & fresher hiring updates.",
  });
}

type Sort = "latest" | "oldest";

/** /blog?topic=…&sort=…&page=… with empty values left out, so links stay short. */
function blogHref(topic: string, sort: Sort, page: number) {
  const q = new URLSearchParams();
  if (topic) q.set("topic", topic);
  if (sort !== "latest") q.set("sort", sort);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/blog?${s}` : "/blog";
}

const pill = (active: boolean) =>
  `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
    active ? "bg-foreground text-background" : "border border-border text-muted hover:text-foreground"
  }`;

export default async function BlogIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string; category?: string; sort?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const topic = (sp.topic || sp.category || "").trim(); // ?category= kept for old links
  const sort: Sort = sp.sort === "oldest" ? "oldest" : "latest";
  const page = Math.max(1, Number.parseInt(sp.page || "1", 10) || 1);

  const data = await fetchPublicBlogPage({ topic, sort, page, perPage: PER_PAGE });
  const posts = data?.posts ?? [];
  const topics = data?.topics ?? [];
  const pages = data?.pages ?? 1;
  const current = data?.page ?? 1;

  return (
    <div className="flex min-h-screen flex-col">
      <BreadcrumbJsonLd items={[{ name: "Blog", path: "/blog" }]} />
      <PublicHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Blog</h1>
            <p className="mt-2 text-muted">Resume, interview and job-search guides, and hiring news from India.</p>
          </div>
          <Link href="/blog/rss.xml" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
            <Rss className="h-4 w-4" aria-hidden /> RSS
          </Link>
        </div>

        {/* topic on the left (scrolls sideways on a phone), order on the right */}
        <div className="mt-8 flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <nav aria-label="Topics" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
            <Link href={blogHref("", sort, 1)} className={pill(!topic)}>
              All
            </Link>
            {topics.map((t) => (
              <Link key={t} href={blogHref(t, sort, 1)} className={pill(topic === t)}>
                {t}
              </Link>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-1 rounded-full border border-border p-1 text-sm" role="group" aria-label="Order">
            {(["latest", "oldest"] as const).map((o) => (
              <Link
                key={o}
                href={blogHref(topic, o, 1)}
                aria-current={sort === o ? "true" : undefined}
                className={`rounded-full px-3 py-1 font-medium ${sort === o ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                {o === "latest" ? "Latest" : "Oldest"}
              </Link>
            ))}
          </div>
        </div>

        {posts.length === 0 ? (
          <p className="py-20 text-center text-muted">
            {data ? "No articles here yet." : "Couldn't load articles. Please try again in a minute."}
          </p>
        ) : (
          <div className="mt-8 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((p) => (
              <BlogCard key={p.id} post={p} />
            ))}
          </div>
        )}

        {pages > 1 && (
          <nav aria-label="Pages" className="mt-14 flex items-center justify-center gap-1.5 text-sm">
            {current > 1 ? (
              <Link href={blogHref(topic, sort, current - 1)} className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 font-medium hover:bg-surface-2">
                <ChevronLeft className="h-4 w-4" /> Previous
              </Link>
            ) : null}
            {Array.from({ length: pages }, (_, i) => i + 1)
              .filter((n) => n === 1 || n === pages || Math.abs(n - current) <= 1)
              .map((n, i, list) => (
                <span key={n} className="flex items-center gap-1.5">
                  {i > 0 && n - list[i - 1] > 1 && <span className="px-1 text-muted">…</span>}
                  <Link
                    href={blogHref(topic, sort, n)}
                    aria-current={n === current ? "page" : undefined}
                    className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 font-medium tabular-nums ${
                      n === current ? "bg-foreground text-background" : "hover:bg-surface-2"
                    }`}
                  >
                    {n}
                  </Link>
                </span>
              ))}
            {current < pages ? (
              <Link href={blogHref(topic, sort, current + 1)} className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 font-medium hover:bg-surface-2">
                Next <ChevronRight className="h-4 w-4" />
              </Link>
            ) : null}
          </nav>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
