"""The company catalog: companies whose own career boards ApplyAlter reads every day, once, for all users.

Why a catalog: reading a company's board per user doesn't scale (a few hundred companies x every user's run).
Instead a daily sweep reads each company once into the shared job pool, and a user's run only searches the pool
for jobs that fit (title or keyword, and a place in India or remote). The sweep has a time budget; companies read
longest ago go first, so a big catalog is covered over a few days when needed.

Systems: greenhouse, lever, ashby, recruitee, smartrecruiters, workable (their public job board APIs), zoho (the
job data in a Zoho Recruit career page), and
"careers" (a company's own careers page, read from the schema.org JobPosting data it publishes; works only where
that data is in the page itself). Workday sites block automated reading and are never added.

Admins add companies by pasting a careers link (Admin -> AI & Job sources -> Company catalog); the system is
recognised from the link (sources.detect_board).

Growing the catalog without guessing:
  * seed batches (SEED_BATCHES): companies checked live to have India roles. A new batch is added to existing
    databases once; a company the admin removed is remembered (REMOVED_KEY) and never added back.
  * discovery (discover()): Google results (Serper.dev, the admin's key) for public ATS boards that mention
    Indian cities. Each found board is read once; only boards with at least one job in India, or a remote one that
    says India / Asia / worldwide is fine, are kept. The others are remembered for REJECT_DAYS so they aren't read
    again and again.
  * the checked list (known_boards.json, add_known()): boards read live that had such a job. Never added by itself:
    the admin adds KNOWN_STEP at a time, because the server is small. Many of these companies hire all over the
    world, so only their jobs someone in India could take go into the shared pool (_fetch).
"""
from __future__ import annotations

import json
import logging
import re
import threading
import time
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path

from . import db, jobpool
from .prefilter import maybe_open_to_india, open_to_india
from .sources import (BUILTIN_COMPANIES, CATALOG_FETCHERS, BOARD_INFO, Job, Query, company_name, detect_board)

log = logging.getLogger(__name__)

SWEEP_BUDGET_S = 20 * 60   # one daily sweep reads companies for at most this long
SWEEP_EVERY_H = 20         # a company is read again after this long
SWEEP_CHUNK = 12           # companies per batch (read in parallel by jobpool.collect)
FRESH_DAYS = 3             # a user's run uses catalog jobs read in the last few days
MAX_JOBS_PER_RUN = 3000    # most catalog jobs one run looks at (newest first)
SEEDED_KEY = "catalog_seeded_v1"          # batch 1 (older databases)
BATCHES_KEY = "catalog_seed_batches"       # list of seed batch numbers already added
REMOVED_KEY = "catalog_removed"            # ["system:ident", ...] the admin removed: never seeded again
REJECTED_KEY = "catalog_discovery_rejected"  # {"system:ident": iso date} boards with no India jobs
DISCOVERY_KEY = "catalog_last_discovery"   # the last discovery run's report
DISCOVERY_EVERY_DAYS = 7
REJECT_DAYS = 30
DISCOVERY_MAX_NEW = 60                     # boards read (validated) per discovery run
KNOWN_FILE = Path(__file__).with_name("known_boards.json")
KNOWN_STEP = 50                            # boards added per click: watch the server, then add more
DISCOVERY_SYSTEMS = {"greenhouse", "lever", "ashby", "workable", "smartrecruiters", "recruitee", "zoho"}
AUTO_SWEEP = True          # the daily pass reads the catalog first (tests switch it off: no network in tests)

# Companies checked live (30 Nov 2026) to have open roles in India on a board ApplyAlter can read, on top of
# sources.BUILTIN_COMPANIES. (name, system, id)
EXTRA_SEED: list[tuple[str, str, str]] = [
    ("Swiggy", "smartrecruiters", "Swiggy"),
    ("Freshworks", "smartrecruiters", "Freshworks"),
    ("Unacademy", "smartrecruiters", "Unacademy"),
    ("Cars24", "smartrecruiters", "Cars24"),
    ("NoBroker", "smartrecruiters", "NoBroker"),
    ("Upstox", "smartrecruiters", "Upstox"),
    ("Whatfix", "smartrecruiters", "Whatfix"),
    ("Lendingkart", "smartrecruiters", "Lendingkart"),
    ("InterviewBit", "smartrecruiters", "InterviewBit"),
    ("Observe.AI", "greenhouse", "observeai"),
    ("Binance", "greenhouse", "binance"),
    ("Thoughtworks", "ashby", "thoughtworks"),
    ("Snowflake", "ashby", "snowflake"),
    ("SpotDraft", "ashby", "spotdraft"),
]
# Checked live (6 Dec 2026): each had 2+ open roles located in India.
SEED_V2: list[tuple[str, str, str]] = [
    ("Razorpay", "greenhouse", "razorpaysoftwareprivatelimited"),
    ("Truecaller", "greenhouse", "truecaller"),
    ("Tekion", "ashby", "tekion"),
    ("Zenoti", "greenhouse", "zenoti"),
    ("Netskope", "greenhouse", "netskope"),
    ("Agoda", "greenhouse", "agoda"),
    ("Glance", "greenhouse", "glance"),
    ("Datadog", "greenhouse", "datadog"),
    ("Commvault", "greenhouse", "commvault"),
    ("Bureau", "ashby", "bureau"),
    ("Zinier", "greenhouse", "zinier"),
    ("Turing", "greenhouse", "turing"),
    ("Pocket FM", "lever", "pocketfm"),
]


def _seed_batches() -> dict[int, list[tuple[str, str, str]]]:
    return {1: [(company_name(c), board, c) for board, cs in BUILTIN_COMPANIES.items() for c in cs] + EXTRA_SEED,
            2: SEED_V2}

_sweeping = threading.Lock()
LAST_SWEEP: dict | None = None


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def query_key(system: str, ident: str) -> str:
    return f"catalog:{system}:{ident}"


def page_url(system: str, ident: str) -> str:
    return BOARD_INFO.get(system, {}).get("page", "{}").format(ident)


def ensure_seed(conn) -> int:
    """Add each seed batch that this database doesn't have yet, once. Companies an admin removed stay removed."""
    done = set(db.get_setting(conn, BATCHES_KEY) or [])
    if db.get_setting(conn, SEEDED_KEY):
        done.add(1)  # seeded before batches existed
    todo = {b: rows for b, rows in _seed_batches().items() if b not in done}
    if not todo:
        return 0
    removed = set(db.get_setting(conn, REMOVED_KEY) or [])
    n = 0
    for rows in todo.values():
        for name, system, ident in rows:
            if f"{system}:{ident}" in removed:
                continue
            cur = conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES (?, ?, ?, ?) "
                               "ON CONFLICT DO NOTHING", (name, system, ident, _now()))
            n += max(cur.rowcount, 0)
    db.set_setting(conn, BATCHES_KEY, sorted(done | set(todo)))
    conn.commit()
    return n


def listing(conn) -> list[dict]:
    rows = conn.execute("SELECT * FROM company_catalog ORDER BY active DESC, name").fetchall()
    return [{**dict(r), "active": bool(r["active"]), "url": page_url(r["system"], r["ident"])} for r in rows]


def summary(conn) -> dict:
    rows = conn.execute("SELECT system, COUNT(*) AS n, SUM(COALESCE(last_india_jobs, 0)) AS india "
                        "FROM company_catalog WHERE active = 1 GROUP BY system").fetchall()
    by = {r["system"]: {"companies": int(r["n"]), "india_jobs": int(r["india"] or 0)} for r in rows}
    return {"companies": sum(v["companies"] for v in by.values()), "india_jobs": sum(v["india_jobs"] for v in by.values()),
            "by_system": by, "last_sweep": LAST_SWEEP}


class CatalogError(ValueError):
    pass


def add(conn, url: str, name: str = "", admin_id: int | None = None) -> dict:
    """Add a company from its careers link. Reads it once now, so the admin sees at once whether it works."""
    try:
        system, ident = detect_board(url)
    except ValueError as e:
        raise CatalogError(str(e)) from e
    name = (name or "").strip()[:120] or (company_name(ident) if system != "careers" else re.sub(
        r"^www\.", "", re.sub(r"^https?://", "", ident).split("/")[0]))
    if conn.execute("SELECT 1 FROM company_catalog WHERE system = ? AND ident = ?", (system, ident)).fetchone():
        raise CatalogError("That company is already in the catalog.")
    cur = conn.execute("INSERT INTO company_catalog (name, system, ident, added_by, created_at) VALUES (?, ?, ?, ?, ?)",
                       (name, system, ident, admin_id, _now()))
    conn.commit()
    row_id = cur.lastrowid
    _read(conn, [dict(conn.execute("SELECT * FROM company_catalog WHERE id = ?", (row_id,)).fetchone())])
    return dict(conn.execute("SELECT * FROM company_catalog WHERE id = ?", (row_id,)).fetchone())


def set_active(conn, row_id: int, active: bool) -> bool:
    cur = conn.execute("UPDATE company_catalog SET active = ? WHERE id = ?", (int(bool(active)), row_id))
    conn.commit()
    return cur.rowcount > 0


def remove(conn, row_id: int) -> bool:
    row = conn.execute("SELECT system, ident FROM company_catalog WHERE id = ?", (row_id,)).fetchone()
    if not row:
        return False
    conn.execute("DELETE FROM company_catalog WHERE id = ?", (row_id,))
    removed = set(db.get_setting(conn, REMOVED_KEY) or [])
    db.set_setting(conn, REMOVED_KEY, sorted(removed | {f"{row['system']}:{row['ident']}"}))
    conn.execute("DELETE FROM fetch_cache WHERE query_key = ?", (query_key(row["system"], row["ident"]),))
    conn.commit()
    return True


@lru_cache(maxsize=1)
def known_boards() -> dict[tuple[str, str], str]:
    """The checked list: (system, ident) -> company name, best first (most jobs open to India)."""
    data = json.loads(KNOWN_FILE.read_text(encoding="utf-8"))
    return {(system, ident): name for name, system, ident in data["boards"]}


def _known_left(conn) -> list[tuple[str, str, str]]:
    """Boards of the checked list that aren't in the catalog and that no admin removed."""
    skip = {f"{r['system']}:{r['ident']}".lower() for r in conn.execute("SELECT system, ident FROM company_catalog")}
    skip |= {str(k).lower() for k in db.get_setting(conn, REMOVED_KEY) or []}
    return [(name, system, ident) for (system, ident), name in known_boards().items()
            if f"{system}:{ident}".lower() not in skip]


def known_status(conn) -> dict:
    return {"total": len(known_boards()), "left": len(_known_left(conn)), "step": KNOWN_STEP}


def add_known(conn, count: int = KNOWN_STEP) -> list[str]:
    """Add the next `count` boards of the checked list. The next sweep reads them first (never read yet)."""
    added = []
    for name, system, ident in _known_left(conn)[:max(0, count)]:
        cur = conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES (?, ?, ?, ?) "
                           "ON CONFLICT DO NOTHING", (name, system, ident, _now()))
        if cur.rowcount > 0:
            added.append(name)
    conn.commit()
    return added


def _fetch(system: str, ident: str) -> list[Job]:
    jobs = CATALOG_FETCHERS[system](ident)
    if (system, ident) in known_boards():
        jobs = [j for j in jobs if maybe_open_to_india(j)]
    return jobs


def _read(conn, rows: list[dict], *, open_conn=None) -> int:
    """Read these companies' boards now (in parallel) into the shared pool and record what each had."""
    queries = [Query(key=query_key(r["system"], r["ident"]), source=r["system"],
                     run=(lambda s=r["system"], i=r["ident"]: _fetch(s, i)), ttl_hours=SWEEP_EVERY_H)
               for r in rows if r["system"] in CATALOG_FETCHERS]
    res = jobpool.collect(conn, queries, open_conn=open_conn)
    failed = {e.split(": ", 1)[0]: e.split(": ", 1)[1] if ": " in e else e for e in res.errors}
    now = _now()
    c = open_conn() if conn is None and open_conn else conn
    try:
        for r in rows:
            key = query_key(r["system"], r["ident"])
            if key in failed:
                c.execute("UPDATE company_catalog SET last_fetched_at = ?, last_error = ? WHERE id = ?",
                          (now, failed[key][:300], r["id"]))
                continue
            cached = c.execute("SELECT job_keys FROM fetch_cache WHERE query_key = ?", (key,)).fetchone()
            keys = json.loads(cached["job_keys"]) if cached else []
            jobs = jobpool._load(c, keys) if keys else []
            c.execute("UPDATE company_catalog SET last_fetched_at = ?, last_jobs = ?, last_india_jobs = ?, last_error = NULL "
                      "WHERE id = ?", (now, len(jobs), sum(maybe_open_to_india(j) for j in jobs), r["id"]))
        c.commit()
    finally:
        if conn is None and c is not None:
            c.close()
    return len(queries)


def sweep(budget_s: int = SWEEP_BUDGET_S, force: bool = False, on_progress=None) -> dict | None:
    """Read the companies due for a read, oldest first, until the time budget runs out. None if one is running.

    Uses short-lived DB connections per batch so slow HTTP board fetches never pin a pooled connection."""
    global LAST_SWEEP
    if not _sweeping.acquire(blocking=False):
        return None
    started, t0, done, failed = _now(), time.monotonic(), 0, 0
    try:
        conn = db.connect()
        try:
            ensure_seed(conn)
            cutoff = (datetime.now() - timedelta(hours=0 if force else SWEEP_EVERY_H)).isoformat(timespec="seconds")
            due = [dict(r) for r in conn.execute(
                "SELECT * FROM company_catalog WHERE active = 1 AND (last_fetched_at IS NULL OR last_fetched_at < ?) "
                "ORDER BY CASE WHEN last_fetched_at IS NULL THEN 0 ELSE 1 END, last_fetched_at", (cutoff,)).fetchall()]
        finally:
            conn.close()

        if on_progress:
            on_progress(0, len(due), [r["name"] for r in due[:SWEEP_CHUNK]])

        for i in range(0, len(due), SWEEP_CHUNK):
            if time.monotonic() - t0 > budget_s:
                break
            chunk = due[i:i + SWEEP_CHUNK]
            if force:  # read now even if the shared cache is fresh
                c = db.connect()
                try:
                    c.execute(f"DELETE FROM fetch_cache WHERE query_key IN ({','.join('?' * len(chunk))})",
                              [query_key(r["system"], r["ident"]) for r in chunk])
                    c.commit()
                finally:
                    c.close()
            try:
                _read(None, chunk, open_conn=db.connect)
            except Exception:  # noqa: BLE001 - one bad batch must not stop the sweep
                log.exception("catalog sweep batch failed")
                failed += len(chunk)
                continue
            done += len(chunk)
            if on_progress:
                nxt = due[i + SWEEP_CHUNK:i + 2 * SWEEP_CHUNK]
                on_progress(done, len(due), [r["name"] for r in nxt])
        LAST_SWEEP = {"started_at": started, "finished_at": _now(), "companies_read": done, "due": len(due),
                      "failed_batches": failed, "seconds": round(time.monotonic() - t0)}
        log.info("Catalog sweep: %s", LAST_SWEEP)
        return LAST_SWEEP
    finally:
        _sweeping.release()


def sweep_in_background(force: bool = False) -> bool:
    if _sweeping.locked():
        return False
    threading.Thread(target=sweep, kwargs={"force": force}, daemon=True, name="catalog-sweep").start()
    return True


def is_sweeping() -> bool:
    return _sweeping.locked()


def jobs_for(conn, cfg: dict) -> list[Job]:
    """The catalog jobs worth this user's prefilter: read recently, in India or remote (or one of the user's
    cities), whose title (or, without required title words, title or description) has one of the user's search
    words. Done in SQL, so a big catalog never loads into memory."""
    s = cfg.get("search") or {}
    words = [w.strip() for w in (s.get("title_must_include") or []) if w.strip()]
    in_title_only = bool(words)
    words = words or [w.strip() for w in (s.get("keywords") or []) if w.strip()]
    if not words:
        return []
    systems = [r["system"] for r in conn.execute("SELECT DISTINCT system FROM company_catalog WHERE active = 1")]
    if not systems:
        return []
    since = (datetime.now() - timedelta(days=FRESH_DAYS)).isoformat(timespec="seconds")
    params: list = [*systems, since]
    word_sql = []
    for w in words[:20]:
        like = f"%{w.lower()}%"
        word_sql.append("LOWER(title) LIKE ?" if in_title_only else "(LOWER(title) LIKE ? OR LOWER(description) LIKE ?)")
        params += [like] if in_title_only else [like, like]
    places = ["india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "delhi", "gurgaon", "gurugram",
              "noida", "chennai", "kolkata", "ahmedabad"] + [c.strip().lower() for c in s.get("locations") or [] if c.strip()]
    place_sql = ["LOWER(location) LIKE ?" for _ in places]
    params += [f"%{p}%" for p in places]
    remote_sql = " OR remote = 1 OR LOWER(location) LIKE '%remote%'" if s.get("remote_ok") else ""
    rows = conn.execute(
        f"SELECT * FROM job_pool WHERE source IN ({','.join('?' * len(systems))}) AND fetched_at >= ? "
        f"AND ({' OR '.join(word_sql)}) AND ({' OR '.join(place_sql)}{remote_sql}) "
        f"ORDER BY first_seen DESC LIMIT {MAX_JOBS_PER_RUN}", params).fetchall()
    # Board jobs carry the board's id as company ("razorpaysoftwareprivatelimited"): use the catalog's name.
    names = {(r["system"], str(r["ident"]).lower()): r["name"]
             for r in conn.execute("SELECT system, ident, name FROM company_catalog WHERE active = 1")}
    jobs = [jobpool._row_to_job(r) for r in rows]
    for j in jobs:
        j.company = names.get((j.source, (j.company or "").lower())) or j.company
    return jobs


# ------------------------------------------------------------------ discovery (Serper.dev, the admin's key)
DISCOVERY_QUERIES = [
    'site:jobs.lever.co ("India" OR "Bengaluru" OR "Bangalore" OR "Pune" OR "Hyderabad" OR "Gurugram" OR "Mumbai")',
    'site:job-boards.greenhouse.io ("India" OR "Bengaluru" OR "Bangalore" OR "Hyderabad" OR "Pune")',
    'site:boards.greenhouse.io ("India" OR "Bengaluru" OR "Bangalore" OR "Hyderabad")',
    'site:jobs.ashbyhq.com ("India" OR "Bengaluru" OR "Bangalore" OR "Remote India")',
    'site:apply.workable.com ("India" OR "Bengaluru" OR "Mumbai" OR "Pune")',
    'site:careers.smartrecruiters.com ("India" OR "Bengaluru" OR "Hyderabad")',
    'site:jobs.smartrecruiters.com ("India" OR "Bengaluru" OR "Hyderabad")',
    'site:recruitee.com ("India" OR "Bengaluru")',
    'site:zohorecruit.in/jobs',
    'site:zohorecruit.com/jobs ("India" OR "Bengaluru" OR "Bangalore" OR "Hyderabad" OR "Pune" OR "Chennai")',
]
DISCOVERY_PAGES = 3          # Serper result pages per query (10 results each)
_discovering = threading.Lock()


def discovery_status(conn) -> dict:
    return {"running": _discovering.locked(), "last": db.get_setting(conn, DISCOVERY_KEY)}


def name_from_title(title: str) -> str:
    """The company in a Google result title for an ATS page, or "".
    "Job Application for SDE II at Razorpay" / "SDE II @ Tekion" / "Jobs at Glance" -> the company;
    "Pocket FM - Backend Engineer" (Lever) -> the part before the dash."""
    t = re.sub(r"\s*[|–—]\s*(Lever|Greenhouse|Ashby|Workable|SmartRecruiters|Recruitee|Zoho Recruit).*$", "", title or "",
               flags=re.I).strip()
    m = re.search(r"(?:\bat|@)\s+([^@|]{2,60}?)\s*$", t)
    if m:
        name = m.group(1)
    else:
        m = re.match(r"^(.{2,60}?)\s+(?:-|–)\s+", t) or re.match(r"^(.{2,60}?)\s+(?:jobs|careers)\b", t, re.I)
        name = m.group(1) if m else ""
    name = re.sub(r"\s+(jobs|careers)$", "", name.strip(" .,-"), flags=re.I)
    return name if 2 <= len(name) <= 60 and not re.search(r"job application|apply|current openings", name, re.I) else ""


def found_boards(organic: list[dict]) -> list[tuple[str, str, str]]:
    """(system, ident, company name or "") of the ATS boards linked in Google results, in order, no repeats."""
    out: dict[tuple[str, str], str] = {}
    for r in organic or []:
        try:
            system, ident = detect_board(r.get("link") or "")
        except ValueError:
            continue
        if system in DISCOVERY_SYSTEMS and ident:
            name = name_from_title(r.get("title") or "")
            if (system, ident) not in out or (not out[(system, ident)] and name):
                out[(system, ident)] = name
    return [(s, i, n) for (s, i), n in out.items()]


def _serper_page(key: str, q: str, page: int) -> list[dict]:
    import requests
    r = requests.post("https://google.serper.dev/search", timeout=20,
                      headers={"X-API-KEY": key, "Content-Type": "application/json"},
                      json={"q": q, "num": 10, "page": page, "gl": "in"})
    if r.status_code != 200:
        raise RuntimeError(f"Serper.dev answered {r.status_code}: {r.text[:200]}")
    return r.json().get("organic") or []


def discover(key: str, max_new: int = DISCOVERY_MAX_NEW) -> dict | None:
    """Find new company boards with jobs open to India and add them. None if a discovery is already running."""
    if not _discovering.acquire(blocking=False):
        return None
    t0, searches, errors = time.monotonic(), 0, []
    report = {"started_at": _now(), "searches": 0, "found": 0, "checked": 0, "added": [], "rejected": 0}
    try:
        boards: dict[tuple[str, str], str] = {}
        for q in DISCOVERY_QUERIES:
            for page in range(1, DISCOVERY_PAGES + 1):
                try:
                    organic = _serper_page(key, q, page)
                except Exception as e:  # noqa: BLE001 - one failed search must not stop the run
                    errors.append(str(e)[:200])
                    break
                searches += 1
                for system, ident, name in found_boards(organic):
                    boards[(system, ident)] = boards.get((system, ident)) or name
                if len(organic) < 10:
                    break
        conn = db.connect()
        try:
            db.record_source_usage(conn, "serper_discovery", calls=searches)
            have = {(r["system"], r["ident"]) for r in conn.execute("SELECT system, ident FROM company_catalog")}
            removed = set(db.get_setting(conn, REMOVED_KEY) or [])
            rejected = dict(db.get_setting(conn, REJECTED_KEY) or {})
            since = (datetime.now() - timedelta(days=REJECT_DAYS)).isoformat(timespec="seconds")
            rejected = {k: v for k, v in rejected.items() if v >= since}
            todo = [(s, i, n) for (s, i), n in boards.items() if (s, i) not in have and f"{s}:{i}" not in removed
                    and f"{s}:{i}" not in rejected][:max_new]
            report["found"] = len(boards)
            for system, ident, found_name in todo:
                name = found_name or company_name(ident)
                cur = conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES (?, ?, ?, ?) "
                                   "ON CONFLICT DO NOTHING", (name, system, ident, _now()))
                conn.commit()
                if not cur.rowcount or not cur.lastrowid:
                    continue
                rid = cur.lastrowid
                try:
                    row = dict(conn.execute("SELECT * FROM company_catalog WHERE id = ?", (rid,)).fetchone())
                    if hasattr(conn, "park"):
                        conn.park()  # don't hold a DB connection during the HTTP board fetch
                    _read(None, [row], open_conn=db.connect)
                except Exception:  # noqa: BLE001
                    log.exception("discovery read failed for %s:%s", system, ident)
                got = conn.execute("SELECT last_india_jobs, last_error FROM company_catalog WHERE id = ?", (rid,)).fetchone()
                report["checked"] += 1
                # Kept only with a job in India, or remote and open to it (a bare "Remote" may be US-only).
                if got and not got["last_error"] and _hires_from_india(conn, system, ident):
                    report["added"].append(f"{name} ({system})")
                    better = "" if found_name else _board_company(conn, system, ident)
                    if better:
                        conn.execute("UPDATE company_catalog SET name = ? WHERE id = ?", (better, rid))
                else:
                    conn.execute("DELETE FROM company_catalog WHERE id = ?", (rid,))
                    conn.execute("DELETE FROM fetch_cache WHERE query_key = ?", (query_key(system, ident),))
                    rejected[f"{system}:{ident}"] = _now()
                    report["rejected"] += 1
                conn.commit()
            db.set_setting(conn, REJECTED_KEY, rejected)
            report.update(searches=searches, errors=errors[:5], finished_at=_now(),
                          seconds=round(time.monotonic() - t0))
            db.set_setting(conn, DISCOVERY_KEY, report)
            conn.commit()
        finally:
            conn.close()
        log.info("Catalog discovery: %s", {k: v for k, v in report.items() if k != "added"})
        return report
    finally:
        _discovering.release()


def _pool_jobs(conn, system: str, ident: str) -> list[Job]:
    cached = conn.execute("SELECT job_keys FROM fetch_cache WHERE query_key = ?", (query_key(system, ident),)).fetchone()
    keys = json.loads(cached["job_keys"]) if cached else []
    return jobpool._load(conn, keys) if keys else []


def _hires_from_india(conn, system: str, ident: str) -> bool:
    return any(open_to_india(j) for j in _pool_jobs(conn, system, ident))


def _board_company(conn, system: str, ident: str) -> str:
    """The company name the board's own jobs give (better than a slug like "razorpaysoftwareprivatelimited")."""
    names = [j.company.strip() for j in _pool_jobs(conn, system, ident) if (j.company or "").strip()]
    if not names:
        return ""
    best = max(set(names), key=names.count)
    return best[:120] if best.lower() != ident.lower() else ""


def discover_in_background(key: str) -> bool:
    if _discovering.locked():
        return False
    threading.Thread(target=discover, args=(key,), daemon=True, name="catalog-discovery").start()
    return True


def discovery_due(conn) -> bool:
    last = (db.get_setting(conn, DISCOVERY_KEY) or {}).get("started_at")
    return not last or last < (datetime.now() - timedelta(days=DISCOVERY_EVERY_DAYS)).isoformat(timespec="seconds")
