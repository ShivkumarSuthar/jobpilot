import type { Metadata } from "next";
import { BlogArticleView } from "@/components/BlogArticleView";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { fetchPublicBlogPost, serializeJsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";

// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;
// No pages at build time: each one is rendered on its first visit, then cached like the others.
export async function generateStaticParams() {
  return [];
}

import { notFound } from "next/navigation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await fetchPublicBlogPost(slug);
  if (!data) notFound();
  const { post, global: g } = data;
  const eff = post.effective_seo;
  return {
    title: { absolute: eff.title },
    description: eff.description,
    keywords: post.tags.length > 0 ? post.tags : undefined,
    authors: [
      post.author
        ? { name: post.author.name, url: post.author.url }
        : { name: post.author_name || g.brand_name || SITE.name },
    ],
    alternates: { canonical: eff.canonical_url },
    robots: eff.robots,
    openGraph: {
      type: "article",
      siteName: g.brand_name || SITE.name,
      title: eff.og_title,
      description: eff.og_description,
      url: eff.canonical_url,
      publishedTime: post.published_at || post.created_at,
      modifiedTime: post.content_updated_at || post.published_at || post.updated_at,
      authors: [post.author?.url || post.author_name || g.brand_name || SITE.name],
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
        <BlogArticleView
          article={{
            title: post.title,
            excerpt: post.excerpt,
            post_type: post.post_type,
            category: post.category,
            author_name: post.author_name,
            author: post.author,
            date_iso: post.published_at || post.updated_at,
            updated_iso: post.content_updated_at,
            reading_time_min: post.reading_time_min,
            cover_image: post.cover_image,
            cover_image_alt: post.cover_image_alt,
            fallback_image: post.effective_seo?.og_image,
            content_html: post.content_html,
            tags: post.tags,
            faqs: post.faqs,
            canonical_url: post.effective_seo.canonical_url,
          }}
          related={related}
        />
      </main>

      <SiteFooter />
    </div>
  );
}
