"""Job sources. All of these are free APIs - no scraping of LinkedIn/Naukri."""
from __future__ import annotations

import html
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import requests

log = logging.getLogger(__name__)

TIMEOUT = 20
HEADERS = {"User-Agent": "job-hunting-agent/0.1"}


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


def _too_old(posted: str, max_days: int) -> bool:
    if not posted or not max_days:
        return False
    try:
        dt = datetime.fromisoformat(posted.replace("Z", "+00:00"))
    except ValueError:
        return False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt < datetime.now(timezone.utc) - timedelta(days=max_days)


# ---------------------------------------------------------------- Remotive
def fetch_remotive(keywords: list[str], max_days: int) -> list[Job]:
    jobs: dict[str, Job] = {}
    for kw in keywords:
        r = requests.get(
            "https://remotive.com/api/remote-jobs",
            params={"search": kw, "limit": 100},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        r.raise_for_status()
        for j in r.json().get("jobs", []):
            posted = j.get("publication_date", "")
            if _too_old(posted, max_days):
                continue
            job = Job(
                source="remotive",
                source_id=str(j["id"]),
                title=j.get("title", ""),
                company=j.get("company_name", ""),
                location=j.get("candidate_required_location", "") or "Remote",
                url=j.get("url", ""),
                description=clean_html(j.get("description")),
                salary=j.get("salary", "") or "",
                posted=posted,
                remote=True,
            )
            jobs[job.key] = job
    return list(jobs.values())


# ---------------------------------------------------------------- RemoteOK
def _tag(keyword: str) -> str:
    return keyword.lower().replace(".", "").replace(" ", "-")


def fetch_remoteok(keywords: list[str], max_days: int) -> list[Job]:
    """https://remoteok.com/api - free, no key. Their terms ask for a link back (job URL)."""
    jobs: dict[str, Job] = {}
    for kw in keywords:
        r = requests.get("https://remoteok.com/api", params={"tag": _tag(kw)},
                         headers=HEADERS, timeout=TIMEOUT)
        r.raise_for_status()
        for j in r.json()[1:]:  # first item is a legal notice
            posted = j.get("date", "")
            if _too_old(posted, max_days):
                continue
            smin, smax = j.get("salary_min"), j.get("salary_max")
            job = Job(
                source="remoteok",
                source_id=str(j["id"]),
                title=j.get("position", ""),
                company=j.get("company", ""),
                location=j.get("location", "") or "Remote",
                url=j.get("url", ""),
                description=clean_html(j.get("description")),
                salary=f"${smin:,} - ${smax:,}" if smin and smax else "",
                posted=posted,
                remote=True,
            )
            jobs[job.key] = job
    return list(jobs.values())


# ---------------------------------------------------------------- Jobicy
def fetch_jobicy(keywords: list[str], max_days: int) -> list[Job]:
    """https://jobicy.com/jobs-rss-feed - free, no key."""
    jobs: dict[str, Job] = {}
    for kw in keywords:
        r = requests.get("https://jobicy.com/api/v2/remote-jobs",
                         params={"count": 50, "tag": kw}, headers=HEADERS, timeout=TIMEOUT)
        r.raise_for_status()
        for j in r.json().get("jobs", []):
            posted = j.get("pubDate", "")
            if _too_old(posted, max_days):
                continue
            job = Job(
                source="jobicy",
                source_id=str(j["id"]),
                title=clean_html(j.get("jobTitle")),
                company=j.get("companyName", ""),
                location=j.get("jobGeo", "") or "Remote",
                url=j.get("url", ""),
                description=clean_html(j.get("jobDescription") or j.get("jobExcerpt")),
                posted=posted,
                remote=True,
            )
            jobs[job.key] = job
    return list(jobs.values())


# ---------------------------------------------------------------- Adzuna
def fetch_adzuna(keywords: list[str], locations: list[str], country: str, max_days: int,
                 app_id: str | None, app_key: str | None) -> list[Job]:
    if not app_id or not app_key:
        log.warning("[adzuna] skipped: add your Adzuna keys in Settings")
        return []
    jobs: dict[str, Job] = {}
    for kw in keywords:
        for loc in locations or [""]:
            params = {
                "app_id": app_id,
                "app_key": app_key,
                "what": kw,
                "results_per_page": 50,
                "max_days_old": max_days or 30,
                "content-type": "application/json",
            }
            if loc:
                params["where"] = loc
            r = requests.get(
                f"https://api.adzuna.com/v1/api/jobs/{country}/search/1",
                params=params,
                headers=HEADERS,
                timeout=TIMEOUT,
            )
            if r.status_code != 200:
                log.warning(f"[adzuna] '{kw}' in '{loc}': HTTP {r.status_code}")
                continue
            for j in r.json().get("results", []):
                smin, smax = j.get("salary_min"), j.get("salary_max")
                salary = f"{int(smin):,} - {int(smax):,}" if smin and smax else ""
                job = Job(
                    source="adzuna",
                    source_id=str(j["id"]),
                    title=clean_html(j.get("title")),
                    company=(j.get("company") or {}).get("display_name", ""),
                    location=(j.get("location") or {}).get("display_name", ""),
                    url=j.get("redirect_url", ""),
                    description=clean_html(j.get("description")),
                    salary=salary,
                    posted=j.get("created", ""),
                )
                jobs[job.key] = job
    return list(jobs.values())


# ---------------------------------------------------------------- Greenhouse
def fetch_greenhouse(companies: list[str]) -> list[Job]:
    out = []
    for c in companies:
        r = requests.get(
            f"https://boards-api.greenhouse.io/v1/boards/{c}/jobs",
            params={"content": "true"},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        if r.status_code != 200:
            log.warning(f"[greenhouse] {c}: HTTP {r.status_code}")
            continue
        for j in r.json().get("jobs", []):
            loc = (j.get("location") or {}).get("name", "")
            out.append(Job(
                source="greenhouse",
                source_id=f"{c}-{j['id']}",
                title=j.get("title", ""),
                company=c,
                location=loc,
                url=j.get("absolute_url", ""),
                description=clean_html(j.get("content")),
                posted=j.get("updated_at", ""),
                remote="remote" in loc.lower(),
            ))
    return out


# ---------------------------------------------------------------- Lever
def fetch_lever(companies: list[str]) -> list[Job]:
    out = []
    for c in companies:
        r = requests.get(
            f"https://api.lever.co/v0/postings/{c}",
            params={"mode": "json"},
            headers=HEADERS,
            timeout=TIMEOUT,
        )
        if r.status_code != 200:
            log.warning(f"[lever] {c}: HTTP {r.status_code}")
            continue
        for j in r.json():
            cats = j.get("categories") or {}
            loc = cats.get("location", "") or ""
            created = j.get("createdAt")
            posted = (
                datetime.fromtimestamp(created / 1000, tz=timezone.utc).isoformat()
                if created else ""
            )
            out.append(Job(
                source="lever",
                source_id=f"{c}-{j['id']}",
                title=j.get("text", ""),
                company=c,
                location=loc,
                url=j.get("hostedUrl", ""),
                description=j.get("descriptionPlain", "") or clean_html(j.get("description")),
                posted=posted,
                remote="remote" in loc.lower() or j.get("workplaceType") == "remote",
            ))
    return out


def fetch_all(cfg: dict, adzuna_creds: tuple[str | None, str | None] = (None, None)) -> list[Job]:
    s, src = cfg["search"], cfg["sources"]
    max_days = s.get("max_job_age_days", 7)
    all_jobs: list[Job] = []

    def run(name, fn, *args):
        try:
            jobs = fn(*args)
            log.info(f"[{name}] {len(jobs)} jobs fetched")
            all_jobs.extend(jobs)
        except requests.RequestException as e:
            log.warning(f"[{name}] failed: {e}")

    if src.get("remotive") and s.get("remote_ok"):
        run("remotive", fetch_remotive, s["keywords"], max_days)
    if src.get("remoteok") and s.get("remote_ok"):
        run("remoteok", fetch_remoteok, s["keywords"], max_days)
    if src.get("jobicy") and s.get("remote_ok"):
        run("jobicy", fetch_jobicy, s["keywords"], max_days)
    adz = src.get("adzuna") or {}
    if adz.get("enabled"):
        run("adzuna", fetch_adzuna, s["keywords"], s.get("locations", []), adz.get("country", "in"),
            max_days, *adzuna_creds)
    if src.get("greenhouse_companies"):
        run("greenhouse", fetch_greenhouse, src["greenhouse_companies"])
    if src.get("lever_companies"):
        run("lever", fetch_lever, src["lever_companies"])
    return all_jobs
