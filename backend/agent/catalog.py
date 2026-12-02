"""The company catalog: companies whose own career boards ApplyAlter reads every day, once, for all users.

Why a catalog: reading a company's board per user doesn't scale (a few hundred companies x every user's run).
Instead a daily sweep reads each company once into the shared job pool, and a user's run only searches the pool
for jobs that fit (title or keyword, and a place in India or remote). The sweep has a time budget; companies read
longest ago go first, so a big catalog is covered over a few days when needed.

Systems: greenhouse, lever, ashby, recruitee, smartrecruiters, workable (their public job board APIs), and
"careers" (a company's own careers page, read from the schema.org JobPosting data it publishes; works only where
that data is in the page itself). Workday sites block automated reading and are never added.

Admins add companies by pasting a careers link (Admin -> AI & Job sources -> Company catalog); the system is
recognised from the link (sources.detect_board).
"""
from __future__ import annotations

import json
import logging
import re
import threading
import time
from datetime import datetime, timedelta

from . import db, jobpool
from .sources import (BUILTIN_COMPANIES, CATALOG_FETCHERS, INDIA_PLACES, BOARD_INFO, Job, Query, company_name,
                      detect_board)

log = logging.getLogger(__name__)

SWEEP_BUDGET_S = 20 * 60   # one daily sweep reads companies for at most this long
SWEEP_EVERY_H = 20         # a company is read again after this long
SWEEP_CHUNK = 12           # companies per batch (read in parallel by jobpool.collect)
FRESH_DAYS = 3             # a user's run uses catalog jobs read in the last few days
MAX_JOBS_PER_RUN = 3000    # most catalog jobs one run looks at (newest first)
SEEDED_KEY = "catalog_seeded_v1"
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

_sweeping = threading.Lock()
LAST_SWEEP: dict | None = None


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def query_key(system: str, ident: str) -> str:
    return f"catalog:{system}:{ident}"


def page_url(system: str, ident: str) -> str:
    return BOARD_INFO.get(system, {}).get("page", "{}").format(ident)


def ensure_seed(conn) -> int:
    """Add the companies that come with ApplyAlter, once (an admin may remove them afterwards)."""
    if db.get_setting(conn, SEEDED_KEY):
        return 0
    n = 0
    seed = [(company_name(c), board, c) for board, cs in BUILTIN_COMPANIES.items() for c in cs] + EXTRA_SEED
    for name, system, ident in seed:
        cur = conn.execute("INSERT INTO company_catalog (name, system, ident, created_at) VALUES (?, ?, ?, ?) "
                           "ON CONFLICT DO NOTHING",
                           (name, system, ident, _now()))
        n += max(cur.rowcount, 0)
    db.set_setting(conn, SEEDED_KEY, {"at": _now(), "added": n})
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
    conn.execute("DELETE FROM fetch_cache WHERE query_key = ?", (query_key(row["system"], row["ident"]),))
    conn.commit()
    return True


def _india(job: Job) -> bool:
    return bool(job.remote or INDIA_PLACES.search(job.location or ""))


def _read(conn, rows: list[dict], *, open_conn=None) -> int:
    """Read these companies' boards now (in parallel) into the shared pool and record what each had."""
    queries = [Query(key=query_key(r["system"], r["ident"]), source=r["system"],
                     run=(lambda f=CATALOG_FETCHERS[r["system"]], i=r["ident"]: f(i)), ttl_hours=SWEEP_EVERY_H)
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
                      "WHERE id = ?", (now, len(jobs), sum(_india(j) for j in jobs), r["id"]))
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
    return [jobpool._row_to_job(r) for r in rows]
