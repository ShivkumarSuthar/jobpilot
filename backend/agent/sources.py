"""Job sources. Free public APIs plus optional keyed aggregators - no scraping of LinkedIn/Naukri.

Never read: sites whose terms forbid it or that block automated clients (LinkedIn, Naukri, Indeed, Foundit,
Glassdoor, Instahyre, Cutshort, Wellfound, Internshala, Apna...). Workday career sites rate-limit automated
clients (HTTP 429 from their CDN after a few requests), so they aren't read either. We always identify ourselves
(HEADERS) and never disguise the client.

Each source is split into small *queries* (one keyword, one city, one company board...).
`plan()` turns a user's settings into queries; `jobpool.collect()` runs them through a shared
cache, so a query that one user already fetched today is reused for everyone else.
Age filtering happens per user after the cache (see `too_old`).
"""
from __future__ import annotations

import hashlib
import html
import json
import logging
import re
import threading
import time
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser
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
                         "(searches saved for 24 hours and shared by everyone).", "needs": "jsearch"},
    "jooble": {"name": "Jooble", "url": "https://in.jooble.org", "group": "city",
               "about": "Job aggregator. Off by default: for Indian city searches it rarely returns usable jobs.",
               "needs": "jooble"},
    "careerjet": {"name": "Careerjet", "url": "https://www.careerjet.co.in", "group": "city",
                  "about": "Job search engine for Indian cities, from company sites and job boards.",
                  "needs": "careerjet"},
    "hackernews": {"name": "Hacker News: Who is hiring", "url": "https://news.ycombinator.com/submitted?id=whoishiring",
                   "group": "remote", "about": "The monthly hiring thread: startups posting roles in India or open "
                                              "to remote work worldwide.", "needs": None},
}
BOARD_INFO: dict[str, dict] = {
    "greenhouse": {"name": "Greenhouse", "page": "https://job-boards.greenhouse.io/{}",
                   "example": "job-boards.greenhouse.io/stripe -> stripe"},
    "lever": {"name": "Lever", "page": "https://jobs.lever.co/{}", "example": "jobs.lever.co/cred -> cred"},
    "ashby": {"name": "Ashby", "page": "https://jobs.ashbyhq.com/{}", "example": "jobs.ashbyhq.com/notion -> notion"},
    "recruitee": {"name": "Recruitee", "page": "https://{}.recruitee.com", "example": "acme.recruitee.com -> acme"},
    "smartrecruiters": {"name": "SmartRecruiters", "page": "https://careers.smartrecruiters.com/{}",
                        "example": "careers.smartrecruiters.com/Freshworks -> Freshworks"},
    "workable": {"name": "Workable", "page": "https://apply.workable.com/{}", "example": "apply.workable.com/acme -> acme"},
    "zoho": {"name": "Zoho Recruit", "page": "https://{}",
             "example": "acme.zohorecruit.in -> acme.zohorecruit.in/jobs/Careers"},
    "careers": {"name": "Company careers page", "page": "{}", "example": "https://acme.com/careers"},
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
    dataforseo_login: str | None = None
    dataforseo_password: str | None = None
    careerjet_affid: str | None = None
    site_url: str | None = None  # Careerjet wants to know which site calls it (Referer)


@dataclass
class Query:
    key: str                         # cache key, e.g. "remotive:react"
    source: str
    run: Callable[[], list["Job"]]
    ttl_hours: int = 12
    # Only what came since the last time: run_since(days). The older jobs are in the pool already, so a refresh is one
    # request instead of three.
    run_since: Callable[[int], list["Job"]] | None = None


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
def fetch_remotive() -> list[Job]:
    """Everything they publish. `search` is ignored by now: every word gave the same jobs (checked 2027-01-02), so asking
    once per role was the same answer many times."""
    r = _get("https://remotive.com/api/remote-jobs")
    return [Job(
        source="remotive", source_id=str(j["id"]), title=j.get("title", ""),
        company=j.get("company_name", ""), location=j.get("candidate_required_location", "") or "Remote",
        url=j.get("url", ""), description=clean_html(j.get("description")), salary=j.get("salary", "") or "",
        posted=j.get("publication_date", ""), remote=True,
    ) for j in r.json().get("jobs", [])]


def fetch_remoteok() -> list[Job]:
    """Free, no key. Their terms ask for a link back (we always link to the job URL). The newest 100 of all kinds in one
    request: a tag gave 0 to 10 (checked 2027-01-02)."""
    r = _get("https://remoteok.com/api")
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


JOBICY_PLACES = ("india", "apac", "")   # "" = the newest from everywhere


def fetch_jobicy(place: str) -> list[Job]:
    """The newest 100 that are open to a place, all kinds of work: three requests serve every user."""
    r = _get("https://jobicy.com/api/v2/remote-jobs", params={"count": 100, **({"geo": place} if place else {})})
    return [Job(
        source="jobicy", source_id=str(j["id"]), title=clean_html(j.get("jobTitle")),
        company=j.get("companyName", ""), location=j.get("jobGeo", "") or "Remote", url=j.get("url", ""),
        description=clean_html(j.get("jobDescription") or j.get("jobExcerpt")),
        posted=j.get("pubDate", ""), remote=True,
    ) for j in r.json().get("jobs", [])]


HIMALAYAS_PAGES = 3


def _himalayas_location(countries: list[str]) -> str:
    if not countries:
        return "Worldwide"
    if "India" in countries:
        return "India" + (f" + {len(countries) - 1} other countries" if len(countries) > 1 else "")
    return ", ".join(countries[:5]) + (f" + {len(countries) - 5} more" if len(countries) > 5 else "")


def fetch_himalayas(kw: str) -> list[Job]:
    """https://himalayas.app/jobs/api - free, no key, 20 results per search page. country=IN keeps the jobs open to
    India: without it 9 of 10 were for other countries and the free filter threw them away."""
    out = []
    for page in range(1, HIMALAYAS_PAGES + 1):
        r = _get("https://himalayas.app/jobs/api/search", params={"q": kw, "country": "IN", "page": page})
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


def _adzuna_predicted(j: dict) -> bool:
    """salary_is_predicted: Adzuna fills a missing salary with its own estimate and sets this flag ("1"/"0", or a
    bool). Anything but a clear "not predicted" counts as predicted, so an estimate never passes as real pay."""
    flag = j.get("salary_is_predicted")
    if flag is None:
        return False  # older answers have no flag: the salary came from the ad
    return str(flag).strip().lower() not in ("0", "false", "")


def fetch_adzuna(kw: str, loc: str, country: str, app_id: str, app_key: str, days: int = 30) -> list[Job]:
    """Newest jobs first (of the last `days`), up to ADZUNA_MAX_PAGES pages. One page used to miss most of a city's jobs
    (e.g. 425 'react' jobs in Bangalore from the last 14 days, 50 fetched)."""
    params = {"app_id": app_id, "app_key": app_key, "what": kw, "results_per_page": ADZUNA_PER_PAGE,
              "max_days_old": days, "sort_by": "date", "content-type": "application/json"}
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
        if _adzuna_predicted(j):  # Adzuna's own estimate, not pay the employer advertised: never show it as theirs
            smin = smax = None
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
    _CALLS.n = calls_made() + 1  # a free key has 500 requests in all: count them like the others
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


def fetch_jsearch(query: str, country: str, api_key: str, days: int = 30) -> list[Job]:
    """JSearch on RapidAPI: Google for Jobs results (LinkedIn, Indeed, Glassdoor and other public job sites).
    Paid beyond the free tier - every call here is billed, so results are cached for 24h.
    Uses /search-v2: the old /search endpoint was removed (it answers 404 "Endpoint does not exist").
    v2 returns {"data": {"jobs": [...], "cursor": ...}}; v1 returned {"data": [...]} - both are read."""
    r = _get("https://jsearch.p.rapidapi.com/search-v2",
             params={"query": query, "num_pages": 1, "country": country,
                     "date_posted": "3days" if days <= 3 else "week" if days <= 7 else "month"},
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


# ------------------------------------------------------------------ DataForSEO: Google Jobs (pay as you go)
DFS_POST = "https://api.dataforseo.com/v3/serp/google/jobs/task_post"
DFS_GET = "https://api.dataforseo.com/v3/serp/google/jobs/task_get/advanced/{}"
DFS_INDIA = 2356          # Google's location code for India
DFS_DEPTH = 30            # results per search (billed per 10)
DFS_NO_RESULTS = 40102    # "No Search Results."
DFS_WAIT_S = 100          # priority queue answers in about a minute
COST_PER_DFS_USD = 0.0036  # priority queue, depth 30 (3 x $0.0012)
_dfs_pending: dict[str, tuple[str, float]] = {}  # query -> (task id, posted at): a slow task is collected next time
_dfs_lock = threading.Lock()


def _dfs_clean_url(url: str) -> str:
    """The listing's link without Google's utm_* tracking parameters."""
    from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
    try:
        p = urlsplit(url or "")
    except ValueError:
        return url or ""
    q = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if not k.lower().startswith("utm_")]
    return urlunsplit(p._replace(query=urlencode(q)))


def parse_dataforseo(payload: dict) -> list[Job]:
    """Jobs from a task_get/advanced answer. Google Jobs gives no description, only the listing: these jobs are
    matched on title and never AI-scored on a guess (see pipeline: too little text to score)."""
    out = []
    for task in (payload or {}).get("tasks") or []:
        for res in task.get("result") or []:
            for it in res.get("items") or []:
                if it.get("type") != "google_jobs_item" or not it.get("title") or not it.get("job_id"):
                    continue
                loc = (it.get("location") or "").strip()
                title = it["title"].strip()
                via = re.sub(r"^via\s+", "", it.get("source_name") or "", flags=re.I).strip()
                remote = bool(re.search(r"\b(remote|work from home|anywhere)\b", f"{loc} {title}", re.I))
                ts = (it.get("timestamp") or "").replace(" +00:00", "+00:00").replace(" ", "T", 1)
                bits = [f"Listed on {via}." if via else "", f"Type: {it['contract_type']}." if it.get("contract_type") else ""]
                out.append(Job(
                    source="dataforseo", source_id=str(it["job_id"])[:200], title=title,
                    company=(it.get("employer_name") or "").strip(), location=loc or ("Remote" if remote else ""),
                    url=_dfs_clean_url(it.get("source_url") or ""), description=" ".join(b for b in bits if b),
                    salary=(it.get("salary") or "").strip(), posted=ts, remote=remote,
                    extra={"publisher": via} if via else {},
                ))
    return out


def fetch_dataforseo(query: str, login: str, password: str) -> list[Job]:
    """One Google Jobs search in India via DataForSEO (queue only: post, then wait for the result)."""
    auth = (login, password)
    with _dfs_lock:
        pending = _dfs_pending.get(query)
    if pending and time.time() - pending[1] < 3 * 86400:
        task_id = pending[0]
    else:
        # Counted here, not in _get: this is the call that is paid for. Collecting a task posted earlier is free.
        _CALLS.n = calls_made() + 1
        r = requests.post(DFS_POST, auth=auth, timeout=TIMEOUT, headers=HEADERS,
                          json=[{"keyword": query[:700], "location_code": DFS_INDIA, "language_code": "en",
                                 "depth": DFS_DEPTH, "priority": 2}])
        r.raise_for_status()
        tasks = r.json().get("tasks") or []
        if not tasks or tasks[0].get("status_code") != 20100:
            msg = tasks[0].get("status_message") if tasks else r.json().get("status_message")
            raise RuntimeError(f"DataForSEO refused the search: {msg}")
        task_id = tasks[0]["id"]
        with _dfs_lock:
            _dfs_pending[query] = (task_id, time.time())
    deadline = time.monotonic() + DFS_WAIT_S
    while True:
        r = requests.get(DFS_GET.format(task_id), auth=auth, timeout=TIMEOUT, headers=HEADERS)
        r.raise_for_status()
        data = r.json()
        task = (data.get("tasks") or [{}])[0]
        if task.get("status_code") == 20000:
            with _dfs_lock:
                _dfs_pending.pop(query, None)
            return parse_dataforseo(data)
        if task.get("status_code") == DFS_NO_RESULTS:  # an answer, not a failure: kept 24h like any other
            with _dfs_lock:
                _dfs_pending.pop(query, None)
            return []
        if (task.get("status_code") or 0) >= 40000 and task.get("status_code") not in (40601, 40602):
            with _dfs_lock:
                _dfs_pending.pop(query, None)
            raise RuntimeError(f"DataForSEO search failed: {task.get('status_message')}")
        if time.monotonic() > deadline:  # still queued: the next run collects the same task (no second charge)
            raise RuntimeError("DataForSEO is still working on this search; its results come in the next run.")
        time.sleep(8)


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
        # allLocations has every place of a job open in several; `location` is only the first one.
        loc = "; ".join(dict.fromkeys(x for x in [cats.get("location"), *(cats.get("allLocations") or [])] if x))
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


# ================================================================== more hiring systems (no key)
SR_MAX_DETAILS = 150  # job pages read per SmartRecruiters company per day (one request each); India roles only


def fetch_smartrecruiters(company: str) -> list[Job]:
    """SmartRecruiters' public Posting API. Lists every posting, then reads the full ad of the ones in India
    (the list has no description). `company` is the case-sensitive identifier, e.g. "Freshworks"."""
    base = f"https://api.smartrecruiters.com/v1/companies/{company}/postings"
    postings, offset = [], 0
    while offset < 1000:
        d = _get(base, params={"limit": 100, "offset": offset}).json()
        page = d.get("content") or []
        postings += page
        offset += len(page)
        if not page or offset >= int(d.get("totalFound") or 0):
            break
    out = []
    for p in postings:
        loc = p.get("location") or {}
        if (loc.get("country") or "").lower() != "in":
            continue
        if len(out) >= SR_MAX_DETAILS:
            break
        det = _get(f"{base}/{p['id']}").json()
        sec = (det.get("jobAd") or {}).get("sections") or {}
        parts = [clean_html((sec.get(k) or {}).get("text"))
                 for k in ("jobDescription", "qualifications", "additionalInformation", "companyDescription")]
        place = loc.get("fullLocation") or ", ".join(x for x in (loc.get("city"), "India") if x)
        out.append(Job(
            source="smartrecruiters", source_id=f"{company}-{p['id']}", title=(p.get("name") or "").strip(),
            company=(p.get("company") or {}).get("name") or company_name(company),
            location=re.sub(r"(,\s*)+", ", ", place).strip(", "),
            url=det.get("postingUrl") or f"https://jobs.smartrecruiters.com/{company}/{p['id']}",
            description="\n\n".join(x for x in parts if x), posted=p.get("releasedDate", "") or "",
            remote=bool(loc.get("remote")),
        ))
    return out


def fetch_workable(company: str) -> list[Job]:
    """Workable's public jobs widget for one company (apply.workable.com/<company>)."""
    d = _get(f"https://apply.workable.com/api/v1/widget/accounts/{company}", params={"details": "true"}).json()
    out = []
    for j in d.get("jobs") or []:
        loc = ", ".join(x for x in (j.get("city"), j.get("state"), j.get("country")) if x)
        remote = bool(j.get("telecommuting"))
        out.append(Job(
            source="workable", source_id=f"{company}-{j.get('shortcode') or j.get('id')}", title=j.get("title", ""),
            company=d.get("name") or company_name(company), location=loc or ("Remote" if remote else ""),
            url=j.get("url") or j.get("shortlink") or j.get("application_url") or "",
            description=clean_html(j.get("description")), posted=j.get("published_on") or j.get("created_at") or "",
            remote=remote,
        ))
    return out


ZOHO_MAX_DETAILS = 15  # job pages (2 MB each) read per Zoho Recruit site per day, when its list has no descriptions
ZOHO_DELAY = 0.6       # seconds between requests to one site
_JS_ESCAPE = re.compile(r"\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|(.))", re.S)


def _zoho_input(page: str, name: str):
    """The JSON a Zoho Recruit career page keeps in <input type="hidden" value="..." id="name">, or None.
    Plain string searches: a regex over these 2 MB pages can take minutes."""
    end = page.find(f'id="{name}"')
    start = page.rfind('value="', 0, end) if end > 0 else -1
    if start < 0:
        return None
    start += len('value="')
    try:
        return json.loads(html.unescape(page[start:page.find('"', start)]))
    except ValueError:
        return None


def _zoho_detail(page: str) -> dict:
    """The job on a Zoho Recruit job page: var jobs = JSON.parse('[{\\x22...}]')."""
    mark = "var jobs = JSON.parse('"
    start = page.find(mark)
    if start < 0:
        return {}
    start += len(mark)
    raw = page[start:page.find("')", start)]
    simple = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f"}
    text = _JS_ESCAPE.sub(lambda m: chr(int(m[1] or m[2], 16)) if m[1] or m[2] else simple.get(m[3], m[3]), raw)
    try:
        jobs = json.loads(text)
    except ValueError:
        return {}
    return jobs[0] if jobs and isinstance(jobs[0], dict) else {}


def fetch_zoho(ident: str) -> list[Job]:
    """A company's Zoho Recruit career site (`ident` = "acme.zohorecruit.in/jobs/Careers"). Its list page holds every
    job as data. Some sites leave the description out: then the job's own page is read, for ZOHO_MAX_DETAILS jobs.
    Only jobs in India or remote. robots.txt allows /jobs; it is still checked on every read."""
    url = f"https://{ident}"
    rp = _robots(url)
    if not rp.can_fetch(HEADERS["User-Agent"], url):
        raise ValueError("robots.txt doesn't allow reading this career site")
    page = _get(url).text
    rows = _zoho_input(page, "jobs")
    if not isinstance(rows, list):
        raise ValueError("No Zoho Recruit job list on that page")
    org = (_zoho_input(page, "meta") or {}).get("org_info") or {}
    company = "" if org.get("hide_company_name") else " ".join((org.get("company_name") or "").split())
    out, details = [], 0
    for j in sorted(rows, key=lambda r: str(r.get("id") or "").zfill(30), reverse=True):  # newest first: ids only grow
        if j.get("Publish") is False or not j.get("id"):
            continue
        cities = [c.strip() for c in (j.get("City") or "").split(",") if c.strip()]
        state = "" if j.get("State") in cities else j.get("State")
        place = ", ".join(x for x in ("; ".join(cities), state, j.get("Country")) if x)
        remote = bool(j.get("Remote_Job"))
        if not (remote or INDIA_PLACES.search(place)):
            continue
        title = clean_html(j.get("Posting_Title") or j.get("Job_Opening_Name"))
        link = f"{url}/{j['id']}/{re.sub(r'[^A-Za-z0-9]+', '-', title).strip('-') or 'job'}"
        if not j.get("Job_Description"):
            if details >= ZOHO_MAX_DETAILS:
                continue
            details += 1
            time.sleep(ZOHO_DELAY)
            try:
                j = {**j, **_zoho_detail(_get(link).text)}
            except requests.RequestException:
                continue
        text = clean_html(j.get("Job_Description"))
        if not text:
            continue
        if j.get("Work_Experience"):
            text += f"\nExperience: {j['Work_Experience']}"
        out.append(Job(
            source="zoho", source_id=f"{ident.split('/')[0]}-{j['id']}", title=title,
            company=company or company_name(ident.split(".")[0]),
            location=(f"Remote, {place}" if place else "Remote") if remote else place, url=link, description=text,
            salary=str(j.get("Salary") or ""), posted=str(j.get("Date_Opened") or ""), remote=remote,
        ))
    return out


# ================================================================== Hacker News "Who is hiring" (no key)
INDIA_PLACES = re.compile(r"\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|new delhi|ncr|gurgaon|gurugram|"
                          r"noida|chennai|kolkata|ahmedabad|kochi|jaipur|indore|chandigarh|coimbatore)\b", re.I)
REMOTE_ANYWHERE = re.compile(r"remote\s*[(:-]?\s*(worldwide|global|anywhere|international|any\s+timezone)|"
                             r"\b(worldwide|anywhere in the world|fully remote,? global)\b", re.I)
ROLE_WORDS = re.compile(r"engineer|developer|designer|manager|scientist|analyst|lead|architect|intern|sre|devops|"
                        r"product|marketing|sales|recruiter|writer|researcher|consultant|specialist|head of|cto", re.I)


def fetch_hn_hiring() -> list[Job]:
    """The latest monthly "Ask HN: Who is hiring?" thread (HN's Algolia API). Only posts naming a place in India or
    remote work open worldwide. A post's first line is "Company | Role | Location | ..."."""
    hits = _get("https://hn.algolia.com/api/v1/search_by_date",
                params={"tags": "story,author_whoishiring", "query": "Who is hiring"}).json().get("hits") or []
    story = next((h for h in hits if (h.get("title") or "").lower().startswith("ask hn: who is hiring")), None)
    if not story:
        return []
    item = _get(f"https://hn.algolia.com/api/v1/items/{story['objectID']}").json()
    out = []
    for c in item.get("children") or []:
        plain = clean_html(c.get("text"))
        first = plain.split("\n", 1)[0]
        if "|" not in first:
            continue
        india, anywhere = INDIA_PLACES.search(first), REMOTE_ANYWHERE.search(first)
        if not (india or anywhere):
            continue
        parts = [p.strip() for p in first.split("|") if p.strip()]
        loc = next((p for p in parts[1:] if INDIA_PLACES.search(p) or re.search(r"remote", p, re.I)), "")
        role = next((p for p in parts[1:] if p != loc and ROLE_WORDS.search(p)), "")
        if not role:
            continue
        out.append(Job(
            source="hackernews", source_id=str(c["id"]), title=role[:200], company=parts[0][:120],
            location=loc[:200] or ("Remote (worldwide)" if anywhere else "India"),
            url=f"https://news.ycombinator.com/item?id={c['id']}", description=plain,
            posted=c.get("created_at") or "", remote=bool(re.search(r"remote", first, re.I)),
        ))
    return out


# ================================================================== Careerjet (free partner key)
def fetch_careerjet(kw: str, loc: str, api_key: str, site_url: str) -> list[Job]:
    """Careerjet's search API v4 (partner key from careerjet.co.in/partners, sent as the Basic login; the old
    affiliate ID works as the key). The old address, public.api.careerjet.net, refuses connections since Dec 2026.
    It needs a Referer naming the calling site. `pagesize` is on purpose: the documented `page_size` is ignored (20
    jobs come back whatever it says, checked 2026-12-26). Descriptions are excerpts of about 250 characters."""
    params = {"locale_code": "en_IN", "keywords": kw, "pagesize": 99, "fragment_size": 1000, "sort": "date",
              "user_ip": "127.0.0.1", "user_agent": HEADERS["User-Agent"]}
    if loc:
        params["location"] = loc
    r = _get("https://search.api.careerjet.net/v4/query", params=params, auth=(api_key, ""),
             headers={"Referer": site_url or "https://applyalter.in"})
    d = r.json()
    if d.get("type") == "ERROR":
        raise ValueError(f"Careerjet: {d.get('error')}")
    out = []
    for j in d.get("jobs") or []:
        url = j.get("url") or ""
        place = j.get("locations") or ""
        # The link is a tracking link, different in every answer: as the id, each search would save the job again.
        ident = "|".join((j.get("title") or "", j.get("company") or "", place)).lower()
        out.append(Job(
            source="careerjet", source_id=hashlib.sha1(ident.encode()).hexdigest()[:20], title=clean_html(j.get("title")),
            company=j.get("company") or "", location=place, url=url, description=clean_html(j.get("description")),
            salary=j.get("salary") or "", posted=_careerjet_date(j.get("date") or ""),
            remote="remote" in (place + " " + (j.get("title") or "")).lower(),
        ))
    return out


def _careerjet_date(value: str) -> str:
    try:
        return parsedate_to_datetime(value).isoformat() if value else ""
    except (TypeError, ValueError):
        return ""


# ================================================================== a company's own careers page (no key)
CAREERS_MAX_PAGES = 40     # job pages read per careers page per day
CAREERS_DELAY = 0.6        # seconds between requests to one site
JOB_LINK = re.compile(r"/(jobs?|careers?|openings?|positions?|vacanc(y|ies)|roles?|opportunit(y|ies))/[^\s#?]*[\w-]{3,}",
                      re.I)


def _robots(url: str) -> RobotFileParser:
    p = urlparse(url)
    rp = RobotFileParser()
    try:
        # No redirects: a redirect could point at a private address that the careers URL check never saw.
        r = requests.get(f"{p.scheme}://{p.netloc}/robots.txt", headers=HEADERS, timeout=TIMEOUT, allow_redirects=False)
        rp.parse(r.text.splitlines() if r.status_code == 200 else [])
    except requests.RequestException:
        rp.parse([])
    return rp


def _ld_blocks(page: str) -> list:
    out = []
    for raw in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", page, flags=re.S | re.I):
        try:
            out.append(json.loads(html.unescape(raw.strip())))
        except ValueError:
            continue
    return out


def _postings(node) -> list[dict]:
    """Every schema.org JobPosting in a JSON-LD block (also inside @graph and ItemList)."""
    found = []
    if isinstance(node, list):
        for n in node:
            found += _postings(n)
    elif isinstance(node, dict):
        t = node.get("@type")
        types = t if isinstance(t, list) else [t]
        if "JobPosting" in types:
            found.append(node)
        for k in ("@graph", "itemListElement", "item", "mainEntity"):
            if k in node:
                found += _postings(node[k])
    return found


def _posting_place(p: dict) -> tuple[str, bool]:
    locs = p.get("jobLocation") or []
    locs = locs if isinstance(locs, list) else [locs]
    places = []
    for loc in locs:
        a = (loc or {}).get("address") or {}
        if isinstance(a, str):
            places.append(a)
            continue
        country = a.get("addressCountry")
        country = country.get("name") if isinstance(country, dict) else country
        places.append(", ".join(str(x) for x in (a.get("addressLocality"), a.get("addressRegion"), country) if x))
    remote = str(p.get("jobLocationType") or "").upper() == "TELECOMMUTE"
    return "; ".join(x for x in places if x) or ("Remote" if remote else ""), remote


def _posting_job(p: dict, page_url: str) -> Job | None:
    title = clean_html(str(p.get("title") or ""))
    if not title:
        return None
    org = p.get("hiringOrganization") or {}
    org = org[0] if isinstance(org, list) and org else org
    company = (org.get("name") if isinstance(org, dict) else str(org or "")) or urlparse(page_url).netloc
    url = p.get("url") or page_url
    place, remote = _posting_place(p)
    sal = p.get("baseSalary") or {}
    salary = ""
    if isinstance(sal, dict):
        v = sal.get("value") or {}
        lo, hi = (v.get("minValue"), v.get("maxValue")) if isinstance(v, dict) else (v, None)
        if lo or hi:
            salary = f"{sal.get('currency', '')} {lo or ''}{' - ' + str(hi) if hi else ''}".strip()
    host = urlparse(page_url).netloc.lower()
    return Job(
        source="careers", source_id=f"{host}-{hashlib.sha1(str(url).encode()).hexdigest()[:16]}", title=title,
        company=str(company)[:120], location=place, url=str(url), description=clean_html(str(p.get("description") or "")),
        salary=salary, posted=str(p.get("datePosted") or ""), remote=remote,
    )


CAREERS_MAX_REDIRECTS = 4


def _check_public(url: str) -> None:
    """Refuse links to private, loopback or metadata addresses (users type careers URLs). Same rule as
    jobpage.get, which every pasted job link already goes through."""
    from .jobpage import JobPageError, _check_url

    try:
        _check_url(url)
    except JobPageError as e:
        raise ValueError(f"Can't read this careers page: {e}") from e


def _careers_get(url: str) -> requests.Response:
    """GET a careers page, checking the address on every redirect hop."""
    for _ in range(CAREERS_MAX_REDIRECTS + 1):
        _check_public(url)
        r = _get(url, allow_redirects=False)
        loc = getattr(r, "headers", {}).get("Location") if getattr(r, "status_code", 200) in (301, 302, 303, 307, 308) else None
        if not loc:
            return r
        url = urljoin(url, loc)
    raise ValueError("Too many redirects on this careers page")


def fetch_careers_page(url: str) -> list[Job]:
    """Jobs from a company's own careers page, read from the schema.org JobPosting data careers sites publish for
    Google's job search. Reads the page, and when it only lists jobs, up to CAREERS_MAX_PAGES of its job pages on
    the same site. Honours robots.txt and waits between requests."""
    _check_public(url)
    rp = _robots(url)
    agent = HEADERS["User-Agent"]
    if not rp.can_fetch(agent, url):
        raise ValueError("robots.txt doesn't allow reading this careers page")
    page = _careers_get(url).text
    jobs = {j.key: j for j in (_posting_job(p, url) for b in _ld_blocks(page) for p in _postings(b)) if j}
    if not jobs:
        host = urlparse(url).netloc
        links = []
        for href in re.findall(r'href=["\']([^"\'#]+)["\']', page):
            full = urljoin(url, html.unescape(href))
            if urlparse(full).netloc == host and JOB_LINK.search(urlparse(full).path) and full.rstrip("/") != url.rstrip("/"):
                if full not in links:
                    links.append(full)
        for link in links[:CAREERS_MAX_PAGES]:
            if not rp.can_fetch(agent, link):
                continue
            time.sleep(CAREERS_DELAY)
            try:
                sub = _careers_get(link).text
            except (requests.RequestException, ValueError):
                continue
            for b in _ld_blocks(sub):
                for p in _postings(b):
                    j = _posting_job(p, link)
                    if j:
                        jobs[j.key] = j
    return list(jobs.values())


# ================================================================== recognising a careers link
WORKDAY = re.compile(r"(^|\.)myworkdayjobs\.com$|(^|\.)myworkdaysite\.com$", re.I)


def detect_board(url: str) -> tuple[str, str]:
    """(system, id) for a careers link: ("greenhouse", "stripe"), ("smartrecruiters", "Freshworks"),
    ("careers", "<url>") for any other site. Raises ValueError for links ApplyAlter can't read."""
    raw = (url or "").strip()
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    u = urlparse(raw)
    host, parts = u.netloc.lower(), [p for p in u.path.split("/") if p]
    if not host or "." not in host:
        raise ValueError("That doesn't look like a link.")
    if WORKDAY.search(host):
        raise ValueError("Workday career sites block automated reading, so ApplyAlter can't follow them.")
    if re.search(r"(^|\.)(linkedin|naukri|indeed|foundit|glassdoor|instahyre|cutshort|wellfound|internshala|apna)\.",
                 host):
        raise ValueError("That job site doesn't allow other apps to read it. Save its jobs with the extension instead.")
    if host.endswith("greenhouse.io") and parts:
        slug = parts[1] if parts[0] in ("v1", "boards", "embed") and len(parts) > 1 else parts[0]
        return "greenhouse", slug.lower()
    if host in ("jobs.lever.co", "jobs.eu.lever.co", "api.lever.co") and parts:
        return "lever", (parts[2] if parts[0] == "v0" and len(parts) > 2 else parts[0]).lower()
    if host == "jobs.ashbyhq.com" and parts:
        return "ashby", parts[0].lower()
    if host.endswith(".recruitee.com"):
        return "recruitee", host.split(".")[0]
    if host in ("careers.smartrecruiters.com", "jobs.smartrecruiters.com") and parts:
        return "smartrecruiters", parts[0]
    if host == "apply.workable.com" and parts:
        return "workable", parts[0].lower()
    if host.endswith(".workable.com") and host.count(".") == 2:
        return "workable", host.split(".")[0]
    if re.search(r"\.zohorecruit\.(com|in|eu|com\.au)$", host):
        site = parts[1] if len(parts) > 1 and parts[0] == "jobs" else "Careers"
        return "zoho", f"{host}/jobs/{site}"
    return "careers", u._replace(fragment="").geturl()


BOARD_FETCHERS = {"greenhouse": fetch_greenhouse, "lever": fetch_lever, "ashby": fetch_ashby,
                  "recruitee": fetch_recruitee}
# Everything the shared company catalog can read (agent/catalog.py), by system.
CATALOG_FETCHERS = {**BOARD_FETCHERS, "smartrecruiters": fetch_smartrecruiters, "workable": fetch_workable,
                    "zoho": fetch_zoho, "careers": fetch_careers_page}


# ================================================================== planning
USER_BOARDS = ("greenhouse", "lever", "ashby", "recruitee", "smartrecruiters", "workable", "careers")
CASE_SENSITIVE = {"smartrecruiters"}  # "Freshworks" and "freshworks" are different SmartRecruiters companies


def _companies(src: dict, board: str) -> list[str]:
    """The user's own companies on one system (ApplyAlter's built-in list is read through the catalog)."""
    seen, out = set(), []
    for c in src.get(f"{board}_companies") or []:
        c = c.strip()
        if board == "careers":
            try:
                system, c = detect_board(c)
            except ValueError:
                continue
            if system != "careers":
                continue
        else:
            c = c if board in CASE_SENSITIVE else c.lower()
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,80}", c):
                continue
        if c not in seen:
            seen.add(c)
            out.append(c)
    return out


# One spelling per city, so everybody's search for it is the same one. "Delhi NCR" found 8 jobs where "Delhi" finds
# hundreds: job sites don't know the word.
_CITY = {"bengaluru": "Bangalore", "gurugram": "Gurgaon", "delhi ncr": "Delhi", "delhi/ncr": "Delhi", "delhi-ncr": "Delhi",
         "ncr": "Delhi", "new delhi": "Delhi", "bombay": "Mumbai", "madras": "Chennai", "calcutta": "Kolkata",
         "thiruvananthapuram": "Trivandrum", "cochin": "Kochi", "mysuru": "Mysore"}


def plan(cfg: dict, keys: SourceKeys) -> tuple[list[Query], list[str]]:
    """Queries for this user's settings, plus notes about sources skipped for missing keys. All of them, the most wanted
    first; how many of a limited source really go out in one run is jobpool.PER_RUN's business."""
    from . import roles
    s, src = cfg["search"], cfg["sources"]
    keywords = roles.search_terms(s.get("keywords", []))
    locations = list(dict.fromkeys(_CITY.get(loc.strip().lower(), loc.strip()) for loc in s.get("locations", [])
                                   if loc.strip() and loc.strip().lower() != "remote"))
    remote_ok = s.get("remote_ok")
    queries: list[Query] = []
    notes: list[str] = []

    def add(key, source, fn, *args, ttl=12, since=False):
        queries.append(Query(key=key, source=source, run=lambda: fn(*args), ttl_hours=ttl,
                             run_since=(lambda days: fn(*args, days=days)) if since else None))

    if remote_ok:
        # The same few requests for every user, whatever their roles.
        if src.get("remotive"):
            add("remotive:latest", "remotive", fetch_remotive)
        if src.get("remoteok"):
            add("remoteok:latest", "remoteok", fetch_remoteok)
        if src.get("jobicy"):
            for place in JOBICY_PLACES:
                add(f"jobicy:geo:{place or 'all'}", "jobicy", fetch_jobicy, place)
        if src.get("himalayas"):
            for kw in keywords:
                add(f"himalayas:in:{kw}", "himalayas", fetch_himalayas, kw, ttl=24)
        if src.get("weworkremotely"):
            for cat in WWR_CATEGORIES:
                add(f"weworkremotely:{cat}", "weworkremotely", fetch_weworkremotely, cat)
        if src.get("arbeitnow"):
            add("arbeitnow:latest", "arbeitnow", fetch_arbeitnow)
    if src.get("hackernews", True):
        add("hackernews:latest", "hackernews", fetch_hn_hiring, ttl=24)

    places = locations + (["remote"] if remote_ok else [])
    adz = src.get("adzuna") or {}
    if adz.get("enabled"):
        if keys.adzuna_app_id and keys.adzuna_app_key:
            country = adz.get("country", "in")
            for kw in keywords:
                for loc in locations or [""]:
                    add(f"adzuna:{country}:{kw}:{loc.lower()}", "adzuna", fetch_adzuna, kw, loc, country,
                        keys.adzuna_app_id, keys.adzuna_app_key, ttl=24, since=True)
        else:
            notes.append("Adzuna skipped: the admin has not added Adzuna keys yet.")

    if src.get("jooble"):
        if keys.jooble_key:
            for kw in keywords:
                for loc in locations or [""]:
                    add(f"jooble:{kw}:{loc.lower()}", "jooble", fetch_jooble, kw, loc, keys.jooble_key, ttl=24)
        else:
            notes.append("Jooble skipped: no Jooble key on this server.")

    if src.get("careerjet", True):
        if keys.careerjet_affid:
            for kw in keywords:
                for loc in locations or [""]:
                    add(f"careerjet:{kw}:{loc.lower()}", "careerjet", fetch_careerjet, kw, loc, keys.careerjet_affid,
                        keys.site_url or "", ttl=24)
        else:
            notes.append("Careerjet skipped: the admin has not added a Careerjet key yet.")

    if src.get("jsearch"):  # "Google Jobs": JSearch (with job descriptions) and/or DataForSEO (more searches)
        def phrase(kw: str, place: str) -> str:
            return f"remote {kw}" if place == "remote" else (f"{kw} in {place}" if place else f"{kw} India")

        combos = [phrase(kw, p) for kw in keywords for p in places or [""]]
        if keys.jsearch_key:
            country = (adz.get("country") or "in").lower()
            for q in combos:
                add(f"jsearch:{country}:{q.lower()}", "jsearch", fetch_jsearch, q, country, keys.jsearch_key, ttl=24, since=True)
        if keys.dataforseo_login and keys.dataforseo_password:
            for q in combos:
                add(f"dataforseo:in:{q.lower()}", "dataforseo", fetch_dataforseo, q, keys.dataforseo_login,
                    keys.dataforseo_password, ttl=24)
        if not keys.jsearch_key and not (keys.dataforseo_login and keys.dataforseo_password):
            notes.append("Google Jobs skipped: the admin has not added a JSearch or DataForSEO key yet.")

    for board in USER_BOARDS:
        fn = CATALOG_FETCHERS[board]
        for company in _companies(src, board):
            # the same key as the catalog's read of this company, so one read serves both
            add(f"catalog:{board}:{company}", board, fn, company, ttl=20)

    return queries, notes
