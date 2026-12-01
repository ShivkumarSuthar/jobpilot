import Link from "next/link";
import type { CmsPost } from "@/lib/types";

export function formatPostDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/* One article: cover, title, two-line summary, then author · date · read time. The whole card is the link.
   Used on the landing page and /blog. */
export function BlogCard({ post }: { post: CmsPost }) {
  const initials = (post.author_name || "A").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <Link href={`/blog/${post.slug}`} className="group flex min-w-0 flex-col">
      <div className="aspect-[16/9] overflow-hidden rounded-xl border border-border bg-surface-2">
        {post.cover_image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.cover_image}
            alt={post.cover_image_alt || ""}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full items-end p-4">
            <span className="rounded-md bg-surface px-2 py-1 text-xs font-medium text-muted">{post.category}</span>
          </div>
        )}
      </div>
      <h3 className="mt-4 line-clamp-2 text-lg leading-snug font-semibold tracking-tight group-hover:underline sm:text-xl">
        {post.title}
      </h3>
      {post.excerpt && <p className="mt-1.5 line-clamp-2 text-[15px] leading-relaxed text-muted">{post.excerpt}</p>}
      <p className="mt-3 flex min-w-0 items-center gap-2 text-sm text-muted">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background">
          {initials}
        </span>
        <span className="truncate">
          {post.author_name} · {formatPostDate(post.published_at)} · {post.reading_time_min} min read
        </span>
      </p>
    </Link>
  );
}
