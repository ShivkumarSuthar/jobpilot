import { ArrowLeft, Calendar, Clock, FileCheck2, FilePenLine, RefreshCw, User as UserIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { resolveBlogVisualUrl } from "@/components/BlogCard";
import { BlogShareBar } from "@/components/BlogShareBar";
import { buttonClass } from "@/components/ui";
import type { CmsAuthor, CmsPost, CmsPostFaq } from "@/lib/types";

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

/** Add stable id="..." anchors on H2 elements and extract Table of Contents links. */
export function injectTocAndAnchors(html: string): { html: string; toc: { id: string; text: string }[] } {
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

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

/** True when the content was edited at least a day after publishing (same-day typo fixes don't count). */
function isLaterUpdate(published?: string | null, updated?: string | null): boolean {
  if (!published || !updated) return false;
  const gap = new Date(updated).getTime() - new Date(published).getTime();
  return Number.isFinite(gap) && gap >= 24 * 60 * 60 * 1000;
}

export interface BlogArticleViewData {
  title: string;
  excerpt?: string;
  post_type: "blog" | "news";
  category: string;
  author_name: string;
  /** Configured author behind the byline: links the name to /authors/<slug> and adds an author box. */
  author?: CmsAuthor | null;
  date_iso?: string | null;
  /** Shown as "Updated …" when it is at least a day after date_iso. */
  updated_iso?: string | null;
  reading_time_min: number;
  cover_image?: string;
  cover_image_alt?: string;
  /** Branded social/header fallback when a post has no uploaded cover image. */
  fallback_image?: string;
  content_html: string;
  tags: string[];
  faqs: CmsPostFaq[];
  canonical_url: string;
}

function ArticleNavLink({
  href,
  className,
  previewMode,
  children,
}: {
  href: string;
  className?: string;
  previewMode?: boolean;
  children: ReactNode;
}) {
  if (previewMode) {
    return <span className={className}>{children}</span>;
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/** Shared article layout rendered both on `/blog/[slug]` and in the Admin live preview tab. */
export function BlogArticleView({
  article,
  related = [],
  previewMode = false,
  compactSidebar = false,
}: {
  article: BlogArticleViewData;
  related?: CmsPost[];
  previewMode?: boolean;
  compactSidebar?: boolean;
}) {
  const { html: renderedHtml, toc } = injectTocAndAnchors(article.content_html);
  const heroImage = resolveBlogVisualUrl(article.cover_image, article.fallback_image);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5">
          <ArticleNavLink href="/" className="hover:text-foreground" previewMode={previewMode}>
            Home
          </ArticleNavLink>
          <span>/</span>
          <ArticleNavLink href="/blog" className="hover:text-foreground" previewMode={previewMode}>
            Blog &amp; News
          </ArticleNavLink>
          <span>/</span>
          <span className="max-w-[200px] truncate font-medium text-foreground sm:max-w-md">{article.title}</span>
        </nav>
        <ArticleNavLink
          href="/blog"
          className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
          previewMode={previewMode}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to all articles
        </ArticleNavLink>
      </div>

      <div className={compactSidebar ? "grid gap-10" : "grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]"}>
        {/* Article Column */}
        <article className="min-w-0">
          <header className="border-b border-border pb-6">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-semibold text-accent">
                {article.post_type === "news" ? "Latest News" : "Career Guide"}
              </span>
              <ArticleNavLink
                href={`/blog?category=${encodeURIComponent(article.category)}`}
                className="rounded-full bg-surface-2 px-2.5 py-0.5 font-medium text-muted hover:text-foreground"
                previewMode={previewMode}
              >
                {article.category}
              </ArticleNavLink>
            </div>

            <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl sm:leading-[1.15]">
              {article.title}
            </h1>

            {article.excerpt && (
              <p className="mt-3 text-base leading-relaxed text-muted sm:text-lg">{article.excerpt}</p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-muted">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <UserIcon className="h-3.5 w-3.5 text-muted" aria-hidden />
                  {article.author ? (
                    <ArticleNavLink
                      href={`/authors/${article.author.slug}`}
                      className="hover:underline"
                      previewMode={previewMode}
                    >
                      {article.author.name}
                    </ArticleNavLink>
                  ) : (
                    article.author_name
                  )}
                </span>
                {article.date_iso && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" aria-hidden />
                    <time dateTime={article.date_iso}>{formatDate(article.date_iso)}</time>
                  </span>
                )}
                {isLaterUpdate(article.date_iso, article.updated_iso) && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <RefreshCw className="h-3.5 w-3.5 text-muted" aria-hidden />
                    Updated <time dateTime={article.updated_iso!}>{formatDate(article.updated_iso)}</time>
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  {article.reading_time_min} min read
                </span>
              </div>
              <BlogShareBar title={article.title} url={article.canonical_url} />
            </div>
          </header>

          {heroImage && (
            <figure className="mt-7 overflow-hidden rounded-[22px] border border-border bg-surface-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={heroImage}
                alt={article.cover_image_alt || article.title}
                className="max-h-[460px] w-full object-cover"
              />
              {article.cover_image && article.cover_image_alt && (
                <figcaption className="border-t border-border bg-surface px-4 py-2 text-xs text-muted">
                  {article.cover_image_alt}
                </figcaption>
              )}
            </figure>
          )}

          {/* Mobile TOC */}
          {toc.length >= 2 && (
            <div className={compactSidebar ? "mt-7 rounded-[22px] border border-border bg-surface p-4" : "mt-7 rounded-[22px] border border-border bg-surface p-4 lg:hidden"}>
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
          {article.tags.length > 0 && (
            <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-border pt-6">
              <span className="text-xs font-medium text-muted">Topics:</span>
              {article.tags.map((tag) => (
                <ArticleNavLink
                  key={tag}
                  href={`/blog?q=${encodeURIComponent(tag)}`}
                  className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted transition hover:text-foreground"
                  previewMode={previewMode}
                >
                  #{tag}
                </ArticleNavLink>
              ))}
            </div>
          )}

          {article.author && <AuthorBox author={article.author} previewMode={previewMode} />}

          {/* FAQ Section */}
          {article.faqs.length > 0 && (
            <section className="mt-10 rounded-[22px] border border-border bg-surface p-6">
              <h2 className="text-xl font-bold tracking-tight">Frequently Asked Questions</h2>
              <div className="mt-4 divide-y divide-border">
                {article.faqs.map((faq, idx) => (
                  <div key={idx} className="py-4 first:pt-0 last:pb-0">
                    <h3 className="text-base font-semibold text-foreground">{faq.question}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">{faq.answer}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* End-of-article Product CTA */}
          <section className="mt-10 rounded-[22px] border border-border bg-surface-2/40 p-6 sm:p-7">
            <h2 className="text-lg font-bold tracking-tight">Get shortlisted faster with ApplyAlter</h2>
            <p className="mt-1.5 text-sm text-muted">
              Check how well your resume scores against real job postings or build a clean ATS-friendly resume in
              minutes.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <ArticleNavLink href="/resume-builder" className={buttonClass("primary", "sm")} previewMode={previewMode}>
                <FilePenLine className="h-4 w-4" /> Free Resume Builder
              </ArticleNavLink>
              <ArticleNavLink href="/resume-score" className={buttonClass("secondary", "sm")} previewMode={previewMode}>
                <FileCheck2 className="h-4 w-4" /> Free Resume Score
              </ArticleNavLink>
            </div>
          </section>
        </article>

        {/* Sticky Sidebar (TOC + Quick Tool Links) */}
        {!compactSidebar && (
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
                  Benchmark your CV against active Indian roles or build a clean ATS resume. Both are free to try.
                </p>
                <div className="flex flex-col gap-2">
                  <ArticleNavLink href="/resume-score" className={buttonClass("primary", "sm", "w-full")} previewMode={previewMode}>
                    Check Resume Score
                  </ArticleNavLink>
                  <ArticleNavLink href="/resume-builder" className={buttonClass("secondary", "sm", "w-full")} previewMode={previewMode}>
                    Open Resume Builder
                  </ArticleNavLink>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Related Articles */}
      {related.length > 0 && (
        <section className="mt-14 border-t border-border pt-10">
          <h2 className="text-xl font-bold tracking-tight">More from ApplyAlter Blog &amp; News</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-3">
            {related.map((item) => (
              <ArticleNavLink
                key={item.id}
                href={`/blog/${item.slug}`}
                className="card group flex flex-col justify-between p-5 transition hover:border-foreground/30"
                previewMode={previewMode}
              >
                <div>
                  <span className="text-[11px] font-medium text-muted">
                    {item.post_type === "news" ? "News" : "Guide"} · {item.category}
                  </span>
                  <h3 className="mt-2 line-clamp-2 text-base font-semibold group-hover:underline">{item.title}</h3>
                </div>
                <p className="mt-4 text-xs text-muted">{item.reading_time_min} min read</p>
              </ArticleNavLink>
            ))}
          </div>
        </section>
      )}
    </>
  );
}


/** "About the author" card under an article: who wrote it and why they know the topic (E-E-A-T). */
export function AuthorBox({ author, previewMode = false }: { author: CmsAuthor; previewMode?: boolean }) {
  const initials = author.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <section aria-label="About the author" className="mt-10 flex gap-4 rounded-[22px] border border-border bg-surface p-6">
      {author.photo_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={author.photo_url}
          alt={author.name}
          width={56}
          height={56}
          loading="lazy"
          className="h-14 w-14 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-base font-bold text-white">
          {initials}
        </span>
      )}
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">About the author</p>
        <p className="mt-1 text-base font-semibold text-foreground">
          <ArticleNavLink href={`/authors/${author.slug}`} className="hover:underline" previewMode={previewMode}>
            {author.name}
          </ArticleNavLink>
          {author.job_title && <span className="font-normal text-muted"> · {author.job_title}</span>}
        </p>
        {author.bio && <p className="mt-1.5 text-sm leading-relaxed text-muted">{author.bio}</p>}
        {author.same_as.length > 0 && (
          <ul className="mt-2.5 flex flex-wrap gap-3 text-xs">
            {author.same_as.map((u) => (
              <li key={u}>
                <a href={u} target="_blank" rel="noopener noreferrer me" className="font-medium text-foreground hover:underline">
                  {profileLabel(u)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** "LinkedIn", "X", "GitHub"… from a profile URL; falls back to the host name. */
export function profileLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const known: Record<string, string> = {
      "linkedin.com": "LinkedIn",
      "x.com": "X",
      "twitter.com": "X",
      "github.com": "GitHub",
      "youtube.com": "YouTube",
      "instagram.com": "Instagram",
      "medium.com": "Medium",
    };
    return known[host] || host;
  } catch {
    return url;
  }
}
