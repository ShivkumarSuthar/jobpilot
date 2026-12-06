"""Opt-in public talent page (/talent/<slug>): a proof-of-work page a candidate can share with recruiters.

Private by default. Nothing is public until the user turns "published" on; search engines may list it only when
"listed" is on too (otherwise the page says noindex and stays out of the sitemap). Facts come from the user:
role, experience, city and notice from Settings / the Apply profile, skills that the resume shows, project
cards they write (checked against the resume and their GitHub, so a card can't claim a tool or number neither
shows), and public GitHub repos, only for a GitHub account their resume links to. Recruiters reach the user
through a relayed form: the user's email is never on the page.
"""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timedelta

import requests

from . import apply, db
from .profile_audit import _numbers, _years, _years_label, key_skills, unsupported
from .social import _achievements, _role

log = logging.getLogger(__name__)

SLUG_RX = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$")
RESERVED = {"admin", "api", "login", "signup", "talent", "applyalter", "support", "help", "about", "new", "edit", "me"}
GH_USER_RX = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")
GH_TTL = timedelta(hours=24)
GH_MIN_RESYNC = timedelta(minutes=10)
MAX_PROJECTS, MAX_SKILLS, MAX_REPOS = 4, 15, 6
ABOUT_MAX, PROJECT_TITLE_MAX, PROJECT_TEXT_MAX = 600, 80, 400


class TalentError(ValueError):
    """Shown to the user as is (400)."""


def _now() -> datetime:
    return datetime.now()


def _row(conn, uid: int):
    return conn.execute("SELECT * FROM talent_pages WHERE user_id = ?", (uid,)).fetchone()


def _data(row) -> dict:
    try:
        return json.loads(row["data"] or "{}") if row else {}
    except ValueError:
        return {}


def default_slug(conn, name: str, uid: int) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:30] or "talent"
    base = base if len(base) >= 3 else f"{base}-dev"
    for cand in (base, f"{base}-{uid}"):
        if cand not in RESERVED and not conn.execute("SELECT 1 FROM talent_pages WHERE slug = ?", (cand,)).fetchone():
            return cand
    return f"talent-{uid}"


# ------------------------------------------------------------------ GitHub (public repos, cached)
def github_in_resume(resume: str) -> str | None:
    """The GitHub username the resume links to (github.com/<user>), if any."""
    m = re.search(r"github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)(?![A-Za-z0-9-])", resume or "", re.I)
    return m.group(1) if m and m.group(1).lower() not in {"orgs", "features", "topics", "about"} else None


def owns_github(resume: str, username: str) -> bool:
    found = github_in_resume(resume)
    return bool(found and username and found.lower() == username.lower())


def parse_repos(payload) -> list[dict]:
    """Own (not forked, not archived) public repos, best first: stars, then most recently pushed."""
    if not isinstance(payload, list):
        return []
    repos = []
    for r in payload:
        if not isinstance(r, dict) or r.get("fork") or r.get("archived") or r.get("private"):
            continue
        home = r.get("homepage") or ""
        repos.append({
            "name": str(r.get("name") or "")[:100],
            "description": str(r.get("description") or "")[:300],
            "language": str(r.get("language") or "")[:40],
            "stars": int(r.get("stargazers_count") or 0),
            "url": str(r.get("html_url") or ""),
            "homepage": home if re.match(r"^https?://", home) else "",
            "pushed_at": str(r.get("pushed_at") or ""),
        })
    repos.sort(key=lambda x: (x["stars"], x["pushed_at"]), reverse=True)
    return [x for x in repos if x["url"].startswith("https://github.com/")][:MAX_REPOS]


def _fetch_github(username: str) -> list[dict]:
    r = requests.get(f"https://api.github.com/users/{username}/repos",
                     params={"per_page": 100, "sort": "pushed", "type": "owner"},
                     headers={"Accept": "application/vnd.github+json", "User-Agent": "ApplyAlter"}, timeout=10)
    if r.status_code == 404:
        raise TalentError("GitHub doesn't know that username.")
    if r.status_code in (403, 429):
        raise TalentError("GitHub is busy right now. Try again in an hour.")
    r.raise_for_status()
    return parse_repos(r.json())


def github_repos(conn, username: str, *, refresh: bool = False, fetch=_fetch_github) -> tuple[list[dict], str | None]:
    """Repos from the shared cache (24 h), fetched when stale or when refresh is asked (at most every 10 min)."""
    key = username.lower()
    row = conn.execute("SELECT data, fetched_at FROM github_cache WHERE username = ?", (key,)).fetchone()
    age = _now() - datetime.fromisoformat(row["fetched_at"]) if row else None
    if row and age < GH_TTL and (not refresh or age < GH_MIN_RESYNC):
        return json.loads(row["data"] or "[]"), row["fetched_at"]
    repos = fetch(username)
    at = _now().isoformat(timespec="seconds")
    conn.execute("INSERT INTO github_cache (username, data, fetched_at) VALUES (?, ?, ?) "
                 "ON CONFLICT(username) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at",
                 (key, json.dumps(repos), at))
    conn.commit()
    return repos, at


def _cached_repos(conn, username: str) -> list[dict]:
    if not username:
        return []
    row = conn.execute("SELECT data FROM github_cache WHERE username = ?", (username.lower(),)).fetchone()
    return json.loads(row["data"] or "[]") if row else []


# ------------------------------------------------------------------ what the page shows
def _facts(conn, uid: int, cfg: dict, resume: str) -> dict:
    """Everything the page may show that comes from the user's own settings and resume."""
    prof = apply.get(conn, uid)
    s = cfg.get("search") or {}
    open_to = [c for c in s.get("locations") or [] if c.strip()][:3]
    if s.get("remote_ok"):
        open_to.append("Remote")
    notice = prof.get("notice_period_days")
    try:
        notice_label = ("Immediate joiner" if int(notice) == 0 else f"{int(notice)} days notice") if notice != "" else ""
    except (TypeError, ValueError):
        notice_label = ""
    user = db.user_by_id(conn, uid)
    name = " ".join(x for x in (prof.get("first_name"), prof.get("last_name")) if x) or (user["name"] if user else "")
    return {"name": name.strip() or "Candidate", "role": _role(cfg, resume) if resume else "",
            "experience": _years_label(_years(cfg, resume)), "city": (prof.get("city") or "").strip(),
            "open_to": open_to, "notice": notice_label}


def resume_skills(cfg: dict, resume: str) -> list[str]:
    return [k["as_written"] for k in key_skills(cfg, resume, [])]


def _evidence(resume: str, repos: list[dict]) -> str:
    """What a project card may draw on: the resume and the user's own GitHub repos."""
    gh = "\n".join(f"{r['name']} {r['description']} {r['language']}" for r in repos)
    return f"{resume}\n{gh}"


def clean_settings(conn, uid: int, cfg: dict, resume: str, body: dict) -> dict:
    """Validate what the user saves. Raises TalentError with a message for the user."""
    slug = (body.get("slug") or "").strip().lower()
    if not SLUG_RX.match(slug) or slug in RESERVED:
        raise TalentError("Page address: 3-40 lowercase letters, numbers or hyphens.")
    taken = conn.execute("SELECT user_id FROM talent_pages WHERE slug = ?", (slug,)).fetchone()
    if taken and taken["user_id"] != uid:
        raise TalentError("That page address is taken. Try another.")

    gh = (body.get("github") or "").strip().lstrip("@")
    if gh and not GH_USER_RX.match(gh):
        raise TalentError("That isn't a valid GitHub username.")
    if gh and not owns_github(resume, gh):
        raise TalentError(f"Add your GitHub link (github.com/{gh}) to your resume first: only a GitHub account your "
                          "resume links to can be shown as your proof of work.")
    repos = _cached_repos(conn, gh)
    evidence = _evidence(resume, repos)
    allowed_numbers = _numbers(_years_label(_years(cfg, resume)))  # "4 years of experience" is a stated fact

    have = {s.lower(): s for s in resume_skills(cfg, resume)}
    skills = []
    for s in body.get("skills") or []:
        k = str(s).strip().lower()
        if k in have and have[k] not in skills:
            skills.append(have[k])
    about = re.sub(r"[ \t]+", " ", str(body.get("about") or "")).strip()[:ABOUT_MAX]
    bad = unsupported(about, evidence, allowed_numbers)
    if bad:
        raise TalentError(f"About mentions things your resume doesn't: {', '.join(bad[:5])}. Add them to your "
                          "resume first, or take them out.")
    projects = []
    for p in (body.get("projects") or [])[:MAX_PROJECTS]:
        title = str(p.get("title") or "").strip()[:PROJECT_TITLE_MAX]
        text = str(p.get("text") or "").strip()[:PROJECT_TEXT_MAX]
        link = str(p.get("link") or "").strip()[:300]
        if not title and not text:
            continue
        if link and not re.match(r"^https://[^\s<>\"]+$", link):
            raise TalentError(f'Project "{title or "untitled"}": the link must start with https://')
        bad = unsupported(f"{title}\n{text}", evidence, allowed_numbers)
        if bad:
            raise TalentError(f'Project "{title or "untitled"}" mentions things your resume and GitHub don\'t show: '
                              f"{', '.join(bad[:5])}. Add them to your resume first, or take them out.")
        projects.append({"title": title, "text": text, "link": link})
    return {"slug": slug, "published": bool(body.get("published")), "listed": bool(body.get("listed")),
            "data": {"about": about, "skills": skills[:MAX_SKILLS], "projects": projects, "github": gh}}


def save(conn, uid: int, cfg: dict, resume: str, body: dict) -> None:
    c = clean_settings(conn, uid, cfg, resume, body)
    listed = c["published"] and c["listed"]
    conn.execute(
        "INSERT INTO talent_pages (user_id, slug, published, listed, data, views, updated_at) VALUES (?,?,?,?,?,0,?) "
        "ON CONFLICT(user_id) DO UPDATE SET slug = excluded.slug, published = excluded.published, "
        "listed = excluded.listed, data = excluded.data, updated_at = excluded.updated_at",
        (uid, c["slug"], int(c["published"]), int(listed), json.dumps(c["data"]), _now().isoformat(timespec="seconds")))
    conn.commit()


def page(conn, uid: int, row, cfg: dict, resume: str) -> dict:
    """The page as visitors see it (also the owner's preview)."""
    d = _data(row)
    gh = d.get("github") or ""
    return {**_facts(conn, uid, cfg, resume), "slug": row["slug"] if row else "", "about": d.get("about") or "",
            "skills": d.get("skills") or [], "projects": d.get("projects") or [],
            "github": {"username": gh, "repos": _cached_repos(conn, gh)} if gh else None,
            "listed": bool(row["listed"]) if row else False, "updated_at": row["updated_at"] if row else None}


def owner_view(conn, uid: int, cfg: dict, resume: str) -> dict:
    row = _row(conn, uid)
    d = _data(row)
    user = db.user_by_id(conn, uid)
    gh_row = conn.execute("SELECT fetched_at FROM github_cache WHERE username = ?",
                          ((d.get("github") or "").lower(),)).fetchone() if d.get("github") else None
    return {
        "settings": {"slug": row["slug"] if row else default_slug(conn, user["name"] if user else "", uid),
                     "published": bool(row["published"]) if row else False,
                     "listed": bool(row["listed"]) if row else False,
                     "about": d.get("about") or "", "skills": d.get("skills") or [],
                     "projects": d.get("projects") or [], "github": d.get("github") or ""},
        "preview": page(conn, uid, row, cfg, resume),
        "views": row["views"] if row else 0,
        "github_synced_at": gh_row["fetched_at"] if gh_row else None,
        "suggest": {"skills": resume_skills(cfg, resume), "achievements": _achievements(resume, 4),
                    "github": github_in_resume(resume) or ""},
    }


def public(conn, slug: str, count: bool = False) -> dict | None:
    """The published page for this address, or None (unknown, unpublished, or the account is disabled)."""
    row = conn.execute("SELECT * FROM talent_pages WHERE slug = ? AND published = 1", ((slug or "").lower(),)).fetchone()
    if not row:
        return None
    user = db.user_by_id(conn, row["user_id"])
    if not user or user["disabled"]:
        return None
    from . import account
    ctx = account.context(conn, row["user_id"])
    if count:
        conn.execute("UPDATE talent_pages SET views = views + 1 WHERE user_id = ?", (row["user_id"],))
        conn.commit()
    return page(conn, row["user_id"], row, ctx.cfg, ctx.resume)


def owner_of(conn, slug: str):
    """(user_id, email, name) of a published page's owner, for the contact relay."""
    row = conn.execute("SELECT user_id FROM talent_pages WHERE slug = ? AND published = 1", ((slug or "").lower(),)).fetchone()
    user = db.user_by_id(conn, row["user_id"]) if row else None
    return (user["id"], user["email"], user["name"]) if user and not user["disabled"] else None


def sitemap_entries(conn, base: str) -> list[dict]:
    rows = conn.execute("SELECT slug, updated_at FROM talent_pages WHERE published = 1 AND listed = 1").fetchall()
    return [{"url": f"{base}/talent/{r['slug']}", "lastModified": r["updated_at"], "changeFrequency": "weekly",
             "priority": 0.5, "slug": f"/talent/{r['slug']}", "title": r["slug"]} for r in rows]

