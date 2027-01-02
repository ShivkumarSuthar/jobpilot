import { fetchPublicBlogPosts } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";

export const revalidate = 86400;

function escXml(str: string): string {
  return (str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET() {
  const data = await fetchPublicBlogPosts({ limit: 40 });
  const base = data?.global.resolved_base_url || SITE_URL;
  const brand = data?.global.brand_name || SITE.name;
  const posts = data?.posts ?? [];

  const itemsXml = posts
    .map((p) => {
      const link = p.effective_seo.canonical_url || `${base}/blog/${p.slug}`;
      const pubDate = new Date(p.published_at || p.updated_at || Date.now()).toUTCString();
      const desc = p.excerpt || p.effective_seo.description || "";
      return `
    <item>
      <title>${escXml(p.title)}</title>
      <link>${escXml(link)}</link>
      <guid isPermaLink="true">${escXml(link)}</guid>
      <pubDate>${escXml(pubDate)}</pubDate>
      <category>${escXml(p.category)}</category>
      <description>${escXml(desc)}</description>
    </item>`;
    })
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escXml(brand)} Blog &amp; Hiring News</title>
    <link>${escXml(base)}/blog</link>
    <description>${escXml(data?.global.default_description || SITE.description)}</description>
    <language>${escXml(data?.global.default_language || "en-in")}</language>
    <atom:link href="${escXml(base)}/blog/rss.xml" rel="self" type="application/rss+xml" />${itemsXml}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex, follow",
    },
  });
}
