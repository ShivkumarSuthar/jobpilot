"""Jobs the admin posts for users: openings found on LinkedIn, Naukri, WhatsApp groups... anywhere ApplyAlter
doesn't fetch from.

Who gets one:
  audience "match"  users whose search fits it (the same free filter as every other job: title words, stack,
                    city/remote, skills), so nobody's list fills with irrelevant posts;
  audience "all"    every user.
Delivered at once to current users, and to everyone else on their next search (new users, changed settings)
while the post is active (ACTIVE_DAYS). A job already in a user's list (same posting from another source) is
not added twice. Removing a post takes it out of lists where the user hasn't acted on it yet.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from . import db
from .config import fill_defaults
from .dedupe import Seen
from .prefilter import prefilter, skill_matches
from .sources import Job

ACTIVE_DAYS = 45
SOURCE = "curated"


def as_job(row) -> Job:
    return Job(source=SOURCE, source_id=str(row["id"]), title=row["title"], company=row["company"],
               location=row["location"] or "", url=row["url"] or "", description=row["description"],
               posted=row["posted"] or row["created_at"])


def key(post_id: int) -> str:
    return f"{SOURCE}:{post_id}"


def active(conn, now: datetime | None = None) -> list:
    since = ((now or datetime.now()) - timedelta(days=ACTIVE_DAYS)).isoformat(timespec="seconds")
    return conn.execute("SELECT * FROM curated_jobs WHERE removed_at IS NULL AND created_at >= ? ORDER BY id",
                        (since,)).fetchall()


def deliver_to(conn, uid: int, cfg: dict, rows) -> int:
    """Add the posts that fit this user to their job list. Returns how many were added."""
    known = db.known_keys(conn, uid)
    seen = None
    added = 0
    for row in rows:
        job = as_job(row)
        if job.key in known:
            continue
        if row["audience"] == "all":
            matched = skill_matches(job, cfg["search"].get("skills", []))
        else:
            kept = prefilter([job], cfg)
            if not kept:
                continue
            matched = kept[0][1]
        if seen is None:
            seen = Seen()
            for r in db.job_fingerprints(conn, uid):
                seen.add(r["title"], r["company"], r["location"], r["source"] or "")
        if seen.has(job.title, job.company, job.location, job.source):
            continue  # the user already has this opening from another source
        db.insert_job(conn, uid, job, matched)
        seen.add(job.title, job.company, job.location, job.source)
        known.add(job.key)
        added += 1
    return added


def deliver_all(conn, row) -> dict:
    """Send one new post to every active user it fits."""
    users = conn.execute("SELECT u.id, s.config_json FROM users u JOIN user_settings s ON s.user_id = u.id "
                         "WHERE u.disabled = 0").fetchall()
    reached = 0
    for u in users:
        try:
            cfg = fill_defaults(json.loads(u["config_json"]))
        except (ValueError, TypeError):
            continue
        reached += deliver_to(conn, u["id"], cfg, [row])
    return {"users": len(users), "delivered": reached}


def remove(conn, post_id: int) -> int:
    """Take a post down. Returns how many untouched copies were removed from users' lists."""
    conn.execute("UPDATE curated_jobs SET removed_at = ? WHERE id = ? AND removed_at IS NULL",
                 (datetime.now().isoformat(timespec="seconds"), post_id))
    cur = conn.execute("DELETE FROM jobs WHERE job_key = ? AND applied_at IS NULL "
                       "AND status IN ('new', 'shortlisted', 'skipped')", (key(post_id),))
    conn.commit()
    return cur.rowcount
