"""Blog drafts written by Gemini (Admin -> Blog). The blog uses Gemini only, whatever the site's AI provider is.

A draft is never published by itself: it is saved as a draft for the admin to read, check and publish. The
model gets what only ApplyAlter has (the free tool pages to link, and for a role the skills recent Indian job posts
ask for, from the job-market snapshot) and must not invent numbers: anything it can't back up is written as
[VERIFY: ...] in the text, and a post containing such a marker can't be published (cms_blog).
"""
from __future__ import annotations

import re
from html import escape
from html.parser import HTMLParser
from typing import Any

from . import cms_seo, gemini, platform_settings, providers, seo_jobs
from .llm import LLMError

VERIFY_MARK = "[VERIFY"
NO_KEY_MSG = "Add a Gemini API key under Admin -> AI & Job sources to write blog drafts with AI."

# Pages the draft may link to, with when each one fits.
TOOL_LINKS = (
    ("/resume-builder", "Free ATS resume builder", "making or fixing a resume"),
    ("/ats-resume-checker", "ATS resume checker", "ATS, resume format, resume score out of 100"),
    ("/resume-keyword-checker", "Resume keyword checker", "matching a resume to a job description, keywords"),
    ("/resume-score", "Free resume score", "how a resume compares with recent job posts for a role"),
    ("/fake-job-checker", "Fake job checker", "job scams, fake offers, registration fees, WhatsApp jobs"),
    ("/linkedin-profile-checker", "LinkedIn profile checker", "LinkedIn profile, headline, About section"),
    ("/naukri-profile-checker", "Naukri profile checker", "Naukri profile, resume headline, key skills, recruiter calls"),
    ("/resume-bullet-checker", "Resume bullet point checker", "writing resume bullets, action verbs, results, examples"),
    ("/resume-length-checker", "Resume length checker", "1 page or 2, resume length, cutting a resume down"),
    ("/fresher-resume-checker", "Fresher resume checker", "freshers, first job, students, projects, internships"),
    ("/resume-keywords", "Resume keywords by role", "which skills employers ask for in a role, keywords to add"),
    ("/jobs-in", "Jobs by city and role", "openings, which cities hire, skills employers ask for"),
    ("/naukri-auto-apply", "Naukri auto apply, the safe way", "Naukri auto apply bots, applying faster on Naukri"),
    ("/linkedin-easy-apply-autofill", "LinkedIn Easy Apply autofill", "LinkedIn Easy Apply, autofill extensions, LinkedIn bots"),
    ("/best-ai-job-search-tools-india", "Best AI-powered job search tools for India", "choosing a job search tool, AI job tools, alternatives"),
)


def llm(conn) -> tuple[gemini.Gemini, str]:
    """The Gemini client and writing model for the blog. Raises LLMError when there is no key or model."""
    key = platform_settings.keys(conn).get("gemini_key")
    if not key:
        raise LLMError(NO_KEY_MSG)
    model = platform_settings.settings(conn).get("gemini_writing_model") or ""
    if not model:
        model = gemini.pick_model(providers.gemini_models(key), "writing") or ""
    if not model:
        raise LLMError("No Gemini text model is available for this key.")
    return gemini.Gemini(key), model


# ------------------------------------------------------------------ what we know that the model doesn't
def market_facts(conn, text: str) -> dict[str, Any] | None:
    """For a topic about a role: that role's most asked-for skills across India (with the sample behind them)."""
    slugs = seo_jobs.roles_of(text)
    if not slugs:
        return None
    try:
        pages = seo_jobs.snapshot(conn)["pages"]
    except Exception:  # job data is a bonus: a draft never fails because of it
        return None
    for slug in slugs:
        page = pages.get(("india", slug))
        if page and page["skills"]:
            return {"role": page["role"]["name"], "sample": page["skills_sample"], "openings": page["openings"],
                    "window_days": seo_jobs.WINDOW_DAYS, "skills": page["skills"][:10],
                    "url": f"/jobs-in/india/{slug}" if page["indexable"] else ""}
    return None


# ------------------------------------------------------------------ HTML the editor accepts, nothing else
ALLOWED = {"h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "b", "i", "a", "blockquote", "table", "thead",
           "tbody", "tr", "th", "td", "br", "code"}
VOID = {"br"}


class _Clean(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.skip = 0  # inside <script>/<style>

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "iframe", "object"):
            self.skip += 1
            return
        if self.skip or tag not in ALLOWED:
            return
        if tag == "a":
            href = dict(attrs).get("href") or ""
            ok = href.startswith("/") and not href.startswith("//") or re.match(r"^https://[\w.-]+(/|$)", href)
            self.out.append(f'<a href="{escape(href)}">' if ok else "<a>")
        else:
            self.out.append(f"<{tag}>")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "iframe", "object"):
            self.skip = max(0, self.skip - 1)
            return
        if not self.skip and tag in ALLOWED and tag not in VOID:
            self.out.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(escape(data, quote=False))


def clean_html(html: str) -> str:
    """Only plain article tags; links only to our own pages or https; no attributes, scripts or styles."""
    p = _Clean()
    p.feed(html or "")
    p.close()
    out = "".join(p.out)
    return re.sub(r"<a>(.*?)</a>", r"\1", out, flags=re.S)  # a link we refused keeps its text


# ------------------------------------------------------------------ the draft
SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "slug": {"type": "string"},
        "excerpt": {"type": "string"},
        "seo_title": {"type": "string"},
        "meta_description": {"type": "string"},
        "focus_keyword": {"type": "string"},
        "content_html": {"type": "string"},
        "faqs": {"type": "array", "items": {"type": "object", "properties": {"question": {"type": "string"},
                                                                          "answer": {"type": "string"}},
                                            "required": ["question", "answer"]}},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "slug", "excerpt", "seo_title", "meta_description", "focus_keyword", "content_html", "faqs"],
}

SYSTEM = (
    "You write for the ApplyAlter blog: practical career guides for job seekers in India. Write like an experienced "
    "Indian recruiter mentoring someone: specific, plain English, short paragraphs, real examples. No filler or AI "
    "cliches (\"in today's fast-paced world\", \"delve\", \"unlock\", \"game-changer\", \"navigate the landscape\").\n"
    "FACTS: never invent statistics, salaries, survey results, company names, dates, laws or quotes. Use only the "
    "numbers given in the brief. If a point needs a fact you don't have, write it as [VERIFY: what to check] so the "
    "editor checks it before publishing. Don't claim things about ApplyAlter beyond what the brief says."
)


def _brief(body: dict[str, Any], g: dict[str, Any], market: dict[str, Any] | None) -> str:
    title = str(body.get("title") or "").strip()
    post_type = "news" if str(body.get("post_type") or "") == "news" else "blog"
    focus = str(body.get("focus_keyword") or title).strip()
    secondary = body.get("secondary_keywords") or []
    if isinstance(secondary, str):
        secondary = [s.strip() for s in secondary.split(",") if s.strip()]
    words = min(max(int(body.get("target_words") or (900 if post_type == "news" else 1400)), 500), 2500)
    lines = [
        f"Write a {'news update' if post_type == 'news' else 'evergreen guide'} titled: {title}",
        f"Primary keyword: {focus}" + (f". Also cover naturally: {', '.join(map(str, secondary[:6]))}" if secondary else ""),
        f"Audience: {str(body.get('audience') or 'job seekers and freshers in India').strip()}",
        f"Angle: {str(body.get('angle') or '').strip()}" if body.get("angle") else "",
        f"Editor's notes (follow them): {str(body.get('notes') or '').strip()[:2000]}" if body.get("notes") else "",
        f"Length: about {words} words.",
        "",
        "Structure: content_html is the article body in HTML using only <h2>, <h3>, <p>, <ul>, <ol>, <li>, <strong>, "
        "<em>, <a href>, <blockquote>, <table>. No <h1> (the title is shown separately). Open with 2 short paragraphs "
        "that use the primary keyword in the first 100 words and say what the reader will get. Use at least one "
        "checklist or comparison table where it helps. Put the FAQ in the faqs field (4 real questions people "
        "search, answers of 2-3 sentences), not in content_html.",
        "",
        f"Internal links: link 2-3 of these pages where they genuinely help the reader (relative URLs, as written). "
        f"{g.get('brand_name') or 'ApplyAlter'}'s free tools:",
        *[f"- {url}: {name} (fits: {fits})" for url, name, fits in TOOL_LINKS],
    ]
    if market:
        skills = ", ".join(f"{s['skill']} {s['pct']}%" for s in market["skills"])
        lines += [
            "",
            f"ApplyAlter job data you may quote (the only numbers you may use): of {market['sample']} recent "
            f"{market['role']} job posts in India with full descriptions (last {market['window_days']} days), "
            f"the share asking for each skill: {skills}. Say it is from ApplyAlter's job data for the last "
            f"{market['window_days']} days."
            + (f" Link the live page {market['url']} once." if market["url"] else ""),
        ]
    lines += ["", "Also return: a URL slug (lowercase, hyphens), an excerpt (1-2 sentences), an SEO title (max 60 "
              "characters), a meta description (130-155 characters), the focus keyword and 3-5 tags."]
    return "\n".join(line for line in lines if line is not None)


def write_draft(conn, body: dict[str, Any]) -> dict[str, Any]:
    """Ask Gemini for a full post and save it as a draft. Returns {post, verify, market}. Raises LLMError/ValueError."""
    from . import cms_blog  # late import: cms_blog uses llm() from here

    title = str(body.get("title") or "").strip()
    if len(title) < 8:
        raise ValueError("Give the post a title or topic first (at least a few words).")
    cms_seo.ensure_seed(conn)
    g = cms_seo.get_global_seo(conn)
    market = market_facts(conn, f"{title} {body.get('focus_keyword') or ''}")
    client, model = llm(conn)
    res = client.ask(model=model, system=SYSTEM, user=_brief(body, g, market), max_tokens=16000, schema=SCHEMA)
    if not isinstance(res, dict) or not str(res.get("content_html") or "").strip():
        raise LLMError("The AI returned an empty draft. Please try again.")

    content = clean_html(str(res["content_html"]))
    author = cms_blog.resolve_author(None, g)
    post_type = "news" if str(body.get("post_type") or "") == "news" else "blog"
    fields = {
        "title": str(res.get("title") or title).strip(),
        "slug": str(res.get("slug") or body.get("slug") or title),
        "post_type": post_type,
        "category": str(body.get("category") or "").strip() or None,
        "tags": [str(t) for t in (res.get("tags") or [])][:5],
        "excerpt": str(res.get("excerpt") or "").strip(),
        "content_html": content,
        "author_name": author["name"] if author else "",
        "status": "draft",
        "seo_title": str(res.get("seo_title") or "").strip(),
        "meta_description": str(res.get("meta_description") or "").strip(),
        "focus_keyword": str(res.get("focus_keyword") or body.get("focus_keyword") or "").strip(),
        "faqs": [{"question": str(f.get("question") or ""), "answer": str(f.get("answer") or "")}
                 for f in (res.get("faqs") or []) if isinstance(f, dict)],
    }
    slug = cms_blog.sanitize_post_slug(fields["slug"])
    for n in range(2, 20):  # a draft never fails on a slug clash: the editor can rename it
        if not conn.execute("SELECT 1 FROM cms_posts WHERE slug = ?", (slug,)).fetchone():
            break
        slug = f"{cms_blog.sanitize_post_slug(fields['slug'])}-{n}"
    fields["slug"] = slug
    post = cms_blog.create_post(conn, fields)
    verify = re.findall(r"\[VERIFY:?\s*([^\]]*)\]", content + " " + " ".join(f["answer"] for f in fields["faqs"]))
    return {"post": post, "verify": verify, "market": market, "model": model}
