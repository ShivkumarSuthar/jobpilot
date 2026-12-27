"""Shared job pool: every source query is fetched at most once per TTL, then reused by all users.

With 10 or 500 users searching for "react" in "Pune", the job APIs are called once, which keeps
paid sources (JSearch) at a flat cost and keeps free sources within their fair-use limits.
Stale queries are fetched in parallel (network only); all database work stays on the caller's thread.
"""
from __future__ import annotations

import json
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import requests

from . import db
from .sources import ADZUNA_MAX_PAGES, Job, Query, calls_made, reset_calls

log = logging.getLogger(__name__)

MAX_WORKERS = 4  # parallel source fetches per run; each holds a response in memory (free server: 512 MB)
# Sources that post a search and then only wait for its answer (DataForSEO: a minute or more each). They get their own
# threads: behind the other searches, 12 of them waiting 4 at a time made a search take 4 minutes instead of 1 or 2.
WAITING_SOURCES = {"dataforseo"}
WAITING_WORKERS = 12
POOL_KEEP_DAYS = 45  # jobs not seen by any query for this long are deleted


@dataclass
class CollectResult:
    jobs: list[Job] = field(default_factory=list)
    fetched_queries: int = 0     # went to the network
    cached_queries: int = 0      # served from the pool
    errors: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)   # e.g. a source skipped because its quota is used up


# Paid / limited APIs: the most requests one query can make (Adzuna pages while results keep coming).
MAX_CALLS_PER_QUERY = {"adzuna": ADZUNA_MAX_PAGES, "jsearch": 1, "dataforseo": 1}
SOURCE_NAMES = {"jsearch": "Google Jobs (JSearch)", "adzuna": "Adzuna", "dataforseo": "Google Jobs (DataForSEO)"}


@dataclass
class Quota:
    limit: int          # requests allowed in the period; 0 = no limit
    period: str         # "day" or "month"

    def since(self) -> str:
        now = _now()
        return now.strftime("%Y-%m-01" if self.period == "month" else "%Y-%m-%d")


def _now() -> datetime:
    return datetime.now()


def _row_to_job(r) -> Job:
    return Job(source=r["source"], source_id=r["source_id"], title=r["title"] or "", company=r["company"] or "",
               location=r["location"] or "", url=r["url"] or "", description=r["description"] or "",
               salary=r["salary"] or "", posted=r["posted"] or "", remote=bool(r["remote"]))


def _load(conn, keys: list[str]) -> list[Job]:
    out = []
    for i in range(0, len(keys), 500):
        chunk = keys[i:i + 500]
        q = f"SELECT * FROM job_pool WHERE job_key IN ({','.join('?' * len(chunk))})"
        out.extend(_row_to_job(r) for r in conn.execute(q, chunk))
    return out


def _store(conn, query_key: str, jobs: list[Job]) -> None:
    now = _now().isoformat(timespec="seconds")
    conn.executemany(
        """INSERT INTO job_pool (job_key, source, source_id, title, company, location, url, description,
                                 salary, posted, remote, fetched_at, first_seen)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(job_key) DO UPDATE SET title=excluded.title, company=excluded.company,
             location=excluded.location, url=excluded.url, description=excluded.description,
             salary=excluded.salary, posted=excluded.posted, remote=excluded.remote,
             fetched_at=excluded.fetched_at,
             tagged=CASE WHEN (job_pool.description = excluded.description
                               OR (job_pool.description IS NULL AND excluded.description IS NULL))
                              AND (job_pool.title = excluded.title
                               OR (job_pool.title IS NULL AND excluded.title IS NULL))
                         THEN job_pool.tagged ELSE 0 END""",
        [(j.key, j.source, j.source_id, j.title, j.company, j.location, j.url, j.description, j.salary,
          j.posted, int(j.remote), now, now) for j in jobs],
    )
    conn.execute(
        """INSERT INTO fetch_cache (query_key, fetched_at, job_keys) VALUES (?,?,?)
           ON CONFLICT(query_key) DO UPDATE SET fetched_at=excluded.fetched_at, job_keys=excluded.job_keys""",
        (query_key, now, json.dumps([j.key for j in jobs])),
    )
    conn.commit()


def prune(conn) -> None:
    cutoff = (_now() - timedelta(days=POOL_KEEP_DAYS)).isoformat(timespec="seconds")
    conn.execute("DELETE FROM job_pool WHERE fetched_at < ?", (cutoff,))
    conn.execute("DELETE FROM fetch_cache WHERE fetched_at < ?", (cutoff,))
    conn.commit()


def _run_counted(q: Query) -> tuple[list[Job], int]:
    reset_calls()
    try:
        return q.run(), calls_made()
    except Exception as e:  # noqa: BLE001 - re-raised with the call count attached
        e.calls = calls_made()  # type: ignore[attr-defined]
        raise


def _within_quota(conn, stale: list[Query], quotas: dict[str, Quota], res: CollectResult) -> list[Query]:
    """Drop queries that could push a limited API over its quota (they fall back to the cached copy)."""
    left = {src: q.limit - db.source_calls(conn, src, q.since()) for src, q in quotas.items() if q.limit > 0}
    keep, skipped = [], {}
    for q in stale:
        if q.source in left:
            need = MAX_CALLS_PER_QUERY.get(q.source, 1)
            if left[q.source] < need:
                skipped[q.source] = skipped.get(q.source, 0) + 1
                continue
            left[q.source] -= need
        keep.append(q)
    for src, n in skipped.items():
        quota = quotas[src]
        when = "next month" if quota.period == "month" else "tomorrow"
        res.notes.append(f"{SOURCE_NAMES.get(src, src)}: {n} search{'es' if n > 1 else ''} skipped, the "
                         f"{'monthly' if quota.period == 'month' else 'daily'} limit of {quota.limit} requests is "
                         f"used up (resets {when}). Older results are used where available.")
        db.record_source_usage(conn, src, skipped=n)
    return keep


def collect(conn, queries: list[Query], quotas: dict[str, Quota] | None = None, *, open_conn=None,
            on_search=None, on_found=None) -> CollectResult:
    """Fetch stale queries and return combined jobs.

    When `open_conn` is provided (and `conn` is None), connections are opened only for the quick
    cache/quota check and final persistence step, releasing the pool connection during network I/O.
    `on_search(done, total)` is told how many searches have an answer (from worker threads), for a live progress;
    `on_found(jobs)` gets the jobs of each search the moment it answers, one call at a time."""
    res = CollectResult()
    cached: dict[str, list[str]] = {}
    stale: list[Query] = []
    keys: dict[str, None] = {}

    c = open_conn() if conn is None and open_conn else conn
    try:
        for q in queries:
            row = c.execute("SELECT fetched_at, job_keys FROM fetch_cache WHERE query_key = ?", (q.key,)).fetchone()
            if row:
                cached[q.key] = json.loads(row["job_keys"])
                if datetime.fromisoformat(row["fetched_at"]) > _now() - timedelta(hours=q.ttl_hours):
                    res.cached_queries += 1
                    continue
            stale.append(q)

        stale_keys = {q.key for q in stale}
        for q in queries:
            if q.key not in stale_keys:
                keys.update(dict.fromkeys(cached[q.key]))

        if quotas:
            allowed = _within_quota(c, stale, quotas, res)
            for q in stale:
                if q not in allowed:
                    keys.update(dict.fromkeys(cached.get(q.key, [])))
            stale = allowed
    finally:
        if conn is None and c is not None:
            c.close()

    fetched: list[tuple[str, str, list[Job], int]] = []
    if stale:
        usage: dict[str, list[int]] = {}  # source -> [calls, jobs, errors]
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex, \
                ThreadPoolExecutor(max_workers=WAITING_WORKERS) as waiting:  # (threads start only when used)
            futures = [(q, (waiting if q.source in WAITING_SOURCES else ex).submit(_run_counted, q)) for q in stale]
            if on_search:
                on_search(len(queries) - len(stale), len(queries))  # the ones answered from the cache
                lock, answered = threading.Lock(), [len(queries) - len(stale)]

                def one_more(fut) -> None:
                    with lock:
                        answered[0] += 1
                        on_search(answered[0], len(queries))
                        if on_found and not fut.exception():
                            on_found(fut.result()[0])

                for _q, fut in futures:
                    fut.add_done_callback(one_more)
            for q, fut in futures:
                u = usage.setdefault(q.source, [0, 0, 0])
                try:
                    jobs, calls = fut.result()
                except Exception as e:  # noqa: BLE001 - one broken source must not stop the run
                    if isinstance(e, (requests.RequestException, ValueError, KeyError)):  # network, bad JSON/XML
                        log.warning("[%s] failed: %s", q.key, e)
                    else:
                        log.exception("[%s] failed", q.key)
                    res.errors.append(f"{q.key}: {_short(e)}")
                    keys.update(dict.fromkeys(cached.get(q.key, [])))  # fall back to the old copy
                    u[0] += getattr(e, "calls", 1)
                    u[2] += 1
                    continue
                jobs = list({j.key: j for j in jobs if j.source_id}.values())
                fetched.append((q.key, q.source, jobs, calls))
                res.fetched_queries += 1
                keys.update(dict.fromkeys(j.key for j in jobs))
                u[0] += calls
                u[1] += len(jobs)

        c = open_conn() if conn is None and open_conn else conn
        try:
            for q_key, _src, jobs, _calls in fetched:
                _store(c, q_key, jobs)
            for src, (calls, n, errs) in usage.items():
                db.record_source_usage(c, src, calls=calls, jobs=n, errors=errs)
            prune(c)
            from .market import tag_pool  # read new posts' skills now, so resume scores never wait for it
            tag_pool(c)
            res.jobs = _load(c, list(keys))
            return res
        finally:
            if conn is None and c is not None:
                c.close()

    if not keys:
        return res
    c = open_conn() if conn is None and open_conn else conn
    try:
        res.jobs = _load(c, list(keys))
        return res
    finally:
        if conn is None and c is not None:
            c.close()


def _short(e: Exception) -> str:
    if isinstance(e, requests.HTTPError) and e.response is not None:
        return f"HTTP {e.response.status_code}"
    return type(e).__name__
