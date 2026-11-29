"""Recruiters and hiring managers at a company, from Google search results (via the Serper.dev API).

LinkedIn itself is never fetched or scraped. We run a Google search such as
    site:linkedin.com/in "Stripe" (recruiter OR "talent acquisition")
and read the public result titles ("Priya Sharma - Technical Recruiter - Stripe | LinkedIn").
That gives name + headline + profile link; no emails.

Results are cached per company in the shared database (PEOPLE_TTL_DAYS), so many users looking at the
same company cost one search. Search results can be out of date (people change jobs); the UI says so.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta

import requests

from .trust import norm

SERPER_URL = "https://google.serper.dev/search"
PEOPLE_TTL_DAYS = 14
COST_PER_SEARCH_USD = 0.001  # Serper's pay-as-you-go price is about $1 per 1,000 searches (estimate)
MAX_PEOPLE = 8
# Results per search. Serper's free plan refuses site: searches asking for more than 10
# ("Query pattern not allowed for free accounts", HTTP 400), so stay at 10.
SERPER_NUM = 10

RECRUITER_TERMS = '(recruiter OR "talent acquisition" OR "technical recruiter" OR "talent partner" OR "HR")'


class PeopleError(Exception):
    pass


def manager_terms(title: str) -> str:
    """Who usually hires for this kind of role."""
    t = (title or "").lower()
    if re.search(r"engineer|developer|sre|devops|programmer|architect", t):
        return '("engineering manager" OR "head of engineering" OR CTO)'
    if re.search(r"design|\bux\b|\bui\b", t):
        return '("design manager" OR "head of design")'
    if "product" in t:
        return '("head of product" OR "director of product" OR "group product manager")'
    if re.search(r"data|analyst|scientist|machine learning|\bml\b|\bai\b", t):
        return '("head of data" OR "data science manager" OR "analytics manager")'
    if re.search(r"sales|account|business development|\bbdr\b|\bsdr\b", t):
        return '("sales manager" OR "head of sales")'
    if re.search(r"market|growth|seo|content", t):
        return '("marketing manager" OR "head of marketing")'
    if re.search(r"support|success|customer", t):
        return '("customer success manager" OR "head of support")'
    return "(manager OR head OR director)"


def display_company(company: str) -> str:
    """Company-board jobs carry the board slug ("stripe", "palantir"); make it a name."""
    c = (company or "").strip()
    return c.replace("-", " ").title() if re.fullmatch(r"[a-z0-9-]+", c) else c


_SPLIT = re.compile(r"\s+[-–—|]\s+")


def _left(core: str, text: str) -> bool:
    """Does the text say the person USED to work at this company? Only "former/ex/previously" tied to
    this company counts: "Recruiter at Stripe, previously at Google" is at Stripe now."""
    t = f" {norm(text)} "
    return bool(re.search(rf"\b(?:ex|former|formerly|previously|past|retired)\s+(?:\w+\s+){{0,3}}?{re.escape(core)}\b", t))


_SUFFIX = re.compile(r"\b(inc|llc|ltd|limited|pvt|private|corp|corporation|co|gmbh|plc|sa|ag|bv|labs?|"
                     r"technologies|technology|tech|solutions|software|group|holdings)\b")


def company_core(company: str) -> str:
    """"Acme Labs Pvt Ltd" -> "acme": the part people write in their headline."""
    full = norm(company)
    core = re.sub(r"\s+", " ", _SUFFIX.sub(" ", full)).strip()
    return core or full


def parse_results(organic: list[dict], company: str) -> list[dict]:
    """Keep LinkedIn profile results that are about someone at this company."""
    want = company_core(company)
    people, seen = [], set()
    for r in organic or []:
        link = (r.get("link") or "").split("?")[0]
        if not re.match(r"https?://([a-z]{2,3}\.)?(www\.)?linkedin\.com/in/[^/]+/?$", link):
            continue
        title = re.sub(r"\s*\|\s*LinkedIn\s*$", "", r.get("title") or "", flags=re.I).strip()
        parts = [p.strip() for p in _SPLIT.split(title) if p.strip()]
        if not parts:
            continue
        name = parts[0]
        headline = " - ".join(parts[1:])
        snippet = r.get("snippet") or ""
        blob = norm(f"{headline} {snippet}")
        if not want or f" {want} " not in f" {blob} ":
            continue  # not clearly at this company
        if _left(want, f"{headline} {snippet[:160]}"):
            continue  # ex-employee of this company ("Ex-Stripe", "formerly at Stripe")
        if len(name) > 60 or "linkedin" in name.lower():
            continue
        if link in seen:
            continue
        seen.add(link)
        people.append({"name": name, "headline": headline[:160], "url": link, "snippet": snippet[:220]})
        if len(people) >= MAX_PEOPLE:
            break
    return people


def _serper(key: str, q: str) -> list[dict]:
    # Users get a calm message; the admin gets the real reason under Admin -> Errors (and by email).
    from . import errors
    busy = "People search is under heavy load right now. Please try again in a few minutes."
    broken = ("People search isn't working right now. We've been told and are fixing it; "
              "please try again later or contact support.")
    try:
        r = requests.post(SERPER_URL, headers={"X-API-KEY": key, "Content-Type": "application/json"},
                          json={"q": q, "num": SERPER_NUM}, timeout=20)
    except requests.RequestException as e:
        errors.record("people", "Serper.dev not reachable", e, kind="PeopleSearchDown")
        raise PeopleError(busy) from e
    if r.status_code in (401, 403):
        errors.record("people", "Serper.dev key rejected", kind="PeopleSearchKey",
                      message=f"Serper.dev answered {r.status_code}: replace the key under Admin -> AI & Job sources.")
        raise PeopleError(broken)
    if r.status_code == 429 or (r.status_code == 400 and "credit" in r.text.lower()):
        errors.record("people", "Serper.dev out of credits or rate-limited", kind="PeopleSearchQuota",
                      message=f"Serper.dev answered {r.status_code}: {r.text[:300]}")
        raise PeopleError(busy)
    if r.status_code != 200:
        errors.record("people", "Serper.dev error", kind="PeopleSearchError",
                      message=f"Serper.dev answered {r.status_code}", detail=f"query: {q}\n\n{r.text[:2000]}")
        raise PeopleError(broken if r.status_code < 500 else busy)
    return r.json().get("organic") or []


def _cache_get(conn, key: str):
    row = conn.execute("SELECT fetched_at, data FROM people_cache WHERE cache_key = ?", (key,)).fetchone()
    if not row:
        return None
    if datetime.fromisoformat(row["fetched_at"]) < datetime.now() - timedelta(days=PEOPLE_TTL_DAYS):
        return None
    return row["fetched_at"], json.loads(row["data"])


def _cache_put(conn, key: str, people: list[dict]) -> str:
    now = datetime.now().isoformat(timespec="seconds")
    conn.execute(
        """INSERT INTO people_cache (cache_key, fetched_at, data) VALUES (?,?,?)
           ON CONFLICT(cache_key) DO UPDATE SET fetched_at=excluded.fetched_at, data=excluded.data""",
        (key, now, json.dumps(people)),
    )
    conn.commit()
    return now


def _keys(company: str, title: str) -> dict[str, str]:
    c = norm(company)
    return {"recruiters": f"rec|{c}", "managers": f"mgr|{c}|{norm(manager_terms(title))}"}


def cached(conn, company: str, title: str) -> dict | None:
    """Saved results for this company (no search). None if nothing (fresh) is saved."""
    out, fetched = {}, []
    for kind, key in _keys(company, title).items():
        hit = _cache_get(conn, key)
        if hit is None:
            return None
        fetched.append(hit[0])
        out[kind] = hit[1]
    return {**out, "fetched_at": min(fetched), "searches": 0}


def find(conn, key: str, company: str, title: str) -> dict:
    """Recruiters + hiring managers. Uses the cache; runs at most 2 searches."""
    name = display_company(company)
    if not norm(name):
        raise PeopleError("This job has no company name to search for.")
    out, fetched, searches = {}, [], 0
    queries = {
        "recruiters": f'site:linkedin.com/in "{name}" {RECRUITER_TERMS}',
        "managers": f'site:linkedin.com/in "{name}" {manager_terms(title)}',
    }
    for kind, ckey in _keys(company, title).items():
        hit = _cache_get(conn, ckey)
        if hit:
            fetched.append(hit[0])
            out[kind] = hit[1]
            continue
        people = parse_results(_serper(key, queries[kind]), name)
        searches += 1
        fetched.append(_cache_put(conn, ckey, people))
        out[kind] = people
    return {**out, "fetched_at": min(fetched), "searches": searches}


# ------------------------------------------------------------------ referral finder ("people you may know")
WARM_MAX_TERMS = 4  # searches per company at most (2 colleges + 2 past companies)

_COLLEGE = re.compile(
    r"\b(IIT|IIIT|NIT|BITS|IIM|IISc|VIT|DTU|NSUT|COEP|VJTI|PICT|MIT|SRM|KIIT|"
    r"[A-Z][\w.&'-]*(?:\s+[A-Z][\w.&'-]*){0,6}\s+(?:University|College|Institute|Vidyapeeth|Vishwavidyalaya)"
    r"(?:\s+of\s+[A-Z][\w.&'-]*(?:\s+[A-Z][\w.&'-]*){0,4})?)"
    r"(?:[\s,-]+(?:[A-Z][a-z]+)(?:\s+[A-Z][a-z]+)?)?",
)


def suggest_colleges(resume: str) -> list[str]:
    """College names written in the resume (a suggestion; the user confirms or edits them)."""
    out: list[str] = []
    for line in (resume or "").splitlines():
        if len(line) > 200:
            continue
        for m in _COLLEGE.finditer(line):
            name = re.split(r"\s*[,|(]\s*|\s+-\s+|\s+\d", m.group(0).strip())[0].strip(" .,-")
            if 3 <= len(name) <= 80 and name.lower() not in (x.lower() for x in out):
                out.append(name)
    return out[:3]


def _warm_key(company: str, term: str) -> str:
    return f"warm|{norm(company)}|{norm(term)}"


def warm_terms(cfg: dict) -> list[dict]:
    p = cfg.get("profile", {})
    terms = [{"kind": "college", "term": x} for x in (p.get("colleges") or [])[:2]]
    terms += [{"kind": "company", "term": x} for x in (p.get("past_companies") or [])[:2]]
    return terms[:WARM_MAX_TERMS]


def warm_cached(conn, company: str, terms: list[dict]) -> list[dict]:
    out = []
    for t in terms:
        hit = _cache_get(conn, _warm_key(company, t["term"]))
        out.append({**t, "people": hit[1] if hit else None, "fetched_at": hit[0] if hit else None})
    return out


def find_warm(conn, key: str, company: str, terms: list[dict]) -> tuple[list[dict], int]:
    """People at `company` whose public profile also mentions your college / past company.
    Returns (groups, searches run). Uses the cache; one search per term not cached."""
    name = display_company(company)
    if not norm(name):
        raise PeopleError("This job has no company name to search for.")
    groups, searches = [], 0
    for t in terms:
        ck = _warm_key(company, t["term"])
        hit = _cache_get(conn, ck)
        if hit:
            groups.append({**t, "people": hit[1], "fetched_at": hit[0]})
            continue
        if norm(t["term"]) == norm(name):  # "people from Acme at Acme" is just everyone
            groups.append({**t, "people": [], "fetched_at": None})
            continue
        found = parse_results(_serper(key, f'site:linkedin.com/in "{name}" "{t["term"]}"'), name)
        want = norm(t["term"])
        found = [p for p in found if f" {want} " in f" {norm(p['headline'] + ' ' + p['snippet'])} "]
        # Headline naming the company = works there now; a snippet-only mention may be old.
        core = company_core(name)
        found.sort(key=lambda p: f" {core} " not in f" {norm(p['headline'])} ")
        searches += 1
        groups.append({**t, "people": found, "fetched_at": _cache_put(conn, ck, found)})
    return groups, searches
