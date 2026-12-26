"""Admin Jobs & Quality: reports, company catalog, sources health, curated jobs, job requests, and autofill stats."""
from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import catalog, curated, db, platform_settings
from ..deps import get_conn, require_admin
from .common import audit

router = APIRouter()

NOT_JOB_SOURCES = {"dedupe", "serper_discovery"}


@router.get("/reports")
def reports(_: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute(
        """SELECT r.job_key,
                  SUM(CASE WHEN r.reason = 'scam' THEN 1 ELSE 0 END) AS scam,
                  SUM(CASE WHEN r.reason = 'not_hiring' THEN 1 ELSE 0 END) AS not_hiring,
                  SUM(CASE WHEN r.reason = 'closed' THEN 1 ELSE 0 END) AS closed,
                  MAX(r.created_at) AS last_at,
                  (SELECT title FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS title,
                  (SELECT company FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS company,
                  (SELECT url FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS url
           FROM job_reports r GROUP BY r.job_key
           ORDER BY COUNT(*) DESC, last_at DESC LIMIT 200"""
    ).fetchall()
    return [dict(r) for r in rows]


class CatalogAdd(BaseModel):
    url: str = Field(min_length=4, max_length=500)
    name: str = Field(default="", max_length=120)


class CatalogPatch(BaseModel):
    active: bool


@router.get("/catalog")
def catalog_list(_: int = Depends(require_admin), conn=Depends(get_conn)):
    catalog.ensure_seed(conn)
    return {
        "companies": catalog.listing(conn),
        "summary": catalog.summary(conn),
        "sweeping": catalog.is_sweeping(),
        "discovery": {
            **catalog.discovery_status(conn),
            "available": bool(platform_settings.keys(conn).get("serper_key")),
        },
        "known": catalog.known_status(conn),
    }


@router.post("/catalog")
def catalog_add(body: CatalogAdd, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        row = catalog.add(conn, body.url, body.name, admin_id)
    except catalog.CatalogError as e:
        raise HTTPException(400, str(e)) from e
    audit(conn, admin_id, "catalog_add", None, f"{row['name']} ({row['system']}: {row['ident']})"[:200])
    return row


@router.patch("/catalog/{row_id}")
def catalog_patch(row_id: int, body: CatalogPatch, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not catalog.set_active(conn, row_id, body.active):
        raise HTTPException(404, "Not found")
    audit(conn, admin_id, "catalog_on" if body.active else "catalog_off", None, str(row_id))
    return {"ok": True}


@router.delete("/catalog/{row_id}")
def catalog_delete(row_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not catalog.remove(conn, row_id):
        raise HTTPException(404, "Not found")
    audit(conn, admin_id, "catalog_remove", None, str(row_id))
    return {"ok": True}


@router.post("/catalog/sweep")
def catalog_sweep(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    started = catalog.sweep_in_background(force=True)
    if started:
        audit(conn, admin_id, "catalog_sweep", None, "")
    return {"started": started, "sweeping": catalog.is_sweeping()}


@router.post("/catalog/discover")
def catalog_discover(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    key = platform_settings.keys(conn).get("serper_key")
    if not key:
        raise HTTPException(400, "Add the Serper.dev key under System -> Settings first.")
    started = catalog.discover_in_background(key)
    if started:
        audit(conn, admin_id, "catalog_discover", None, "")
    return {"started": started, **catalog.discovery_status(conn)}


@router.post("/catalog/known")
def catalog_known(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Add the next few boards of the checked list and start reading them."""
    if catalog.is_sweeping():
        raise HTTPException(409, "Companies are being read right now. Try again when that finishes.")
    added = catalog.add_known(conn)
    if added:
        audit(conn, admin_id, "catalog_known", None, f"{len(added)} companies")
        catalog.sweep_in_background()
    return {"added": len(added), **catalog.known_status(conn)}


@router.get("/sources")
def sources_health(_: int = Depends(require_admin), conn=Depends(get_conn)):
    today = datetime.now().strftime("%Y-%m-%d")
    week = (datetime.now() - timedelta(days=6)).strftime("%Y-%m-%d")
    month = datetime.now().strftime("%Y-%m-01")
    rows = conn.execute(
        """SELECT source,
                  SUM(CASE WHEN day = :t THEN calls END) AS calls_today, SUM(CASE WHEN day = :t THEN jobs END) AS jobs_today,
                  SUM(CASE WHEN day = :t THEN errors END) AS errors_today,
                  SUM(calls) AS calls_week, SUM(jobs) AS jobs_week, SUM(errors) AS errors_week, SUM(skipped) AS skipped_week,
                  MAX(CASE WHEN jobs > 0 THEN day END) AS last_jobs_day
           FROM source_usage WHERE day >= :w GROUP BY source ORDER BY source""",
        {"t": today, "w": week},
    ).fetchall()
    s = platform_settings.settings(conn)
    quotas = []
    for src, key, period, since in (
        ("jsearch", "jsearch_monthly_limit", "month", month),
        ("adzuna", "adzuna_daily_limit", "day", today),
        ("dataforseo", "dataforseo_daily_limit", "day", today),
    ):
        limit = int(s.get(key) or 0)
        quotas.append({"source": src, "period": period, "limit": limit, "used": db.source_calls(conn, src, since), "setting": key})
    out = [
        {**{k: (r[k] or 0) if k not in ("source", "last_jobs_day") else r[k] for k in r.keys()}, "jobs_source": r["source"] not in NOT_JOB_SOURCES}
        for r in rows
        if r["source"] != "dedupe"
    ]
    return {"sources": out, "quotas": quotas, "coverage": _coverage(conn, today, week)}


def _coverage(conn, today: str, week: str) -> dict:
    from .. import trust
    from ..sources import INDIA_PLACES

    per = conn.execute(
        """SELECT source, COUNT(*) AS live, SUM(CASE WHEN first_seen >= :t THEN 1 ELSE 0 END) AS new_today
           FROM job_pool WHERE fetched_at >= :w GROUP BY source ORDER BY COUNT(*) DESC""",
        {"t": today, "w": week},
    ).fetchall()
    new_rows = conn.execute(
        "SELECT source, company, location, remote, description FROM job_pool WHERE first_seen >= ? LIMIT 20000",
        (today,),
    ).fetchall()
    agency = sum(1 for r in new_rows if trust.agency_reason(r["company"], r["description"]))
    india = sum(1 for r in new_rows if r["remote"] or INDIA_PLACES.search(r["location"] or ""))
    direct = sum(1 for r in new_rows if r["source"] in trust.COMPANY_BOARDS)
    dup = conn.execute(
        "SELECT COALESCE(SUM(CASE WHEN day = ? THEN jobs END), 0), COALESCE(SUM(jobs), 0) "
        "FROM source_usage WHERE source = 'dedupe' AND day >= ?",
        (today, week),
    ).fetchone()
    return {
        "per_source": [{"source": r["source"], "live_week": int(r["live"] or 0), "new_today": int(r["new_today"] or 0)} for r in per],
        "new_today": len(new_rows),
        "new_today_india_or_remote": india,
        "new_today_direct": direct,
        "new_today_agency": agency,
        "duplicates_today": int(dup[0]),
        "duplicates_week": int(dup[1]),
    }


class CuratedIn(BaseModel):
    url: str = Field(default="", max_length=2000)
    title: str = Field(min_length=2, max_length=200)
    company: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=120)
    description: str = Field(min_length=80, max_length=20000)
    posted: str = Field(default="", max_length=40)
    audience: Literal["match", "all"] = "match"


@router.post("/jobs")
def post_job(body: CuratedIn, uid: int = Depends(require_admin), conn=Depends(get_conn)):
    url = body.url.strip()
    if url and not re.match(r"^https?://", url, re.I):
        raise HTTPException(400, "The link must start with http:// or https://")
    cur = conn.execute(
        """INSERT INTO curated_jobs (title, company, location, url, description, posted, audience, created_at,
                                     created_by) VALUES (?,?,?,?,?,?,?,?,?)""",
        (
            body.title.strip(),
            body.company.strip(),
            body.location.strip(),
            url,
            body.description.strip(),
            body.posted.strip(),
            body.audience,
            datetime.now().isoformat(timespec="seconds"),
            uid,
        ),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM curated_jobs WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"id": row["id"], **curated.deliver_all(conn, row)}


@router.get("/jobs")
def list_posted_jobs(_: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute(
        """SELECT c.id, c.title, c.company, c.location, c.url, c.audience, c.created_at, c.removed_at,
                  (SELECT COUNT(*) FROM jobs j WHERE j.job_key = 'curated:' || c.id) AS delivered,
                  (SELECT COUNT(*) FROM jobs j WHERE j.job_key = 'curated:' || c.id AND j.applied_at IS NOT NULL) AS applied
           FROM curated_jobs c ORDER BY c.id DESC LIMIT 200"""
    ).fetchall()
    return [dict(r) for r in rows]


class JobRequestReview(BaseModel):
    approve: bool
    reason: str = Field(default="", max_length=300)
    audience: Literal["match", "all"] = "match"


@router.get("/autofill")
def autofill_stats(days: int = 30, _: int = Depends(require_admin), conn=Depends(get_conn)):
    from .. import apply

    return apply.fill_stats(conn, max(1, min(days, 365)))


@router.get("/job-requests")
def job_requests(
    status: Literal["pending", "approved", "rejected"] = "pending",
    _: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    rows = conn.execute(
        """SELECT s.id, s.title, s.company, s.location, s.url, s.description, s.posted, s.status, s.reason,
                  s.created_at, s.reviewed_at, s.curated_id, u.email AS user_email, u.name AS user_name,
                  (SELECT COUNT(*) FROM job_submissions o WHERE o.status = 'pending' AND o.id <> s.id
                     AND ((o.url <> '' AND o.url = s.url)
                          OR (LOWER(o.title) = LOWER(s.title) AND LOWER(o.company) = LOWER(s.company)))) AS same_pending
           FROM job_submissions s JOIN users u ON u.id = s.user_id
           WHERE s.status = ? ORDER BY s.id DESC LIMIT 200""",
        (status,),
    ).fetchall()
    counts = {
        r["status"]: r["n"]
        for r in conn.execute("SELECT status, COUNT(*) AS n FROM job_submissions GROUP BY status")
    }
    return {
        "items": [dict(r) for r in rows],
        "counts": {k: counts.get(k, 0) for k in ("pending", "approved", "rejected")},
    }


@router.post("/job-requests/{req_id}")
def review_job_request(req_id: int, body: JobRequestReview, uid: int = Depends(require_admin), conn=Depends(get_conn)):
    row = conn.execute("SELECT * FROM job_submissions WHERE id = ?", (req_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Request not found")
    if row["status"] != "pending":
        raise HTTPException(409, f"Already {row['status']}.")
    now = datetime.now().isoformat(timespec="seconds")
    if not body.approve:
        conn.execute(
            "UPDATE job_submissions SET status = 'rejected', reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?",
            (body.reason.strip(), now, uid, req_id),
        )
        conn.commit()
        audit(conn, uid, "job_request_reject", row["user_id"], f"{row['title']} at {row['company']}"[:200])
        return {"ok": True, "status": "rejected"}
    if len((row["description"] or "").strip()) < 80:
        raise HTTPException(
            400,
            "The description is too short to match it to people's searches. Reject it, or "
            "post it yourself under Posted jobs with a fuller description.",
        )
    cur = conn.execute(
        """INSERT INTO curated_jobs (title, company, location, url, description, posted, audience, created_at,
                                     created_by) VALUES (?,?,?,?,?,?,?,?,?)""",
        (row["title"], row["company"], row["location"], row["url"], row["description"], row["posted"], body.audience, now, uid),
    )
    curated_id = cur.lastrowid
    conn.execute(
        "UPDATE job_submissions SET status = 'approved', reason = '', curated_id = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?",
        (curated_id, now, uid, req_id),
    )
    conn.commit()
    post = conn.execute("SELECT * FROM curated_jobs WHERE id = ?", (curated_id,)).fetchone()
    reach = curated.deliver_all(conn, post)
    audit(conn, uid, "job_request_approve", row["user_id"], f"{row['title']} at {row['company']}"[:200])
    return {"ok": True, "status": "approved", **reach}


@router.delete("/jobs/{post_id}")
def remove_posted_job(post_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    if not conn.execute("SELECT 1 FROM curated_jobs WHERE id = ?", (post_id,)).fetchone():
        raise HTTPException(404, "Post not found")
    return {"removed_from_lists": curated.remove(conn, post_id)}
