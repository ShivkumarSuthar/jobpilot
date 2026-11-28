"""Job sources. Free public APIs plus two optional keyed aggregators - no scraping of LinkedIn/Naukri.

Each source is split into small *queries* (one keyword, one city, one company board...).
`plan()` turns a user's settings into queries; `jobpool.collect()` runs them through a shared
cache, so a query that one user already fetched today is reused for everyone else.
Age filtering happens per user after the cache (see `too_old`).
"""
from __future__ import annotations

import html
import logging
import re
import threading
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Callable

import requests

log = logging.getLogger(__name__)

TIMEOUT = 20
HEADERS = {"User-Agent": "job-hunting-agent/0.1"}

# Paid aggregator: cap the queries per run (each one is a billed API call; results are cached 24h).
JSEARCH_MAX_QUERIES = 6

# Company job boards checked live to have open roles in India (re-checked 27 Nov 2026). Users can add more
# in Settings. Removed then: cloudflare, figma, spotify, zapier (0-2 India roles, none in tech). Added: inmobi,
# mindtickle. Most big Indian names (Razorpay, Swiggy, Zomato, PhonePe, Flipkart, Postman...) are NOT on these
# four boards; their jobs arrive through JSearch (LinkedIn/Naukri/Indeed via Google Jobs) instead.
BUILTIN_COMPANIES: dict[str, list[str]] = {
    "greenhouse": ["airbnb", "coinbase", "databricks", "druva", "elastic", "gitlab", "groww", "hackerrank",
                   "highradius", "inmobi", "mongodb", "okta", "rubrik", "samsara", "stripe", "twilio", "zscaler"],
    "lever": ["cred", "fampay", "hevodata", "meesho", "mindtickle", "paytm", "zeta"],
    "ashby": ["atlan", "notion", "openai", "plane", "sarvam"],
    "recruitee": [],
}

# Where each source lives and what it brings, for the "Where your jobs come from" list in the app.
# needs: the platform key the admin must add first (None = free, always available).
SOURCE_INFO: dict[str, dict] = {
    "remotive": {"name": "Remotive", "url": "https://remotive.com/remote-jobs/software-dev", "group": "remote",
                 "about": "Remote software jobs from companies hiring worldwide.", "needs": None},
    "remoteok": {"name": "Remote OK", "url": "https://remoteok.com", "group": "remote",
                 "about": "Remote tech jobs, many at startups.", "needs": None},
    "jobicy": {"name": "Jobicy", "url": "https://jobicy.com", "group": "remote",
               "about": "Remote jobs, filtered to ones open to India and Asia.", "needs": None},
    "himalayas": {"name": "Himalayas", "url": "https://himalayas.app/jobs", "group": "remote",
                  "about": "Remote jobs with clear location rules; many are open to India.", "needs": None},
    "weworkremotely": {"name": "We Work Remotely", "url": "https://weworkremotely.com", "group": "remote",
                       "about": "Remote developer and DevOps jobs.", "needs": None},
    "arbeitnow": {"name": "Arbeitnow", "url": "https://www.arbeitnow.com", "group": "remote",
                  "about": "Mostly jobs in Europe (off by default).", "needs": None},
    "adzuna": {"name": "Adzuna", "url": "https://www.adzuna.in", "group": "city",
               "about": "Jobs in Indian cities from thousands of company and agency sites.", "needs": "adzuna"},
    "jsearch": {"name": "Google Jobs", "url": "https://www.google.com/search?q=jobs&udm=8", "group": "city",
                "about": "LinkedIn, Indeed, Glassdoor, Naukri and other listings that Google indexes "
                         "(a few searches a day, saved for 24 hours).", "needs": "jsearch"},
    "jooble": {"name": "Jooble", "url": "https://in.jooble.org", "group": "city",
               "about": "Job aggregator. Off by default: for Indian city searches it rarely returns usable jobs.",
               "needs": "jooble"},
}
BOARD_INFO: dict[str, dict] = {
    "greenhouse": {"name": "Greenhouse", "page": "https://job-boards.greenhouse.io/{}",
                   "example": "job-boards.greenhouse.io/stripe -> stripe"},
    "lever": {"name": "Lever", "page": "https://jobs.lever.co/{}", "example": "jobs.lever.co/cred -> cred"},
    "ashby": {"name": "Ashby", "page": "https://jobs.ashbyhq.com/{}", "example": "jobs.ashbyhq.com/notion -> notion"},
    "recruitee": {"name": "Recruitee", "page": "https://{}.recruitee.com", "example": "acme.recruitee.com -> acme"},
}
COMPANY_NAMES = {"cred": "CRED", "fampay": "FamPay", "hevodata": "Hevo Data", "mindtickle": "MindTickle",
                 "paytm": "Paytm", "openai": "OpenAI", "hackerrank": "HackerRank", "highradius": "HighRadius",
                 "inmobi": "InMobi", "mongodb": "MongoDB", "gitlab": "GitLab", "zscaler": "Zscaler"}


def company_name(slug: str) -> str:
    return COMPANY_NAMES.get(slug) or slug.replace("-", " ").replace("_", " ").title()


WWR_CATEGORIES = ["remote-full-stack-programming-jobs", "remote-back-end-programming-jobs",
                  "remote-front-end-programming-jobs", "remote-devops-sysadmin-jobs"]


@dataclass
class Job:
    source: str
    source_id: str
    title: str
    company: str
    location: str
    url: str
    description: str
    salary: str = ""
    posted: str = ""
    remote: bool = False
    extra: dict = field(default_factory=dict)

    @property
    def key(self) -> str:
        return f"{self.source}:{self.source_id}"


@dataclass
class SourceKeys:
    adzuna_app_id: str | None = None
    adzuna_app_key: str | None = None
    jooble_key: str | None = None
    jsearch_key: str | None = None


@dataclass
class Query:
    key: str                         # cache key, e.g. "remotive:react"
    source: str
    run: Callable[[], list["Job"]]
    ttl_hours: int = 12


# ================================================================== helpers
def clean_html(text: str | None) -> str:
    if not text:
        return ""
    text = html.unescape(text)
    text = re.sub(r"<(br|/p|/li|/h\d)[^>]*>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{2,}", "\n", text)
    return text.strip()


def _parse_date(posted: str) -> datetime | None:
    if not posted:
        return None
    try:
        dt = datetime.fromisoformat(posted.replace("Z", "+00:00").replace(" UTC", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def too_old(posted: str, max_days: int) -> bool:
    if not max_days:
        return False
    dt = _parse_date(posted)
    return bool(dt and dt < datetime.now(timezone.utc) - timedelta(days=max_days))


def _epoch_iso(value) -> str:
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc).isoformat()
    except (TypeError, ValueError, OSError):
        return ""


_CALLS = threading.local()  # HTTP requests made by the current thread's query (for API quotas)


def calls_made() -> int:
    return getattr(_CALLS, "n", 0)


def reset_calls() -> None:
    _CALLS.n = 0


def _get(url: str, **kw) -> requests.Response:
    _CALLS.n = calls_made() + 1
    r = requests.get(url, headers={**HEADERS, **kw.pop("headers", {})}, timeout=TIMEOUT, **kw)
    r.raise_for_status()
    return r


def _slug(keyword: str) -> str:
    return keyword.strip().lower()


# ================================================================== remote job boards (no key)
def fetch_remotive(kw: str) -> list[Job]:
    r = _get("https://remotive.com/api/remote-jobs", params={"search": kw, "limit": 100})
    return [Job(
        source="remotive", source_id=str(j["id"]), title=j.get("title", ""),
        company=j.get("company_name", ""), location=j.get("candidate_required_location", "") or "Remote",
        url=j.get("url", ""), description=clean_html(j.get("description")), salary=j.get("salary", "") or "",
        posted=j.get("publication_date", ""), remote=True,
    ) for j in r.json().get("jobs", [])]


def fetch_remoteok(kw: str) -> list[Job]:
    """Free, no key. Their terms ask for a link back (we always link to the job URL)."""
    r = _get("https://remoteok.com/api", params={"tag": kw.lower().replace(".", "").replace(" ", "-")})
    out = []
    for j in r.json()[1:]:  # first item is a legal notice
        smin, smax = j.get("salary_min"), j.get("salary_max")
        out.append(Job(
            source="remoteok", source_id=str(j["id"]), title=j.get("position", ""), company=j.get("company", ""),
            location=j.get("location", "") or "Remote", url=j.get("url", ""),
            description=clean_html(j.get("description")),
            salary=f"${smin:,} - ${smax:,}" if smin and smax else "", posted=j.get("date", ""), remote=True,
        ))
    return out


def fetch_jobicy(kw: str) -> list[Job]:
    r = _get("https://jobicy.com/api/v2/remote-jobs", params={"count": 50, "tag": kw})
    return [Job(
        source="jobicy", source_id=str(j["id"]), title=clean_html(j.get("jobTitle")),
        company=j.get("companyName", ""), location=j.get("jobGeo", "") or "Remote", url=j.get("url", ""),
        description=clean_html(j.get("jobDescription") or j.get("jobExcerpt")),
        posted=j.get("pubDate", ""), remote=True,
    ) for j in r.json().get("jobs", [])]


def _himalayas_location(countries: list[str]) -> str:
    if not countries:
        return "Worldwide"
    if "India" in countries:
        return "India" + (f" + {len(countries) - 1} other countries" if len(countries) > 1 else "")
    return ", ".join(countries[:5]) + (f" + {len(countries) - 5} more" if len(countries) > 5 else "")


def fetch_himalayas(kw: str) -> list[Job]:
    """https://himalayas.app/jobs/api - free, no key, 20 results per search page."""
    out = []
    for page in (1, 2):
        r = _get("https://himalayas.app/jobs/api/search", params={"q": kw, "page": page})
        jobs = r.json().get("jobs", [])
        for j in jobs:
            smin, smax, cur = j.get("minSalary"), j.get("maxSalary"), j.get("currency") or ""
            out.append(Job(
                source="himalayas", source_id=j.get("guid") or j.get("applicationLink", ""),
                title=j.get("title", ""), company=j.get("companyName", ""),
                location=_himalayas_location(j.get("locationRestrictions") or []),
                url=j.get("applicationLink") or j.get("guid", ""), description=clean_html(j.get("description")),
                salary=f"{cur} {smin} - {smax}".strip() if smin and smax else "",
                posted=_epoch_iso(j.get("pubDate")), remote=True,
            ))
        if len(jobs) < 20:
            break
    return out


def fetch_weworkremotely(category: str) -> list[Job]:
    """RSS feed per category. Free, no key."""
    r = _get(f"https://weworkremotely.com/categories/{category}.rss")
    out = []
    for item in ET.fromstring(r.content).iter("item"):
        text = lambda tag: (item.findtext(tag) or "").strip()  # noqa: E731
        company, _, title = text("title").partition(": ")
        try:
            posted = parsedate_to_datetime(text("pubDate")).isoformat()
        except (TypeError, ValueError):
            posted = ""
        out.append(Job(
            source="weworkremotely", source_id=text("guid") or text("link"), title=title or company,
            company=company if title else "", location=text("region") or "Remote", url=text("link"),
            description=clean_html(text("description")), posted=posted, remote=True,
        ))
    return out


def fetch_arbeitnow() -> list[Job]:
    """https://www.arbeitnow.com/api/job-board-api - latest jobs (mostly Europe), no key."""
    r = _get("https://www.arbeitnow.com/api/job-board-api")
    return [Job(
        source="arbeitnow", source_id=j.get("slug", ""), title=j.get("title", ""),
        company=j.get("company_name", ""), location=j.get("location", "") or ("Remote" if j.get("remote") else ""),
        url=j.get("url", ""), description=clean_html(j.get("description")),
        posted=_epoch_iso(j.get("created_at")), remote=bool(j.get("remote")),
    ) for j in r.json().get("data", [])]


# ================================================================== India / city search (keys)
ADZUNA_PER_PAGE = 50
ADZUNA_MAX_PAGES = 3  # newest first; a page is fetched only while the previous one was full (free plan has limits)


def fetch_adzuna(kw: str, loc: str, country: str, app_id: str, app_key: str) -> list[Job]:
    """Newest jobs first, up to ADZUNA_MAX_PAGES pages. One page used to miss most of a city's jobs
    (e.g. 425 'react' jobs in Bangalore from the last 14 days, 50 fetched)."""
    params = {"app_id": app_id, "app_key": app_key, "what": kw, "results_per_page": ADZUNA_PER_PAGE,
              "max_days_old": 30, "sort_by": "date", "content-type": "application/json"}
    if loc:
        params["where"] = loc
    results: list[dict] = []
    for page in range(1, ADZUNA_MAX_PAGES + 1):
        try:
            r = _get(f"https://api.adzuna.com/v1/api/jobs/{country}/search/{page}", params=params)
        except requests.RequestException:
            if page == 1:
                raise
            break  # keep what earlier pages gave
        data = r.json()
        batch = data.get("results", []) or []
        results.extend(batch)
        if len(batch) < ADZUNA_PER_PAGE or len(results) >= int(data.get("count") or 0):
            break
    out, seen = [], set()
    for j in results:
        if str(j.get("id")) in seen:  # a new posting can shift results between pages
            continue
        seen.add(str(j.get("id")))
        smin, smax = j.get("salary_min"), j.get("salary_max")
        out.append(Job(
            source="adzuna", source_id=str(j["id"]), title=clean_html(j.get("title")),
            company=(j.get("company") or {}).get("display_name", ""),
            location=(j.get("location") or {}).get("display_name", ""), url=j.get("redirect_url", ""),
            description=clean_html(j.get("description")),
            salary=f"{int(smin):,} - {int(smax):,}" if smin and smax else "", posted=j.get("created", ""),
        ))
    return out


def fetch_jooble(kw: str, loc: str, api_key: str) -> list[Job]:
    """Jooble aggregator (free key from jooble.org/api/about). POST https://jooble.org/api/{key}.
    Response fields used: id, title, location, snippet, salary, link, company, updated, type."""
    r = requests.post(f"https://jooble.org/api/{api_key}", json={"keywords": kw, "location": loc},
                      headers=HEADERS, timeout=TIMEOUT)
    r.raise_for_status()
    out = []
    for j in r.json().get("jobs", []):
        loc_text = j.get("location", "") or ""
        out.append(Job(
            source="jooble", source_id=str(j.get("id") or j.get("link", "")), title=clean_html(j.get("title")),
            company=j.get("company", "") or "", location=loc_text, url=j.get("link", ""),
            description=clean_html(j.get("snippet")), salary=j.get("salary", "") or "",
            posted=j.get("updated", "") or "", remote="remote" in loc_text.lower(),
        ))
    return out


def fetch_jsearch(query: str, country: str, api_key: str) -> list[Job]:
    """JSearch on RapidAPI: Google for Jobs results (LinkedIn, Indeed, Glassdoor and other public job sites).
    Paid beyond the free tier - every call here is billed, so results are cached for 24h.
    Uses /search-v2: the old /search endpoint was removed (it answers 404 "Endpoint does not exist").
    v2 returns {"data": {"jobs": [...], "cursor": ...}}; v1 returned {"data": [...]} - both are read."""
    r = _get("https://jsearch.p.rapidapi.com/search-v2",
             params={"query": query, "num_pages": 1, "country": country, "date_posted": "month"},
             headers={"X-RapidAPI-Key": api_key, "X-RapidAPI-Host": "jsearch.p.rapidapi.com"})
    data = r.json().get("data") or []
    rows = data.get("jobs") or [] if isinstance(data, dict) else data
    out = []
    for j in rows:
        place = ", ".join(p for p in (j.get("job_city"), j.get("job_state"), j.get("job_country")) if p)
        place = place or (j.get("job_location") or "")
        smin, smax = j.get("job_min_salary"), j.get("job_max_salary")
        salary = ""
        if smin and smax:
            salary = f"{j.get('job_salary_currency') or ''} {int(smin):,} - {int(smax):,} {j.get('job_salary_period') or ''}"
        remote = bool(j.get("job_is_remote"))
        publisher = j.get("job_publisher") or ""
        out.append(Job(
            source="jsearch", source_id=str(j.get("job_id", "")), title=j.get("job_title", "") or "",
            company=j.get("employer_name", "") or "",
            location=place or ("Remote" if remote else ""), url=j.get("job_apply_link", "") or "",
            description=j.get("job_description", "") or "", salary=salary.strip(),
            posted=j.get("job_posted_at_datetime_utc", "") or "", remote=remote,
            extra={"publisher": publisher} if publisher else {},
        ))
    return out


# ================================================================== company career boards (no key)
def fetch_greenhouse(company: str) -> list[Job]:
    r = _get(f"https://boards-api.greenhouse.io/v1/boards/{company}/jobs", params={"content": "true"})
    out = []
    for j in r.json().get("jobs", []):
        loc = (j.get("location") or {}).get("name", "")
        out.append(Job(
            source="greenhouse", source_id=f"{company}-{j['id']}", title=j.get("title", ""), company=company,
            location=loc, url=j.get("absolute_url", ""), description=clean_html(j.get("content")),
            posted=j.get("updated_at", ""), remote="remote" in loc.lower(),
        ))
    return out


def fetch_lever(company: str) -> list[Job]:
    r = _get(f"https://api.lever.co/v0/postings/{company}", params={"mode": "json"})
    out = []
    for j in r.json():
        cats = j.get("categories") or {}
        loc = cats.get("location", "") or ""
        out.append(Job(
            source="lever", source_id=f"{company}-{j['id']}", title=j.get("text", ""), company=company,
            location=loc, url=j.get("hostedUrl", ""),
            description=j.get("descriptionPlain", "") or clean_html(j.get("description")),
            posted=_epoch_iso((j.get("createdAt") or 0) // 1000) if j.get("createdAt") else "",
            remote="remote" in loc.lower() or j.get("workplaceType") == "remote",
        ))
    return out


def fetch_ashby(company: str) -> list[Job]:
    r = _get(f"https://api.ashbyhq.com/posting-api/job-board/{company}")
    out = []
    for j in r.json().get("jobs", []):
        if j.get("isListed") is False:
            continue
        locs = [j.get("location") or ""] + [s.get("location", "") for s in j.get("secondaryLocations") or []]
        loc = "; ".join(x for x in locs if x)
        out.append(Job(
            source="ashby", source_id=f"{company}-{j['id']}", title=j.get("title", ""), company=company,
            location=loc, url=j.get("jobUrl", ""),
            description=j.get("descriptionPlain") or clean_html(j.get("descriptionHtml")),
            posted=j.get("publishedAt", ""), remote=bool(j.get("isRemote")),
        ))
    return out


def fetch_recruitee(company: str) -> list[Job]:
    r = _get(f"https://{company}.recruitee.com/api/offers/")
    out = []
    for j in r.json().get("offers", []):
        out.append(Job(
            source="recruitee", source_id=f"{company}-{j['id']}", title=j.get("title", ""),
            company=j.get("company_name") or company, location=j.get("location", "") or "",
            url=j.get("careers_url", ""),
            description=clean_html((j.get("description") or "") + "\n" + (j.get("requirements") or "")),
            salary="", posted=j.get("published_at", "") or "", remote=bool(j.get("remote")),
        ))
    return out


BOARD_FETCHERS = {"greenhouse": fetch_greenhouse, "lever": fetch_lever, "ashby": fetch_ashby,
                  "recruitee": fetch_recruitee}


# ================================================================== planning
def _companies(src: dict, board: str) -> list[str]:
    own = src.get(f"{board}_companies") or []
    builtin = BUILTIN_COMPANIES[board] if src.get("company_list", True) else []
    seen, out = set(), []
    for c in [*own, *builtin]:
        c = c.strip().lower()
        if c and re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,80}", c) and c not in seen:
            seen.add(c)
            out.append(c)
    return out


def plan(cfg: dict, keys: SourceKeys) -> tuple[list[Query], list[str]]:
    """Queries for this user's settings, plus notes about sources skipped for missing keys."""
    s, src = cfg["search"], cfg["sources"]
    keywords = [k for k in dict.fromkeys(_slug(k) for k in s.get("keywords", [])) if k]
    locations = [loc.strip() for loc in s.get("locations", []) if loc.strip()]
    remote_ok = s.get("remote_ok")
    queries: list[Query] = []
    notes: list[str] = []

    def add(key, source, fn, *args, ttl=12):
        queries.append(Query(key=key, source=source, run=lambda: fn(*args), ttl_hours=ttl))

    if remote_ok:
        for kw in keywords:
            if src.get("remotive"):
                add(f"remotive:{kw}", "remotive", fetch_remotive, kw)
            if src.get("remoteok"):
                add(f"remoteok:{kw}", "remoteok", fetch_remoteok, kw)
            if src.get("jobicy"):
                add(f"jobicy:{kw}", "jobicy", fetch_jobicy, kw)
            if src.get("himalayas"):
                add(f"himalayas:{kw}", "himalayas", fetch_himalayas, kw)
        if src.get("weworkremotely"):
            for cat in WWR_CATEGORIES:
                add(f"weworkremotely:{cat}", "weworkremotely", fetch_weworkremotely, cat)
        if src.get("arbeitnow"):
            add("arbeitnow:latest", "arbeitnow", fetch_arbeitnow)

    places = locations + (["remote"] if remote_ok else [])
    adz = src.get("adzuna") or {}
    if adz.get("enabled"):
        if keys.adzuna_app_id and keys.adzuna_app_key:
            country = adz.get("country", "in")
            for kw in keywords:
                for loc in locations or [""]:
                    add(f"adzuna:{country}:{kw}:{loc.lower()}", "adzuna", fetch_adzuna, kw, loc, country,
                        keys.adzuna_app_id, keys.adzuna_app_key)
        else:
            notes.append("Adzuna skipped: the admin has not added Adzuna keys yet.")

    if src.get("jooble"):
        if keys.jooble_key:
            for kw in keywords:
                for loc in locations or [""]:
                    add(f"jooble:{kw}:{loc.lower()}", "jooble", fetch_jooble, kw, loc, keys.jooble_key)
        else:
            notes.append("Jooble skipped: no Jooble key on this server.")

    if src.get("jsearch"):
        if keys.jsearch_key:
            country = (adz.get("country") or "in").lower()
            def phrase(kw: str, place: str) -> str:
                return f"remote {kw}" if place == "remote" else (f"{kw} in {place}" if place else kw)

            combos = [phrase(kw, p) for kw in keywords for p in places or [""]]
            for q in combos[:JSEARCH_MAX_QUERIES]:
                add(f"jsearch:{country}:{q.lower()}", "jsearch", fetch_jsearch, q, country, keys.jsearch_key, ttl=24)
        else:
            notes.append("Google Jobs (JSearch) skipped: no JSearch key on this server.")

    for board, fn in BOARD_FETCHERS.items():
        for company in _companies(src, board):
            add(f"{board}:{company}", board, fn, company)

    return queries, notes
