import Link from "next/link";
import type { CmsPost } from "@/lib/types";

export function formatPostDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Normalize same-site `/og-image?...` URLs to a relative path so local dev and production both load from `'self'`. */
export function resolveBlogVisualUrl(coverImage?: string | null, ogImage?: string | null, slug?: string): string {
  const custom = (coverImage || "").trim();
  if (custom) return custom;
  const rawOg = (ogImage || "").trim();
  if (rawOg) {
    try {
      const u = new URL(rawOg);
      if (u.pathname === "/og-image") return `${u.pathname}${u.search}`;
    } catch {
      if (rawOg.startsWith("/")) return rawOg;
    }
    return rawOg;
  }
  return slug ? `/og-image?post=${encodeURIComponent(slug)}` : "";
}

/* One article: cover, title, two-line summary, then author · date · read time. The whole card is the link.
   Used on the landing page and /blog. */
export function BlogCard({ post }: { post: CmsPost }) {
  const byline = post.author?.name || post.author_name;
  const initials = (byline || "A").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  const visualSrc = resolveBlogVisualUrl(post.cover_image, post.effective_seo?.og_image, post.slug);
  return (
    <Link href={`/blog/${post.slug}`} className="group flex min-w-0 flex-col transition-transform duration-200 hover:-translate-y-0.5">
      <div className="aspect-[16/9] overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--panel)]">
        {visualSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={visualSrc}
            alt={post.cover_image_alt || post.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full items-end p-4">
            <span className="rounded-[8px] bg-[var(--mint)] px-2.5 py-1 text-xs font-semibold text-[var(--foreground)]">
              {post.category}
            </span>
          </div>
        )}
      </div>
      <h3 className="mt-4 line-clamp-2 text-lg leading-snug font-bold tracking-[-0.02em] group-hover:underline sm:text-xl">
        {post.title}
      </h3>
      {post.excerpt && <p className="mt-1.5 line-clamp-2 text-[15px] leading-relaxed text-muted">{post.excerpt}</p>}
      <p className="mt-3 flex min-w-0 items-center gap-2 text-sm text-muted">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-[10px] font-bold text-white">
          {initials}
        </span>
        <span className="truncate">
          {byline} · {formatPostDate(post.published_at)} · {post.reading_time_min} min read
        </span>
      </p>
    </Link>
  );
}
