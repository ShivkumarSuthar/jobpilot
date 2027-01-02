"""Shared job pool: every source query is fetched at most once per TTL, then reused by all users.

With 10 or 500 users searching for "react" in "Pune", the job APIs are called once, which keeps
paid sources (JSearch) at a flat cost and keeps free sources within their fair-use limits.
How few requests are needed (user, 2027-01-02: a job fetched once, for whatever role, is kept and used for everybody):
  - spellings of one job and one city are one query (agent/roles.py, sources.plan);
  - a run first takes what fits from everything stored (`matching`), whoever's search brought it;
  - a limited source gets at most PER_RUN queries a run, the ones asked longest ago, so many roles take turns over the days;
  - asked again, it is asked only for what is new since then (Query.run_since), and a search that brought nothing new
    waits twice as long.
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


# Most queries one run sends to a source with a limit; the others keep what the pool has and get their turn next time.
PER_RUN = {"adzuna": 6, "jsearch": 2, "dataforseo": 8, "careerjet": 8, "jooble": 2, "himalayas": 4}
REUSE_DAYS = 10            # a stored job is offered to everybody this long after a search last saw it
MATCH_LIMIT = 2000         # most stored jobs one run looks at, newest first
KEEP_KEYS = 600            # most jobs remembered per query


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


def _store(conn, query_key: str, jobs: list[Job], older: list[str] | None = None, since: bool = False) -> None:
    """`older` = what this query had before; `since` = `jobs` is only the new part of it."""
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
    new = [j.key for j in jobs]
    known = set(older or ())
    conn.execute(
        """INSERT INTO fetch_cache (query_key, fetched_at, job_keys, quiet) VALUES (?,?,?,?)
           ON CONFLICT(query_key) DO UPDATE SET fetched_at=excluded.fetched_at, job_keys=excluded.job_keys,
             quiet=excluded.quiet""",
        (query_key, now, json.dumps(list(dict.fromkeys([*new, *(older or ())] if since else new))[:KEEP_KEYS]),
         int(bool(known) and not set(new) - known)),
    )
    conn.commit()


def prune(conn) -> None:
    cutoff = (_now() - timedelta(days=POOL_KEEP_DAYS)).isoformat(timespec="seconds")
    conn.execute("DELETE FROM job_pool WHERE fetched_at < ?", (cutoff,))
    conn.execute("DELETE FROM fetch_cache WHERE fetched_at < ?", (cutoff,))
    conn.commit()


def _run_counted(q: Query, days: int = 0) -> tuple[list[Job], int]:
    reset_calls()
    try:
        return (q.run_since(days) if days and q.run_since else q.run()), calls_made()
    except Exception as e:  # noqa: BLE001 - re-raised with the call count attached
        e.calls = calls_made()  # type: ignore[attr-defined]
        raise


def _in_turn(stale: list[Query], asked: dict[str, datetime]) -> list[Query]:
    """At most PER_RUN queries of a limited source: never asked first (in the user's order), then the longest ago."""
    order: dict[str, list[Query]] = {}
    for q in stale:
        if q.source in PER_RUN:
            order.setdefault(q.source, []).append(q)
    go = {id(q) for src, qs in order.items() for q in sorted(qs, key=lambda q: asked.get(q.key, datetime.min))[:PER_RUN[src]]}
    return [q for q in stale if q.source not in PER_RUN or id(q) in go]


def matching(conn, cfg: dict, *, skip_sources: list[str] = ()) -> list[Job]:
    """Jobs already stored that could fit this user, whoever's search brought them: a title with one of the role words, in
    one of their cities or remote, seen in the last REUSE_DAYS. Only sources the user has on. The free filter decides."""
    s, src = cfg.get("search") or {}, cfg.get("sources") or {}
    off = {name for name in ("remotive", "remoteok", "jobicy", "himalayas", "weworkremotely", "arbeitnow", "jooble")
           if not src.get(name)}
    off |= {name for name in ("careerjet", "hackernews") if not src.get(name, True)}
    if not (src.get("adzuna") or {}).get("enabled"):
        off.add("adzuna")
    if not src.get("jsearch"):
        off |= {"jsearch", "dataforseo"}
    off |= set(skip_sources)
    words, places = fit_sql(s)
    if not words:
        return []
    since = (_now() - timedelta(days=REUSE_DAYS)).isoformat(timespec="seconds")
    not_these = f"AND source NOT IN ({','.join('?' * len(off))})" if off else ""
    rows = conn.execute(f"SELECT * FROM job_pool WHERE fetched_at >= ? {not_these} AND {words[0]} AND {places[0]} "
                        f"ORDER BY first_seen DESC LIMIT {MATCH_LIMIT}",
                        [since, *sorted(off), *words[1], *places[1]]).fetchall()
    return [_row_to_job(r) for r in rows]


INDIA = ("india", "bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "delhi", "gurgaon", "gurugram", "noida", "chennai",
         "kolkata", "ahmedabad")


def fit_sql(s: dict) -> tuple[tuple[str, list] | None, tuple[str, list]]:
    """(title condition, place condition) for these search settings, each as (sql, values), so that a big pool is never
    read into memory. Wider than the free filter on purpose, never narrower."""
    from .prefilter import expand_cities
    from .roles import title_words
    roles = [k for k in s.get("keywords") or [] if k.strip()]
    words = list(dict.fromkeys([w.strip().lower() for w in s.get("title_must_include") or [] if w.strip()] + title_words(roles)))
    # "frontend developer" is found by "frontend" anyway: the fewest LIKEs that find the same
    words = [w for w in words if not any(o != w and o in w for o in words)][:60]
    # no city chosen = anywhere in India, never the whole world
    cities = expand_cities(s.get("locations") or []) or list(INDIA)
    title = (f"LOWER(title) LIKE ANY(ARRAY[{','.join('?' * len(words))}])", [f"%{w}%" for w in words]) if words else None
    remote = " OR remote = 1 OR LOWER(location) LIKE '%remote%'" if s.get("remote_ok") else ""
    return title, (f"(LOWER(location) LIKE ANY(ARRAY[{','.join('?' * len(cities))}]){remote})", [f"%{c}%" for c in cities])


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
    asked: dict[str, datetime] = {}
    stale: list[Query] = []
    keys: dict[str, None] = {}

    c = open_conn() if conn is None and open_conn else conn
    try:
        for q in queries:
            row = c.execute("SELECT fetched_at, job_keys, quiet FROM fetch_cache WHERE query_key = ?", (q.key,)).fetchone()
            if row:
                cached[q.key] = json.loads(row["job_keys"])
                asked[q.key] = datetime.fromisoformat(row["fetched_at"])
                wait = q.ttl_hours * (2 if row["quiet"] and q.source in PER_RUN else 1)
                if asked[q.key] > _now() - timedelta(hours=wait):
                    res.cached_queries += 1
                    continue
            stale.append(q)

        stale_keys = {q.key for q in stale}
        for q in queries:
            if q.key not in stale_keys:
                keys.update(dict.fromkeys(cached[q.key]))

        allowed = _in_turn(stale, asked)
        if quotas:
            allowed = _within_quota(c, allowed, quotas, res)
        for q in stale:
            if q not in allowed:
                keys.update(dict.fromkeys(cached.get(q.key, [])))
        stale = allowed
    finally:
        if conn is None and c is not None:
            c.close()

    def days_since(q: Query) -> int:
        """How far back to ask: one day more than since the last time; 0 = everything."""
        if not q.run_since or not cached.get(q.key):
            return 0
        gone = (_now() - asked[q.key]).days + 2
        return gone if gone < REUSE_DAYS else 0

    fetched: list[tuple[str, str, list[Job], int]] = []
    if stale:
        newest_only = {q.key for q in stale if days_since(q)}
        usage: dict[str, list[int]] = {}  # source -> [calls, jobs, errors]
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex, \
                ThreadPoolExecutor(max_workers=WAITING_WORKERS) as waiting:  # (threads start only when used)
            futures = [(q, (waiting if q.source in WAITING_SOURCES else ex).submit(_run_counted, q, days_since(q))) for q in stale]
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
                if days_since(q):
                    keys.update(dict.fromkeys(cached[q.key]))
                u[0] += calls
                u[1] += len(jobs)

        c = open_conn() if conn is None and open_conn else conn
        try:
            for q_key, _src, jobs, _calls in fetched:
                _store(c, q_key, jobs, cached.get(q_key), q_key in newest_only)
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
