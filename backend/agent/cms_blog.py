"""Blog & Latest News CMS engine, Postgres-backed media storage, SEO auditing, and AI Topic & Prompt Studio."""
from __future__ import annotations

import json
import math
import re
import threading
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlparse

from . import cms_seo, db, htmlsafe
from .llm import LLMError

POST_TYPES = ("blog", "news")
POST_STATUSES = ("draft", "published")
POST_SCHEMA_TYPES = ("BlogPosting", "NewsArticle")
# Fields readers see; editing one of these (after first publish) is a real content update.
CONTENT_FIELDS = ("title", "excerpt", "content_html", "faq_json")

DEFAULT_CATEGORIES = [
    "Career Guides",
    "Resume Tips",
    "Interview Prep",
    "Hiring News",
    "Market Trends",
    "Product Updates",
]

ALLOWED_IMAGE_MIMES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
}
MAX_MEDIA_BYTES = 3 * 1024 * 1024  # 3 MB max per image upload


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _publish_time(raw: Any) -> str | None:
    """A publish time from the admin form -> UTC "YYYY-MM-DDTHH:MM:SSZ" (the same form as _now(), so the two
    compare as text). The admin page sends an exact ISO time with its zone; a time without one is taken as UTC."""
    text = str(raw or "").strip()
    if not text:
        return None
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as e:
        raise ValueError("Publish date must be a date and time, like 2026-12-05T09:30:00Z.") from e
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def is_live(row: dict[str, Any]) -> bool:
    """Visible to the public: published, and its publish time has come (a future time = scheduled, goes live
    by itself at that time, no job needed)."""
    return row.get("status") == "published" and (row.get("published_at") or "") <= _now()


def _strip_html(html: str) -> str:
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html or "", flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def sanitize_post_slug(raw: str) -> str:
    s = (raw or "").strip().lower()
    if s.startswith(("http://", "https://")):
        s = urlparse(s).path or ""
    elif re.match(r"^[a-z0-9.-]+\.[a-z]{2,}/+", s):
        s = re.sub(r"^[a-z0-9.-]+\.[a-z]{2,}(?=/)", "", s)
        s = re.sub(r"[?#].*$", "", s)
    elif s.startswith("/") or s.startswith("blog/"):
        s = re.sub(r"[?#].*$", "", s)
    s = re.sub(r"^(?:/*blog/+|/+)", "", s)
    s = re.sub(r"[^a-z0-9-]+", "-", s)
    s = re.sub(r"-{2,}", "-", s).strip("-")
    if not s:
        raise ValueError("Post URL slug is required.")
    if len(s) > 110:
        raise ValueError("Post slug must be at most 110 characters.")
    return s


def compute_reading_time(html: str) -> int:
    words = len(_strip_html(html).split())
    return max(1, math.ceil(words / 200))


class _PostHtmlInspector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.h1_count = 0
        self.h2_count = 0
        self.total_imgs = 0
        self.missing_alt_imgs = 0
        self.internal_links: list[str] = []
        self.has_video = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "").strip() for k, v in attrs}
        if t == "h1":
            self.h1_count += 1
        elif t == "h2":
            self.h2_count += 1
        elif t == "img":
            self.total_imgs += 1
            if not attr_map.get("alt"):
                self.missing_alt_imgs += 1
        elif t in ("video", "iframe"):
            self.has_video = True
        elif t == "a":
            href = attr_map.get("href", "")
            if href.startswith("/") and not href.startswith("//"):
                clean = href.split("#", 1)[0].split("?", 1)[0].rstrip("/") or "/"
                self.internal_links.append(clean)


def _parse_json_list(raw: Any) -> list:
    if isinstance(raw, list):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return parsed
        except json.JSONDecodeError:
            pass
    return []


def _normalize_tags(raw: Any) -> list[str]:
    items = _parse_json_list(raw) if not isinstance(raw, str) or raw.strip().startswith("[") else raw.split(",")
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        t = str(item or "").strip()[:40]
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t)
    return out[:12]


def _normalize_faqs(raw: Any) -> list[dict[str, str]]:
    items = _parse_json_list(raw)
    out: list[dict[str, str]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        q = str(item.get("question") or "").strip()[:300]
        a = str(item.get("answer") or "").strip()[:1200]
        if q and a:
            out.append({"question": q, "answer": a})
    return out[:15]


def resolve_post_seo(post: dict[str, Any], global_seo: dict[str, Any]) -> dict[str, Any]:
    base = global_seo["resolved_base_url"]
    brand = global_seo["brand_name"]
    slug = post["slug"]
    public_path = f"/blog/{slug}"
    title = (post.get("title") or "").strip()
    excerpt = (post.get("excerpt") or "").strip()

    custom_title = (post.get("seo_title") or "").strip()
    effective_title = custom_title or (f"{title} | {brand}" if title else global_seo["default_title"])

    content_text = _strip_html(post.get("content_html") or "")
    auto_desc = excerpt or (content_text[:157] + "..." if len(content_text) > 160 else content_text)
    effective_desc = (post.get("meta_description") or "").strip() or auto_desc or global_seo["default_description"]

    og_title = (post.get("og_title") or "").strip() or effective_title
    og_desc = (post.get("og_description") or "").strip() or effective_desc
    cover = (post.get("cover_image") or "").strip()
    og_img_raw = (post.get("og_image") or "").strip() or cover
    if og_img_raw:
        og_img = f"{base}{og_img_raw}" if og_img_raw.startswith("/") else og_img_raw
    else:
        # No custom or cover image: a generated card with this post's title (frontend /og-image route).
        og_img = cms_seo.generated_og_image(base, "post", slug, post.get("updated_at"))
    og_img_alt = (
        (post.get("og_image_alt") or "").strip()
        or (post.get("cover_image_alt") or "").strip()
        or title
        or global_seo.get("default_og_image_alt")
        or brand
    )

    custom_canonical = (post.get("canonical_url") or "").strip()
    if custom_canonical.startswith("/"):
        canonical = f"{base}{custom_canonical}"
    else:
        canonical = custom_canonical or f"{base}{public_path}"

    indexable = (
        bool(post.get("robots_index", 1))
        and bool(global_seo.get("default_index", True))
        and post.get("status") == "published"
    )
    followable = bool(post.get("robots_follow", 1)) and bool(global_seo.get("default_follow", True))

    return {
        "public_path": public_path,
        "title": effective_title,
        "description": effective_desc,
        "canonical_url": canonical,
        "robots": {"index": indexable, "follow": followable},
        "og_title": og_title,
        "og_description": og_desc,
        "og_image": og_img,
        "og_image_alt": og_img_alt,
    }


# ------------------------------------------------------------------ Authors (E-E-A-T)
GENERIC_BYLINES = ("", "applyalter editorial", "applyalter", "applyalter team")


def resolve_author(author_name: str | None, global_seo: dict[str, Any]) -> dict[str, Any] | None:
    """The configured author behind a post's byline.

    A byline matching an author's name gets that author; a blank or generic byline
    ("ApplyAlter Editorial", the brand name) gets the default (first) author. Anything else stays unlinked.
    """
    authors = global_seo.get("authors") or []
    if not authors:
        return None
    name = (author_name or "").strip().lower()
    for a in authors:
        if a["name"].strip().lower() == name:
            return a
    brand = (global_seo.get("brand_name") or "").strip().lower()
    generic = {*GENERIC_BYLINES, brand, f"{brand} editorial", f"{brand} team"}
    return authors[0] if name in generic else None


def author_url(author: dict[str, Any], global_seo: dict[str, Any]) -> str:
    return f"{global_seo['resolved_base_url']}/authors/{author['slug']}"


def _abs(url: str, base: str) -> str:
    return f"{base}{url}" if url.startswith("/") else url


def author_json_ld(author: dict[str, Any], global_seo: dict[str, Any]) -> dict[str, Any]:
    """schema.org Person for an author; the same @id is used on posts and on the author page."""
    base = global_seo["resolved_base_url"]
    url = author_url(author, global_seo)
    doc: dict[str, Any] = {"@type": "Person", "@id": f"{url}#person", "name": author["name"], "url": url}
    if author.get("job_title"):
        doc["jobTitle"] = author["job_title"]
        doc["worksFor"] = {"@id": f"{base}/#org"}
    if author.get("bio"):
        doc["description"] = author["bio"]
    if author.get("photo_url"):
        doc["image"] = _abs(author["photo_url"], base)
    if author.get("same_as"):
        doc["sameAs"] = author["same_as"]
    if author.get("knows_about"):
        doc["knowsAbout"] = author["knows_about"]
    return doc


def public_author(author: dict[str, Any], global_seo: dict[str, Any]) -> dict[str, Any]:
    return {**author, "url": author_url(author, global_seo)}


def get_public_author(conn, slug: str) -> dict[str, Any] | None:
    """An author's public profile with their live posts (newest first) and the page's JSON-LD."""
    global_seo = cms_seo.get_global_seo(conn)
    author = next((a for a in global_seo.get("authors") or [] if a["slug"] == (slug or "").strip().lower()), None)
    if not author:
        return None
    posts = [p for p in list_posts(conn, public_only=True, limit=100_000)
             if (p.get("author") or {}).get("slug") == author["slug"]]
    posts.sort(key=lambda p: p.get("published_at") or "", reverse=True)
    base = global_seo["resolved_base_url"]
    url = author_url(author, global_seo)
    person = author_json_ld(author, global_seo)
    structured = [
        {
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            "@id": url,
            "url": url,
            "name": f"{author['name']} – {global_seo.get('brand_name') or 'ApplyAlter'}",
            "inLanguage": global_seo.get("default_language") or "en-IN",
            "isPartOf": {"@id": f"{base}/#website"},
            **({"dateModified": posts[0].get("updated_at")} if posts else {}),
            "mainEntity": person,
            **({"hasPart": [
                {"@id": f"{p['effective_seo']['canonical_url']}#article"} for p in posts[:20]
            ]} if posts else {}),
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": global_seo.get("brand_name") or "ApplyAlter", "item": f"{base}/"},
                {"@type": "ListItem", "position": 2, "name": "Blog & News", "item": f"{base}/blog"},
                {"@type": "ListItem", "position": 3, "name": author["name"], "item": url},
            ],
        },
    ]
    return {"author": public_author(author, global_seo), "posts": posts, "structured_data": structured}


def author_sitemap_entries(conn, global_seo: dict[str, Any]) -> list[dict[str, Any]]:
    """Sitemap rows for authors with at least one live, indexable post."""
    if not global_seo.get("authors"):
        return []
    latest: dict[str, str] = {}
    for r in conn.execute("SELECT * FROM cms_posts WHERE status = 'published' AND robots_index = 1").fetchall():
        p = dict(r)
        if not is_live(p):
            continue
        a = resolve_author(p.get("author_name"), global_seo)
        if a:
            stamp = p.get("updated_at") or p.get("published_at") or ""
            latest[a["slug"]] = max(latest.get(a["slug"], ""), stamp)
    by_slug = {a["slug"]: a for a in global_seo["authors"]}
    return [
        {
            "url": author_url(by_slug[slug], global_seo),
            "lastModified": stamp or _now(),
            "changeFrequency": "weekly",
            "priority": 0.6,
            "slug": f"/authors/{slug}",
            "title": by_slug[slug]["name"],
        }
        for slug, stamp in latest.items()
    ]


def _reader_text(field: str, value: Any) -> str:
    """What a reader sees: the editor may re-serialize the same HTML, so compare visible text, not markup."""
    raw = str(value or "")
    if field == "content_html":
        raw = _strip_html(raw)
    return " ".join(raw.split())


def modified_at(post: dict[str, Any]) -> str | None:
    """When the article's content last really changed (falls back to its publish time)."""
    return post.get("content_updated_at") or post.get("published_at") or post.get("created_at")


def build_post_json_ld(post: dict[str, Any], global_seo: dict[str, Any], effective: dict[str, Any]) -> list[dict[str, Any]]:
    base = global_seo["resolved_base_url"]
    brand = global_seo.get("brand_name") or "ApplyAlter"
    schema_type = post.get("schema_type") or ("NewsArticle" if post.get("post_type") == "news" else "BlogPosting")
    if schema_type not in POST_SCHEMA_TYPES:
        schema_type = "BlogPosting"

    article_doc: dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": schema_type,
        "@id": f"{effective['canonical_url']}#article",
        "mainEntityOfPage": {"@type": "WebPage", "@id": effective["canonical_url"]},
        "headline": post.get("title") or effective["title"],
        "description": effective["description"],
        "image": [effective["og_image"]],
        "author": author_json_ld(post.get("author"), global_seo) if post.get("author") else {
            "@type": "Person" if post.get("author_name") else "Organization",
            "name": post.get("author_name") or brand,
        },
        "publisher": {"@id": f"{base}/#org"},
        "articleSection": post.get("category") or "Career Guides",
        "inLanguage": global_seo.get("default_language") or "en-IN",
        "datePublished": post.get("published_at") or post.get("created_at"),
        "dateModified": modified_at(post),
    }
    tags = post.get("tags") or []
    if tags:
        article_doc["keywords"] = ", ".join(tags)

    docs: list[dict[str, Any]] = [
        article_doc,
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": brand, "item": f"{base}/"},
                {"@type": "ListItem", "position": 2, "name": "Blog & News", "item": f"{base}/blog"},
                {"@type": "ListItem", "position": 3, "name": post.get("title") or effective["title"], "item": effective["canonical_url"]},
            ],
        },
    ]

    faqs = post.get("faqs") or []
    if faqs:
        docs.append({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": [
                {
                    "@type": "Question",
                    "name": f["question"],
                    "acceptedAnswer": {"@type": "Answer", "text": f["answer"]},
                }
                for f in faqs
            ],
        })
    return docs


def audit_post(post: dict[str, Any], all_posts: list[dict[str, Any]]) -> dict[str, Any]:
    issues: list[dict[str, str]] = []
    pid = post.get("id")
    slug = post.get("slug") or ""
    title = (post.get("title") or "").strip()
    seo_title = (post.get("seo_title") or "").strip()
    meta_desc = (post.get("meta_description") or "").strip()
    focus_kw = (post.get("focus_keyword") or "").strip().lower()
    cover = (post.get("cover_image") or "").strip()
    cover_alt = (post.get("cover_image_alt") or "").strip()
    html = post.get("content_html") or ""

    inspector = _PostHtmlInspector()
    inspector.feed(html)
    plain = _strip_html(html)
    words = len(plain.split())

    if not seo_title:
        issues.append({"code": "missing_seo_title", "severity": "warning", "message": "Add a custom SEO Title (50–60 chars)."})
    elif len(seo_title) > 65:
        issues.append({"code": "long_seo_title", "severity": "recommendation", "message": f"SEO Title is {len(seo_title)} chars (aim for <= 60)."})

    if not meta_desc:
        issues.append({"code": "missing_meta_description", "severity": "warning", "message": "Add a Meta Description (120–160 chars) for higher Google CTR."})
    elif len(meta_desc) > 165:
        issues.append({"code": "long_meta_description", "severity": "recommendation", "message": f"Meta Description is {len(meta_desc)} chars (aim for <= 160)."})

    if pid is not None and seo_title:
        dup = [p["slug"] for p in all_posts if p["id"] != pid and (p.get("seo_title") or "").strip().lower() == seo_title.lower()]
        if dup:
            issues.append({"code": "duplicate_seo_title", "severity": "critical", "message": f"Duplicate SEO title used by /blog/{dup[0]}."})

    if inspector.h1_count > 0:
        issues.append({"code": "body_h1", "severity": "warning", "message": "Remove H1 headings inside body content — Article Title is already rendered as the single H1."})

    if inspector.h2_count == 0 and words > 250:
        issues.append({"code": "no_h2", "severity": "recommendation", "message": "Break long content with H2 subheadings for readability and Table of Contents."})

    if not cover:
        issues.append({"code": "missing_cover_image", "severity": "recommendation", "message": "Add a Cover Image (16:9 / 1200x630) for Google Discover & social sharing."})
    elif not cover_alt:
        issues.append({"code": "missing_cover_alt", "severity": "warning", "message": "Cover Image is missing Alt Text."})

    if inspector.missing_alt_imgs > 0:
        issues.append({"code": "missing_img_alt", "severity": "warning", "message": f"{inspector.missing_alt_imgs} inline image(s) missing alt text."})

    if words < 300:
        issues.append({"code": "thin_content", "severity": "recommendation", "message": f"Article is only {words} words; thorough guides typically rank better at 800+ words."})

    if not inspector.internal_links:
        issues.append({"code": "no_internal_links", "severity": "recommendation", "message": "Add an internal link to /resume-builder, /resume-score, or another article."})

    if focus_kw:
        if focus_kw not in title.lower() and focus_kw not in seo_title.lower():
            issues.append({"code": "kw_not_in_title", "severity": "recommendation", "message": f"Focus keyword '{focus_kw}' does not appear in title."})
        if focus_kw.replace(" ", "-") not in slug and focus_kw not in slug:
            issues.append({"code": "kw_not_in_slug", "severity": "recommendation", "message": f"Consider including focus keyword '{focus_kw}' in URL slug."})

    return {
        "word_count": words,
        "h2_count": inspector.h2_count,
        "image_count": inspector.total_imgs,
        "has_video": inspector.has_video,
        "internal_link_count": len(inspector.internal_links),
        "issues": issues,
    }


def _serialize_post(row: Any, global_seo: dict[str, Any], all_rows: list[dict[str, Any]]) -> dict[str, Any]:
    d = dict(row)
    d["tags"] = _normalize_tags(d.pop("tags_json", "[]"))
    d["faqs"] = _normalize_faqs(d.pop("faq_json", "[]"))
    d["featured"] = bool(d.get("featured"))
    d["robots_index"] = bool(d.get("robots_index", 1))
    d["robots_follow"] = bool(d.get("robots_follow", 1))
    author = resolve_author(d.get("author_name"), global_seo)
    d["author"] = public_author(author, global_seo) if author else None
    eff = resolve_post_seo(d, global_seo)
    d["effective_seo"] = eff
    d["structured_data"] = build_post_json_ld(d, global_seo, eff)
    d["seo_check"] = audit_post(d, all_rows)
    return d


_BLOG_LOCK = threading.Lock()
_BLOG_CACHE: dict[tuple[Any, ...], tuple[float, Any]] = {}
_BLOG_CACHE_TTL = 30.0

# ------------------------------------------------------------------ CRUD
def list_posts(conn, *, public_only: bool = False, post_type: str = "", category: str = "", query: str = "", limit: int = 100) -> list[dict[str, Any]]:
    q = (query or "").strip().lower()
    cat = (category or "").strip().lower()
    pt = (post_type or "").strip().lower()

    cache_key: tuple[Any, ...] | None = None
    if public_only and not q:
        cache_key = ("list", db.scope(), cms_seo.cache_version(), pt, cat, limit)
        now_mono = time.monotonic()
        with _BLOG_LOCK:
            hit = _BLOG_CACHE.get(cache_key)
            if hit and now_mono < hit[0]:
                return list(hit[1])

    cms_seo.ensure_seed(conn)
    global_seo = cms_seo.get_global_seo(conn)
    all_rows = [dict(r) for r in conn.execute("SELECT * FROM cms_posts ORDER BY featured DESC, COALESCE(published_at, updated_at) DESC, id DESC").fetchall()]

    out: list[dict[str, Any]] = []
    for r in all_rows:
        if public_only and not is_live(r):
            continue
        if pt in POST_TYPES and r["post_type"] != pt:
            continue
        if cat and cat != "all" and (r["category"] or "").lower() != cat:
            continue
        if q:
            hay = f"{r['title']} {r['excerpt']} {r['category']} {r['tags_json']}".lower()
            if q not in hay:
                continue
        out.append(_serialize_post(r, global_seo, all_rows))
        if len(out) >= limit:
            break
    if cache_key is not None:
        with _BLOG_LOCK:
            if len(_BLOG_CACHE) > 200:
                _BLOG_CACHE.clear()
            _BLOG_CACHE[cache_key] = (time.monotonic() + _BLOG_CACHE_TTL, out)
    return list(out)


def public_page(conn, *, category: str = "", post_type: str = "", sort: str = "latest", page: int = 1,
                per_page: int = 6) -> dict[str, Any]:
    """One page of live posts for /blog and the landing page: newest (or oldest) first, optional topic."""
    all_live = list_posts(conn, public_only=True, post_type=post_type, limit=100_000)
    topics = sorted({p["category"] for p in all_live})
    cat = (category or "").strip().lower()
    posts = (
        [p for p in all_live if (p.get("category") or "").lower() == cat]
        if cat and cat != "all"
        else list(all_live)
    )
    posts.sort(key=lambda p: p.get("published_at") or "", reverse=sort != "oldest")
    total = len(posts)
    pages = max(1, -(-total // per_page))
    page = min(max(1, page), pages)
    return {"posts": posts[(page - 1) * per_page: page * per_page], "total": total, "page": page, "pages": pages,
            "per_page": per_page, "topics": topics}


def get_post(conn, post_id: int) -> dict[str, Any]:
    cms_seo.ensure_seed(conn)
    global_seo = cms_seo.get_global_seo(conn)
    all_rows = [dict(r) for r in conn.execute("SELECT * FROM cms_posts ORDER BY id").fetchall()]
    row = next((r for r in all_rows if r["id"] == post_id), None)
    if not row:
        raise ValueError("Post not found.")
    return _serialize_post(row, global_seo, all_rows)


def get_public_post_by_slug(conn, slug: str) -> dict[str, Any] | None:
    norm = sanitize_post_slug(slug)
    cache_key = ("slug", db.scope(), cms_seo.cache_version(), norm)
    now_mono = time.monotonic()
    with _BLOG_LOCK:
        hit = _BLOG_CACHE.get(cache_key)
        if hit and now_mono < hit[0]:
            return dict(hit[1]) if hit[1] is not None else None

    cms_seo.ensure_seed(conn)
    row = conn.execute("SELECT * FROM cms_posts WHERE slug = ? AND status = 'published'", (norm,)).fetchone()
    if not row or not is_live(dict(row)):
        return None
    global_seo = cms_seo.get_global_seo(conn)
    serialized = _serialize_post(row, global_seo, [dict(row)])
    with _BLOG_LOCK:
        if len(_BLOG_CACHE) > 200:
            _BLOG_CACHE.clear()
        _BLOG_CACHE[cache_key] = (time.monotonic() + _BLOG_CACHE_TTL, serialized)
    return dict(serialized)


def _prepare_post_fields(body: dict[str, Any]) -> dict[str, Any]:
    title = str(body.get("title") or "").strip()
    if not title:
        raise ValueError("Post title is required.")
    slug = sanitize_post_slug(str(body.get("slug") or title))
    post_type = str(body.get("post_type") or "blog").strip().lower()
    if post_type not in POST_TYPES:
        raise ValueError("Post type must be 'blog' or 'news'.")
    status = str(body.get("status") or "draft").strip().lower()
    if status not in POST_STATUSES:
        raise ValueError("Status must be 'draft' or 'published'.")
    category = str(body.get("category") or ("Hiring News" if post_type == "news" else "Career Guides")).strip()[:60]
    content_html = htmlsafe.sanitize(str(body.get("content_html") or "")[:200_000])  # rendered as-is publicly
    if status == "published" and "[VERIFY" in content_html + json.dumps(body.get("faqs") or ""):
        raise ValueError("This post still has [VERIFY: ...] notes from the AI draft. Check those facts, remove the "
                         "notes, then publish.")
    schema_type = str(body.get("schema_type") or ("NewsArticle" if post_type == "news" else "BlogPosting")).strip()
    if schema_type not in POST_SCHEMA_TYPES:
        schema_type = "NewsArticle" if post_type == "news" else "BlogPosting"

    return {
        "slug": slug,
        "post_type": post_type,
        "category": category or "Career Guides",
        "tags_json": json.dumps(_normalize_tags(body.get("tags"))),
        "title": title[:220],
        "excerpt": str(body.get("excerpt") or "").strip()[:500],
        "content_html": content_html,
        "cover_image": cms_seo.validate_optional_url(str(body.get("cover_image") or ""), allow_relative=True),
        "cover_image_alt": str(body.get("cover_image_alt") or "").strip()[:200],
        "author_name": (str(body.get("author_name") or "ApplyAlter Editorial").strip()[:100] or "ApplyAlter Editorial"),
        "reading_time_min": int(body.get("reading_time_min") or compute_reading_time(content_html)),
        "featured": 1 if body.get("featured") else 0,
        "status": status,
        "seo_title": str(body.get("seo_title") or "").strip()[:160],
        "meta_description": str(body.get("meta_description") or "").strip()[:320],
        "focus_keyword": str(body.get("focus_keyword") or "").strip()[:100],
        "canonical_url": cms_seo.validate_optional_url(str(body.get("canonical_url") or ""), allow_relative=True),
        "robots_index": 1 if body.get("robots_index", True) else 0,
        "robots_follow": 1 if body.get("robots_follow", True) else 0,
        "og_title": str(body.get("og_title") or "").strip()[:160],
        "og_description": str(body.get("og_description") or "").strip()[:320],
        "og_image": cms_seo.validate_optional_url(str(body.get("og_image") or ""), allow_relative=True),
        "og_image_alt": str(body.get("og_image_alt") or "").strip()[:200],
        "faq_json": json.dumps(_normalize_faqs(body.get("faqs"))),
        "schema_type": schema_type,
    }


def create_post(conn, body: dict[str, Any]) -> dict[str, Any]:
    cms_seo.ensure_seed(conn)
    f = _prepare_post_fields(body)
    if conn.execute("SELECT 1 FROM cms_posts WHERE slug = ?", (f["slug"],)).fetchone():
        raise ValueError(f"A post with slug '{f['slug']}' already exists.")
    now = _now()
    published_at = _publish_time(body.get("published_at")) or (now if f["status"] == "published" else None)
    cur = conn.execute(
        """INSERT INTO cms_posts (
               slug, post_type, category, tags_json, title, excerpt, content_html,
               cover_image, cover_image_alt, author_name, reading_time_min, featured,
               status, seo_title, meta_description, focus_keyword, canonical_url,
               robots_index, robots_follow, og_title, og_description, og_image, og_image_alt,
               faq_json, schema_type, created_at, updated_at, published_at
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id""",
        (
            f["slug"], f["post_type"], f["category"], f["tags_json"], f["title"], f["excerpt"], f["content_html"],
            f["cover_image"], f["cover_image_alt"], f["author_name"], f["reading_time_min"], f["featured"],
            f["status"], f["seo_title"], f["meta_description"], f["focus_keyword"], f["canonical_url"],
            f["robots_index"], f["robots_follow"], f["og_title"], f["og_description"], f["og_image"], f["og_image_alt"],
            f["faq_json"], f["schema_type"], now, now, published_at,
        ),
    )
    post_id = cur.fetchone()[0]
    conn.commit()
    cms_seo.reset_cache()
    return get_post(conn, post_id)


def update_post(conn, post_id: int, body: dict[str, Any]) -> dict[str, Any]:
    cms_seo.ensure_seed(conn)
    existing = conn.execute("SELECT * FROM cms_posts WHERE id = ?", (post_id,)).fetchone()
    if not existing:
        raise ValueError("Post not found.")
    existing_d = dict(existing)
    f = _prepare_post_fields(body)
    if f["slug"] != existing_d["slug"]:
        if conn.execute("SELECT 1 FROM cms_posts WHERE slug = ? AND id != ?", (f["slug"], post_id)).fetchone():
            raise ValueError(f"Another post already uses slug '{f['slug']}'.")

    now = _now()
    published_at = _publish_time(body.get("published_at")) or existing_d.get("published_at")
    if f["status"] == "published" and not published_at:
        published_at = now
    # "Last updated" moves only when what readers see changes: not on publish toggles or SEO-field edits.
    content_changed = any(_reader_text(k, f[k]) != _reader_text(k, existing_d.get(k)) for k in CONTENT_FIELDS)
    content_updated_at = now if content_changed and existing_d.get("published_at") else existing_d.get("content_updated_at")

    conn.execute(
        """UPDATE cms_posts SET
               slug=?, post_type=?, category=?, tags_json=?, title=?, excerpt=?, content_html=?,
               cover_image=?, cover_image_alt=?, author_name=?, reading_time_min=?, featured=?,
               status=?, seo_title=?, meta_description=?, focus_keyword=?, canonical_url=?,
               robots_index=?, robots_follow=?, og_title=?, og_description=?, og_image=?, og_image_alt=?,
               faq_json=?, schema_type=?, updated_at=?, published_at=?, content_updated_at=?
           WHERE id = ?""",
        (
            f["slug"], f["post_type"], f["category"], f["tags_json"], f["title"], f["excerpt"], f["content_html"],
            f["cover_image"], f["cover_image_alt"], f["author_name"], f["reading_time_min"], f["featured"],
            f["status"], f["seo_title"], f["meta_description"], f["focus_keyword"], f["canonical_url"],
            f["robots_index"], f["robots_follow"], f["og_title"], f["og_description"], f["og_image"], f["og_image_alt"],
            f["faq_json"], f["schema_type"], now, published_at, content_updated_at, post_id,
        ),
    )

    slug_changed = None
    if existing_d["status"] == "published" and f["slug"] != existing_d["slug"]:
        old_path = f"/blog/{existing_d['slug']}"
        new_path = f"/blog/{f['slug']}"
        slug_changed = {"from": old_path, "to": new_path}
        if body.get("create_redirect_on_slug_change", True):
            cms_seo.upsert_redirect(conn, {
                "source_path": old_path,
                "destination_url": new_path,
                "status_code": 301,
                "enabled": True,
                "note": f"Auto-created when blog slug changed ({old_path} -> {new_path})",
            })

    conn.commit()
    cms_seo.reset_cache()
    out = get_post(conn, post_id)
    if slug_changed:
        out["slug_changed"] = slug_changed
    return out


def set_posts_status(conn, post_ids: list[int], status: str) -> int:
    """Publish or unpublish several posts without touching anything else. A post published for the first
    time gets "now" as its publish time; one that already has a (possibly scheduled) time keeps it."""
    status = str(status or "").strip().lower()
    if status not in ("draft", "published"):
        raise ValueError("Status must be draft or published.")
    ids = sorted({int(i) for i in post_ids})[:500]
    if not ids:
        return 0
    marks = ",".join("?" * len(ids))
    if status == "published":
        unchecked = conn.execute(
            f"""SELECT title FROM cms_posts WHERE id IN ({marks})
                  AND (content_html LIKE '%[VERIFY%' OR faq_json LIKE '%[VERIFY%')""", ids).fetchall()
        if unchecked:
            names = ", ".join(f'"{r["title"]}"' for r in unchecked[:3])
            raise ValueError(f"Not published: {names} still {'has' if len(unchecked) == 1 else 'have'} "
                             "[VERIFY: ...] notes from the AI draft. Check those facts and remove the notes first.")
    now = _now()
    cur = conn.execute(
        f"""UPDATE cms_posts
               SET status = ?, updated_at = ?,
                   published_at = CASE WHEN ? = 'published' AND (published_at IS NULL OR published_at = '')
                                       THEN ? ELSE published_at END
             WHERE id IN ({marks})""",
        (status, now, status, now, *ids),
    )
    conn.commit()
    cms_seo.reset_cache()
    return cur.rowcount or 0


def delete_post(conn, post_id: int) -> None:
    if not conn.execute("SELECT 1 FROM cms_posts WHERE id = ?", (post_id,)).fetchone():
        raise ValueError("Post not found.")
    conn.execute("DELETE FROM cms_posts WHERE id = ?", (post_id,))
    conn.commit()
    cms_seo.reset_cache()


# ------------------------------------------------------------------ Media (Postgres BYTEA)
def save_media(conn, filename: str, mime_type: str, data: bytes, alt_text: str = "") -> dict[str, Any]:
    mime = (mime_type or "").split(";", 1)[0].strip().lower()
    if mime not in ALLOWED_IMAGE_MIMES:
        raise ValueError("Unsupported image type. Use PNG, JPG, WebP, GIF, or SVG.")
    if not data:
        raise ValueError("Uploaded file is empty.")
    if len(data) > MAX_MEDIA_BYTES:
        raise ValueError("Image size must be at most 3 MB.")
    safe_base = re.sub(r"[^a-zA-Z0-9._-]+", "-", (filename or "image")).strip("-")[:80] or "image"
    if "." not in safe_base:
        safe_base += ALLOWED_IMAGE_MIMES[mime]
    now = _now()
    cur = conn.execute(
        """INSERT INTO cms_media (filename, mime_type, size_bytes, alt_text, data, created_at)
           VALUES (?,?,?,?,?,?) RETURNING id""",
        (safe_base, mime, len(data), str(alt_text or "").strip()[:200], data, now),
    )
    mid = cur.fetchone()[0]
    conn.commit()
    return {
        "id": mid,
        "filename": safe_base,
        "mime_type": mime,
        "size_bytes": len(data),
        "alt_text": str(alt_text or "").strip()[:200],
        "url": f"/api/public/media/{mid}/{safe_base}",
        "created_at": now,
    }


def list_media(conn, limit: int = 40) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT id, filename, mime_type, size_bytes, alt_text, created_at FROM cms_media ORDER BY id DESC LIMIT ?",
        (limit,),
    ).fetchall()
    return [
        {
            "id": r["id"],
            "filename": r["filename"],
            "mime_type": r["mime_type"],
            "size_bytes": r["size_bytes"],
            "alt_text": r["alt_text"],
            "url": f"/api/public/media/{r['id']}/{r['filename']}",
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def get_media_blob(conn, media_id: int) -> tuple[str, str, bytes] | None:
    row = conn.execute("SELECT filename, mime_type, data FROM cms_media WHERE id = ?", (media_id,)).fetchone()
    if not row:
        return None
    return row["filename"], row["mime_type"], bytes(row["data"])


def delete_media(conn, media_id: int) -> None:
    if not conn.execute("SELECT 1 FROM cms_media WHERE id = ?", (media_id,)).fetchone():
        raise ValueError("Media item not found.")
    conn.execute("DELETE FROM cms_media WHERE id = ?", (media_id,))
    conn.commit()


# ------------------------------------------------------------------ AI Topic & Master Prompt Studio
def _curated_fallback_topics(post_type: str, audience: str, seed_topic: str) -> list[dict[str, Any]]:
    base_kw = (seed_topic or ("hiring news India" if post_type == "news" else "ATS resume India")).strip()
    aud = (audience or "Indian job seekers & freshers").strip()
    if post_type == "news":
        return [
            {
                "title": f"{base_kw}: Latest Hiring Updates, Eligibility & How to Prepare (2026)",
                "slug": sanitize_post_slug(f"{base_kw}-latest-hiring-updates-2026"),
                "post_type": "news",
                "category": "Hiring News",
                "focus_keyword": f"{base_kw} hiring update",
                "secondary_keywords": [f"{base_kw} apply link", "fresher hiring India 2026", "ATS resume checklist"],
                "angle": f"Timely breakdown for {aud} covering hiring status, skills required, and application prep steps.",
                "search_intent": "News / Timely Action",
            },
            {
                "title": "Indian Tech Hiring Trends Q4 2026: Which Skills Are Actually Getting Shortlisted",
                "slug": "indian-tech-hiring-trends-q4-2026",
                "post_type": "news",
                "category": "Market Trends",
                "focus_keyword": "India tech hiring trends 2026",
                "secondary_keywords": ["in-demand skills India", "Bengaluru hiring report", "fresher job market"],
                "angle": "Data-backed look at recruiter demand and how candidates should adapt resumes immediately.",
                "search_intent": "Market Intelligence",
            },
            {
                "title": "New ATS Screening Changes on Workday & Greenhouse: What Candidates Need to Know",
                "slug": "ats-screening-changes-workday-greenhouse-2026",
                "post_type": "news",
                "category": "Product Updates",
                "focus_keyword": "ATS screening changes 2026",
                "secondary_keywords": ["Workday resume parsing", "Greenhouse hiring tips", "beat ATS filters"],
                "angle": "Actionable update explaining parsing rules and avoiding auto-rejection traps.",
                "search_intent": "Informational + Tool Conversion",
            },
        ]
    return [
        {
            "title": f"{base_kw}: Complete Step-by-Step Guide & Real Examples for 2026",
            "slug": sanitize_post_slug(f"{base_kw}-complete-guide-2026"),
            "post_type": "blog",
            "category": "Career Guides",
            "focus_keyword": base_kw.lower()[:60],
            "secondary_keywords": ["ATS resume score", "job search India", "recruiter outreach"],
            "angle": f"Practical, step-by-step playbook designed for {aud} with before/after examples and checklists.",
            "search_intent": "High-Intent How-To",
        },
        {
            "title": "ATS Resume Format in India (2026): 7 Mistakes That Silently Reject Good Candidates",
            "slug": "ats-resume-format-india-mistakes-2026",
            "post_type": "blog",
            "category": "Resume Tips",
            "focus_keyword": "ATS resume format India",
            "secondary_keywords": ["ATS friendly resume", "resume keywords", "free resume score check"],
            "angle": "Exposes two-column PDF parsing failures, missing action verbs, and shows how to fix them in 5 minutes.",
            "search_intent": "Tool Conversion (Resume Builder / Score)",
        },
        {
            "title": "How to Email Indian Recruiters & Hiring Managers on LinkedIn (With Copy-Paste Templates)",
            "slug": "how-to-email-recruiters-linkedin-templates-india",
            "post_type": "blog",
            "category": "Career Guides",
            "focus_keyword": "cold email recruiter template India",
            "secondary_keywords": ["LinkedIn referral message", "alumni outreach", "follow up email HR"],
            "angle": "Actionable short outreach scripts for cold emails, referrals, and post-application follow-ups.",
            "search_intent": "Informational + Outreach",
        },
        {
            "title": "Fresher Software Engineer Resume Checklist: Projects, Skills & Quantified Bullets",
            "slug": "fresher-software-engineer-resume-checklist",
            "post_type": "blog",
            "category": "Resume Tips",
            "focus_keyword": "fresher software engineer resume",
            "secondary_keywords": ["campus placement resume", "off campus job search", "STAR bullets"],
            "angle": "Shows freshers with zero experience how to turn academic/personal projects into interview calls.",
            "search_intent": "Freshers Evergreen Guide",
        },
    ]


def build_master_writing_prompt(payload: dict[str, Any], global_seo: dict[str, Any]) -> str:
    topic = str(payload.get("title") or payload.get("topic") or "").strip()
    if not topic:
        raise ValueError("Topic title is required to generate a writing prompt.")
    post_type = str(payload.get("post_type") or "blog").strip().lower()
    category = str(payload.get("category") or ("Hiring News" if post_type == "news" else "Career Guides")).strip()
    focus_kw = str(payload.get("focus_keyword") or topic).strip()
    secondary = payload.get("secondary_keywords") or []
    if isinstance(secondary, str):
        secondary = [s.strip() for s in secondary.split(",") if s.strip()]
    audience = str(payload.get("audience") or "Job seekers and freshers in India").strip()
    tone = str(payload.get("tone") or "Clear, practical, human, zero-fluff editorial").strip()
    word_target = int(payload.get("target_words") or (900 if post_type == "news" else 1400))
    base_url = global_seo.get("resolved_base_url") or "https://applyalter.in"
    brand = global_seo.get("brand_name") or "ApplyAlter"

    sec_line = ", ".join(secondary) if secondary else "ATS resume score, tailored resume, recruiter outreach"
    content_label = "Latest Hiring News / Update" if post_type == "news" else "Evergreen In-Depth Blog Guide"

    return f"""Act as a senior Indian career strategist, technical recruiter, and SEO content writer.
Write a comprehensive, engaging, and 100% original {content_label} for **{brand}** ({base_url}).

---
### TARGET BRIEF
- **Article Title:** {topic}
- **Category:** {category}
- **Target Audience:** {audience}
- **Primary Focus Keyword:** `{focus_kw}`
- **Secondary / LSI Keywords (weave naturally):** {sec_line}
- **Tone & Style:** {tone} (write like a helpful human mentor, avoid generic AI clichés like "In today's fast-paced digital world" or "delve into")
- **Target Length:** ~{word_target} words

---
### STRICT STRUCTURE & SEO REQUIREMENTS
1. **No H1 inside the body:** Start with a sharp 2-paragraph hook containing `{focus_kw}` in the first 100 words. Use `##` (H2) for main sections and `###` (H3) for sub-sections.
2. **India Job Market Relevance:** Use realistic Indian hiring examples (Naukri, LinkedIn, Greenhouse, Workday, off-campus drives, notice periods, CTC/LPA context where relevant).
3. **Comparison / Summary Table:** Include at least ONE clean Markdown comparison or checklist table (helps win Google Featured Snippets).
4. **Actionable Visual Placeholders:** Mark 2–3 places with exact suggestions so I can insert media inside the editor:
   - `[IMAGE IDEA: clear description + recommended SEO alt text]`
   - `[VIDEO IDEA: optional YouTube topic or short walkthrough clip to embed]`
5. **Natural Internal Links:** Include 2 natural, helpful contextual links using exact relative URLs:
   - `[Free ATS Resume Builder](/resume-builder)`
   - `[Free Resume Score Check](/resume-score)`
   - (and optionally `[ApplyAlter](/)` once where appropriate)
6. **FAQ Section (Google Rich Results):** End with an `## Frequently Asked Questions` section containing **4 concise Q&As** targeting real search queries.

---
### OUTPUT FORMAT AT THE TOP (FOR MY CMS SEO FIELDS)
Before the article body, output this exact block so I can paste it cleanly:
- **SEO Title (max 60 chars):** ...
- **Meta Description (130–155 chars):** ...
- **URL Slug:** ...
- **Short Excerpt (1–2 sentences):** ...

Then write the full formatted article in clean Markdown (ready to copy-paste directly into Tiptap)."""


def ai_generate_topics(conn, body: dict[str, Any]) -> dict[str, Any]:
    cms_seo.ensure_seed(conn)
    global_seo = cms_seo.get_global_seo(conn)
    post_type = str(body.get("post_type") or "blog").strip().lower()
    if post_type not in POST_TYPES:
        post_type = "blog"
    audience = str(body.get("audience") or "Job seekers & freshers in India").strip()
    seed_topic = str(body.get("seed_topic") or "").strip()
    count = min(max(int(body.get("count") or 6), 3), 10)

    schema = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "topics": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "title": {"type": "string"},
                        "slug": {"type": "string"},
                        "post_type": {"type": "string"},
                        "category": {"type": "string"},
                        "focus_keyword": {"type": "string"},
                        "secondary_keywords": {"type": "array", "items": {"type": "string"}},
                        "angle": {"type": "string"},
                        "search_intent": {"type": "string"},
                    },
                    "required": [
                        "title",
                        "slug",
                        "post_type",
                        "category",
                        "focus_keyword",
                        "secondary_keywords",
                        "angle",
                        "search_intent",
                    ],
                },
            }
        },
        "required": ["topics"],
    }

    system = (
        "You are an SEO strategist for ApplyAlter, an Indian AI-powered job assistant (job matching, ATS resume builder, resume scoring, "
        "and Chrome extension autofill). Propose high-intent, non-clickbait SEO blog/news topics."
    )
    user = (
        f"Generate {count} distinct {post_type.upper()} content ideas.\n"
        f"Target audience: {audience}\n"
        f"Seed topic / focus area: {seed_topic or 'ATS resumes, Indian fresher & lateral job search, hiring trends, interview prep'}\n"
        f"Allowed categories: {', '.join(DEFAULT_CATEGORIES)}.\n"
        f"For each item set post_type='{post_type}', a clean lowercase hyphenated URL slug (no leading slash), "
        f"realistic primary focus_keyword with real Indian search demand, 3-5 secondary_keywords, and a concise angle."
    )

    try:
        from . import blog_ai  # late import: blog_ai imports this module

        client, model = blog_ai.llm(conn)  # the blog always uses Gemini
        res = client.ask(
            model=model,
            system=system,
            user=user,
            effort="low",
            max_tokens=3000,
            schema=schema,
        )
        topics = res.get("topics") if isinstance(res, dict) else []
        cleaned = []
        for t in topics or []:
            try:
                t["slug"] = sanitize_post_slug(t.get("slug") or t.get("title") or "")
            except ValueError:
                t["slug"] = "career-guide"
            t["post_type"] = post_type
            cleaned.append(t)
        return {"source": "ai", "provider": "gemini", "topics": cleaned}
    except LLMError as e:
        return {
            "source": "curated_template",
            "note": str(e),
            "topics": _curated_fallback_topics(post_type, audience, seed_topic)[:count],
        }


def extract_seo_from_content(html_or_text: str, title: str = "", post_type: str = "blog") -> dict[str, Any]:
    """Deterministically extract reading time, excerpt, SEO suggestions, and FAQ Q&As from pasted article HTML."""
    plain = _strip_html(html_or_text)
    words = len(plain.split())
    reading_time = max(1, math.ceil(words / 200))

    # Extract first <h1|h2> if title empty
    detected_title = title.strip()
    if not detected_title:
        m = re.search(r"<h[12][^>]*>(.*?)</h[12]>", html_or_text or "", flags=re.IGNORECASE | re.DOTALL)
        if m:
            detected_title = _strip_html(m.group(1))[:180]

    # First meaningful paragraph as excerpt/meta candidate
    paras = [
        _strip_html(p)
        for p in re.findall(r"<p[^>]*>(.*?)</p>", html_or_text or "", flags=re.IGNORECASE | re.DOTALL)
    ]
    paras = [p for p in paras if len(p) > 40]
    first_para = paras[0] if paras else plain

    excerpt = first_para[:237] + "..." if len(first_para) > 240 else first_para
    meta_desc = first_para[:152] + "..." if len(first_para) > 155 else first_para
    seo_title = detected_title[:57] + "..." if len(detected_title) > 60 else detected_title

    # Detect FAQ Q&As (H3 questions followed by paragraph answers inside FAQ section or ending with '?')
    faqs: list[dict[str, str]] = []
    for q_html, a_html in re.findall(
        r"<h[34][^>]*>(.*?\?)</h[34]>\s*<p[^>]*>(.*?)</p>",
        html_or_text or "",
        flags=re.IGNORECASE | re.DOTALL,
    ):
        q_txt = _strip_html(q_html)
        a_txt = _strip_html(a_html)
        if len(q_txt) > 8 and len(a_txt) > 15:
            faqs.append({"question": q_txt[:280], "answer": a_txt[:900]})

    slug_suggestion = ""
    if detected_title:
        try:
            slug_suggestion = sanitize_post_slug(detected_title)
        except ValueError:
            pass

    return {
        "title": detected_title,
        "slug": slug_suggestion,
        "excerpt": excerpt,
        "seo_title": seo_title,
        "meta_description": meta_desc,
        "reading_time_min": reading_time,
        "word_count": words,
        "faqs": faqs[:10],
        "schema_type": "NewsArticle" if post_type == "news" else "BlogPosting",
    }
