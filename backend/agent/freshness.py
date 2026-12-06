"""Portal freshness: when the user last updated each job-portal profile.

Naukri Resdex (and, less so, LinkedIn) ranks recently updated profiles higher in recruiter searches. We can't see
the portal, so the date is what the user tells us: "Mark updated" on Get found, or "I saved my changes" in the
extension after editing their profile. A portal with no date isn't tracked and is never nagged about.
"""
from __future__ import annotations

from datetime import datetime

PORTALS = {"naukri": "Naukri", "linkedin": "LinkedIn", "instahyre": "Instahyre", "foundit": "Foundit"}
STALE_DAYS = {"naukri": 7, "linkedin": 10, "instahyre": 10, "foundit": 10}
VIA = ("web", "extension")


def mark(conn, uid: int, portal: str, via: str = "web", now: datetime | None = None) -> None:
    if portal not in PORTALS or via not in VIA:
        raise ValueError("unknown portal")
    at = (now or datetime.now()).isoformat(timespec="seconds")
    conn.execute(
        "INSERT INTO portal_refresh_log (user_id, portal, refreshed_at, via) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(user_id, portal) DO UPDATE SET refreshed_at = excluded.refreshed_at, via = excluded.via",
        (uid, portal, at, via))
    conn.commit()


def forget(conn, uid: int, portal: str) -> None:
    """Stop tracking a portal the user doesn't use."""
    conn.execute("DELETE FROM portal_refresh_log WHERE user_id = ? AND portal = ?", (uid, portal))
    conn.commit()


def status(conn, uid: int, now: datetime | None = None) -> list[dict]:
    """Every portal, tracked or not: [{portal, name, refreshed_at, days, stale_after, stale}]."""
    rows = {r["portal"]: r for r in conn.execute(
        "SELECT portal, refreshed_at, via FROM portal_refresh_log WHERE user_id = ?", (uid,)).fetchall()}
    now = now or datetime.now()
    out = []
    for p, name in PORTALS.items():
        r = rows.get(p)
        days = None
        if r:
            try:
                days = max(0, (now - datetime.fromisoformat(r["refreshed_at"])).days)
            except ValueError:
                days = None
        out.append({"portal": p, "name": name, "refreshed_at": r["refreshed_at"] if r else None,
                    "via": r["via"] if r else None, "days": days, "stale_after": STALE_DAYS[p],
                    "stale": days is not None and days >= STALE_DAYS[p]})
    return out
