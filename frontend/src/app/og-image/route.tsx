import { ImageResponse } from "next/og";
import { fetchJobMarketPage, fetchPublicAuthor, fetchPublicBlogPost, fetchPublicBootstrap, jobMarketTitle } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { BRAND } from "@/lib/palette";

/* /og-image?page=/pricing, /og-image?post=<slug> or /og-image?author=<slug>: a 1200×630 social preview card with that page's own title.
   The backend points og:image here (agent/cms_seo.generated_og_image) for pages and posts without their own image.
   Only a slug comes in; the text is looked up here, so the route cannot be used to stamp arbitrary text on our domain. */

const SIZE = { width: 1200, height: 630 };
const CACHE = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800";

type Card = { kicker: string; title: string; subtitle: string; footer: string };

/** "Pricing · ApplyAlter" / "Guide | ApplyAlter" -> "Pricing" / "Guide". */
function stripBrand(title: string, brand: string): string {
  const esc = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return title.replace(new RegExp(`\\s*[·|–—-]\\s*${esc}\\s*$`, "i"), "").trim() || title;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : t;
}

async function cardFor(params: URLSearchParams): Promise<Card | null> {
  const postSlug = params.get("post");
  if (postSlug) {
    const data = await fetchPublicBlogPost(postSlug);
    if (!data) return null;
    const { post } = data;
    const byline = post.author?.name || post.author_name;
    return {
      kicker: post.post_type === "news" ? `News · ${post.category}` : post.category || "Career guide",
      title: clip(post.title, 110),
      subtitle: clip(post.excerpt || "", 150),
      footer: [byline, `${post.reading_time_min} min read`].filter(Boolean).join("  ·  "),
    };
  }
  const market = params.get("market"); // "<city>/<role>"
  if (market) {
    const [city, role] = market.split("/");
    const p = city && role ? await fetchJobMarketPage(city, role) : null;
    if (!p) return null;
    const top = p.skills.slice(0, 4).map((s) => s.skill).join(" · ");
    return {
      kicker: "Job market",
      title: clip(jobMarketTitle(p.role.name, p.city), 80),
      subtitle: `${p.openings} openings from ${p.companies} companies${top ? `  ·  ${top}` : ""}`,
      footer: p.levels.fresher ? `${p.levels.fresher} open to freshers` : "",
    };
  }
  const authorSlug = params.get("author");
  if (authorSlug) {
    const data = await fetchPublicAuthor(authorSlug);
    if (!data) return null;
    const { author, posts } = data;
    return {
      kicker: "Author",
      title: clip(author.name, 60),
      subtitle: clip([author.job_title, author.bio].filter(Boolean).join(" · "), 150),
      footer: posts.length ? `${posts.length} article${posts.length === 1 ? "" : "s"}` : "",
    };
  }
  const pageSlug = params.get("page");
  if (pageSlug) {
    const boot = await fetchPublicBootstrap();
    const page = boot?.pages.find((p) => p.slug === pageSlug && p.status === "published" && p.is_public !== false);
    if (!page) return null;
    const brand = boot?.global.brand_name || SITE.name;
    return {
      kicker: brand,
      title: clip(stripBrand(page.effective_seo.og_title || page.title, brand), 90),
      subtitle: clip(page.effective_seo.og_description || "", 150),
      footer: "",
    };
  }
  return null;
}

/** Long titles get a smaller font so they stay within three lines. */
function titleSize(title: string): number {
  if (title.length <= 30) return 76;
  if (title.length <= 55) return 64;
  if (title.length <= 80) return 54;
  return 46;
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  let fetched = null;
  try {
    fetched = await cardFor(params);
  } catch {
    fetched = null;
  }
  const card = fetched ?? {
    kicker: SITE.name,
    title: "Get shortlisted, calmly.",
    subtitle: "Fewer applications, better ones, and nothing invented.",
    footer: "",
  };
  const host = (() => {
    try {
      return new URL(req.url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  const domain = host && host !== "localhost" ? host : "applyalter.in";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: BRAND.ink,
          color: BRAND.white,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <svg width="44" height="44" viewBox="0 0 64 64">
              <polygon points="32,6 4,58 19,58 32,31" fill={BRAND.riso} />
              <polygon points="32,6 45,58 60,58 32,31" fill={BRAND.forest} />
              <polygon points="32,24 19,58 28.5,58 32,46 35.5,58 45,58" fill={BRAND.slate} />
            </svg>
            <span style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.03em", color: BRAND.white }}>applyalter</span>
          </div>
          {card.kicker && card.kicker !== SITE.name && (
            <span
              style={{
                display: "flex",
                fontSize: 22,
                fontWeight: 600,
                color: BRAND.ink,
                background: BRAND.chip,
                borderRadius: 999,
                padding: "8px 20px",
              }}
            >
              {clip(card.kicker, 40)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div
            style={{
              display: "flex",
              fontSize: titleSize(card.title),
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.035em",
              maxWidth: 1050,
            }}
          >
            {card.title}
          </div>
          {card.subtitle && (
            <div style={{ display: "flex", fontSize: 27, lineHeight: 1.35, color: BRAND.faintOnInk, maxWidth: 1000 }}>
              {card.subtitle}
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 22, color: BRAND.foldOnDark }}>
          <span>{card.footer}</span>
          <span style={{ fontWeight: 600, color: BRAND.white }}>{domain}</span>
        </div>
      </div>
    ),
    { ...SIZE, headers: { "Cache-Control": CACHE, "X-Robots-Tag": "noindex, noarchive" } },
  );
}
