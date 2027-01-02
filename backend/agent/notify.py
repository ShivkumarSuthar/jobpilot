"""The bell: short, actionable notices about the user (or, for admins, the site), each linking where to act.

Only what is about this person, new, and needs a look goes here; announcements have the banner and emails stay
emails. Every notice has a key: a newer event with the same key replaces the old one (no pile of repeats), and
`resolve` removes it once the thing is done. Writing a notice must never break the action that caused it, so
`push` swallows its own errors."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from . import db

log = logging.getLogger(__name__)

KEEP_DAYS = 30
# Kinds a user can turn off (Settings in the bell). Admin kinds are always on for admins.
USER_KINDS = {
    "daily": "Daily list ready / not run",
    "followup": "Follow-ups due",
    "task": "AI task finished",
    "billing": "Payments and refunds",
    "sparks": "Sparks running low",
    "referral": "Invite bonuses",
}


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def off_kinds(conn, uid: int) -> set[str]:
    row = conn.execute("SELECT off FROM notify_prefs WHERE user_id = ?", (uid,)).fetchone()
    return {k for k in (row["off"] if row else "").split(",") if k}


def set_off(conn, uid: int, kinds: list[str]) -> list[str]:
    off = sorted(k for k in set(kinds) if k in USER_KINDS)
    conn.execute("INSERT INTO notify_prefs (user_id, off) VALUES (?, ?) "
                 "ON CONFLICT(user_id) DO UPDATE SET off = excluded.off", (uid, ",".join(off)))
    conn.commit()
    return off


def _group(kind: str) -> str:
    return kind.split("_")[0]  # daily_ready -> daily, billing_refund -> billing


def push(conn, uid: int | None, kind: str, key: str, title: str, body: str = "", link: str = "",
         *, once: bool = False) -> None:
    """Add or refresh one notice. `once`: keep an existing one as it is (read state included)."""
    if not uid:
        return
    try:
        if not kind.startswith("admin_") and _group(kind) in off_kinds(conn, uid):
            return
        conflict = "DO NOTHING" if once else (
            "DO UPDATE SET kind = excluded.kind, title = excluded.title, body = excluded.body, "
            "link = excluded.link, created_at = excluded.created_at, read_at = NULL")
        conn.execute("INSERT INTO notifications (user_id, kind, key, title, body, link, created_at) "
                     f"VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id, key) {conflict}",
                     (uid, kind, key, title[:160], body[:400], link[:300], _now()))
        conn.commit()
    except Exception:  # noqa: BLE001 - a notice is never worth failing the real work
        log.exception("Could not write notification %s for user %s", key, uid)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass


def push_admins(conn, kind: str, key: str, title: str, body: str = "", link: str = "") -> None:
    try:
        ids = [r["id"] for r in conn.execute("SELECT id FROM users WHERE role = 'admin' AND disabled = 0")]
    except Exception:  # noqa: BLE001
        log.exception("Could not list admins for notification %s", key)
        return
    for uid in ids:
        push(conn, uid, kind, key, title, body, link)


def resolve(conn, uid: int | None, key: str) -> None:
    """The thing is done: the notice goes."""
    if not uid:
        return
    try:
        conn.execute("DELETE FROM notifications WHERE user_id = ? AND key = ?", (uid, key))
        conn.commit()
    except Exception:  # noqa: BLE001
        log.exception("Could not resolve notification %s for user %s", key, uid)


def sync_followups(conn, uid: int) -> None:
    """Follow-ups due are a count that changes by itself over time: refreshed when the bell is read."""
    from . import followup
    n = followup.count_due(conn, uid)
    row = conn.execute("SELECT title FROM notifications WHERE user_id = ? AND key = 'followup'", (uid,)).fetchone()
    if not n:
        if row:  # only write when there is something to remove (the bell is read every minute per open tab)
            resolve(conn, uid, "followup")
        return
    title = f"{n} follow-up{'s' if n != 1 else ''} due"
    if not row or row["title"] != title:  # same count: leave it read if it was read
        push(conn, uid, "followup", "followup", title, "A short nudge to companies that haven't replied yet.",
             "/tracker")


def sync_outreach(conn, uid: int) -> None:
    """People on LinkedIn to look at today (agent/outreach.py), the same way."""
    from . import outreach
    jobs = outreach.remind(conn, uid)
    n = sum(len(j["people"]) for j in jobs)
    row = conn.execute("SELECT title FROM notifications WHERE user_id = ? AND key = 'outreach'", (uid,)).fetchone()
    if not n:
        if row:
            resolve(conn, uid, "outreach")
        return
    title = f"{n} {'people' if n != 1 else 'person'} to follow up with"
    if not row or row["title"] != title:
        names = ", ".join(j["title"] or j["company"] for j in jobs[:3])
        push(conn, uid, "followup", "outreach", title, f"{names}. See who answered on LinkedIn.", outreach.OPEN_PATH)


def listing(conn, uid: int, admin: bool) -> dict:
    """The newest 30 notices for one side (admin_ kinds in admin mode, the rest otherwise) and the unread count.
    Only reads (old notices are removed once a day by prune(), from the scheduler), except a changed follow-up
    count."""
    if not admin:
        sync_followups(conn, uid)
        sync_outreach(conn, uid)
    side = "kind LIKE 'admin\\_%'" if admin else "kind NOT LIKE 'admin\\_%'"
    rows = conn.execute(f"SELECT id, kind, title, body, link, created_at, read_at FROM notifications "
                        f"WHERE user_id = ? AND {side} ORDER BY created_at DESC, id DESC LIMIT 30", (uid,)).fetchall()
    unread = conn.execute(f"SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND {side} AND read_at IS NULL",
                          (uid,)).fetchone()["n"]
    return {"items": [dict(r) for r in rows], "unread": unread, "off": sorted(off_kinds(conn, uid)),
            "kinds": USER_KINDS}


def prune(conn, now: datetime | None = None) -> int:
    """Remove notices older than KEEP_DAYS, for everyone. Once a day from the scheduler. Returns rows removed."""
    cutoff = ((now or datetime.now()) - timedelta(days=KEEP_DAYS)).isoformat(timespec="seconds")
    cur = conn.execute("DELETE FROM notifications WHERE created_at < ?", (cutoff,))
    conn.commit()
    return max(0, cur.rowcount)


def mark_read(conn, uid: int, ids: list[int] | None, admin: bool) -> None:
    if ids:
        marks = ",".join("?" * len(ids))
        conn.execute(f"UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN ({marks})",
                     (_now(), uid, *ids))
    else:
        side = "kind LIKE 'admin\\_%'" if admin else "kind NOT LIKE 'admin\\_%'"
        conn.execute(f"UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND {side}",
                     (_now(), uid))
    conn.commit()


def drop_everywhere(conn, key: str, prefix: bool = False) -> None:
    """A site-wide thing was fixed (an admin marked an error fixed): its notice goes for every admin."""
    try:
        if prefix:
            conn.execute("DELETE FROM notifications WHERE key LIKE ?", (key.replace("_", "\\_") + "%",))
        else:
            conn.execute("DELETE FROM notifications WHERE key = ?", (key,))
        conn.commit()
    except Exception:  # noqa: BLE001
        log.exception("Could not drop notification %s", key)


_budget_day = ""


def budget_hit() -> None:
    """The site's daily AI budget ran out (users now get "AI is paused for today"). Once a day, from memory first
    so the many calls after it don't each touch the database."""
    global _budget_day
    day = datetime.now().strftime("%Y-%m-%d")
    if _budget_day == day:
        return
    _budget_day = day
    conn = db.connect()
    try:
        push_admins(conn, "admin_budget", f"budget:{day}", "Today's AI budget is used up",
                    "Users can't use platform AI until tomorrow. Raise the budget if this was expected.",
                    "/admin/ai")
    finally:
        conn.close()


_sources_checked = 0.0
SOURCE_MIN_CALLS = 5  # fewer calls than this today says too little to call a source broken


def check_sources(conn, force: bool = False) -> None:
    """A job source that fails almost every call today (blocked, key expired, site changed) gets one notice a day.
    Called from the scheduler tick, at most once an hour."""
    global _sources_checked
    import time
    if not force and time.time() - _sources_checked < 3600:
        return
    _sources_checked = time.time()
    day = datetime.now().strftime("%Y-%m-%d")
    rows = conn.execute("SELECT source, calls, jobs, errors FROM source_usage WHERE day = ? AND calls >= ? "
                        "AND errors * 10 >= calls * 8", (day, SOURCE_MIN_CALLS)).fetchall()
    for r in rows:
        push_admins(conn, "admin_source", f"source:{r['source']}:{day}", f"Job source {r['source']} is failing",
                    f"{r['errors']} of {r['calls']} requests failed today ({r['jobs']} jobs came in).", "/admin/ai")
