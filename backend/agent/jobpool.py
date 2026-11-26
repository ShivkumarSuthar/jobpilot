"""Shared job pool: every source query is fetched at most once per TTL, then reused by all users.

With 10 or 500 users searching for "react" in "Pune", the job APIs are called once, which keeps
paid sources (JSearch) at a flat cost and keeps free sources within their fair-use limits.
Stale queries are fetched in parallel (network only); all database work stays on the caller's thread.
"""
from __future__ import annotations

import json
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import requests

from .sources import Job, Query

log = logging.getLogger(__name__)

MAX_WORKERS = 8
POOL_KEEP_DAYS = 45  # jobs not seen by any query for this long are deleted


@dataclass
class CollectResult:
    jobs: list[Job] = field(default_factory=list)
    fetched_queries: int = 0     # went to the network
    cached_queries: int = 0      # served from the pool
    errors: list[str] = field(default_factory=list)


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
                                 salary, posted, remote, fetched_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(job_key) DO UPDATE SET title=excluded.title, company=excluded.company,
             location=excluded.location, url=excluded.url, description=excluded.description,
             salary=excluded.salary, posted=excluded.posted, remote=excluded.remote,
             fetched_at=excluded.fetched_at""",
        [(j.key, j.source, j.source_id, j.title, j.company, j.location, j.url, j.description, j.salary,
          j.posted, int(j.remote), now) for j in jobs],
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


def collect(conn, queries: list[Query]) -> CollectResult:
    res = CollectResult()
    cached: dict[str, list[str]] = {}
    stale: list[Query] = []
    for q in queries:
        row = conn.execute("SELECT fetched_at, job_keys FROM fetch_cache WHERE query_key = ?", (q.key,)).fetchone()
        if row:
            cached[q.key] = json.loads(row["job_keys"])
            if datetime.fromisoformat(row["fetched_at"]) > _now() - timedelta(hours=q.ttl_hours):
                res.cached_queries += 1
                continue
        stale.append(q)

    keys: dict[str, None] = {}
    stale_keys = {q.key for q in stale}
    for q in queries:
        if q.key not in stale_keys:
            keys.update(dict.fromkeys(cached[q.key]))

    if stale:
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
            futures = [(q, ex.submit(q.run)) for q in stale]
            for q, fut in futures:
                try:
                    jobs = fut.result()
                except (requests.RequestException, ValueError, KeyError) as e:  # network, bad JSON/XML
                    log.warning("[%s] failed: %s", q.key, e)
                    res.errors.append(f"{q.key}: {_short(e)}")
                    keys.update(dict.fromkeys(cached.get(q.key, [])))  # fall back to the old copy
                    continue
                except Exception as e:  # noqa: BLE001 - one broken source must not stop the run
                    log.exception("[%s] failed", q.key)
                    res.errors.append(f"{q.key}: {_short(e)}")
                    keys.update(dict.fromkeys(cached.get(q.key, [])))
                    continue
                jobs = list({j.key: j for j in jobs if j.source_id}.values())
                _store(conn, q.key, jobs)
                res.fetched_queries += 1
                keys.update(dict.fromkeys(j.key for j in jobs))
        prune(conn)

    res.jobs = _load(conn, list(keys))
    return res


def _short(e: Exception) -> str:
    if isinstance(e, requests.HTTPError) and e.response is not None:
        return f"HTTP {e.response.status_code}"
    return type(e).__name__
