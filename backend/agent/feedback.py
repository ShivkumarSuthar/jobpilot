"""What users think of ApplyAlter: asked at a good moment, shown on the site only with their permission and an
admin's approval.

- The app asks once a user has had a real result: a job moved to Offer or Interview, or 3 tailored resumes.
  "Not now" waits DISMISS_DAYS before asking again; an answer waits ASK_AGAIN_DAYS.
- Every rating is kept, good or bad: the admin reads them all. Only ones the user marked "show on the site"
  can be approved, and the text is shown exactly as written (the admin can't edit it).
- The user can see and delete their own feedback at any time (also removed with their account).
"""
from __future__ import annotations

import threading
import time
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db, notify
from .deps import current_user, get_conn, get_lazy_conn, require_admin, soft_user

router = APIRouter()

ASK_AGAIN_DAYS = 120
DISMISS_DAYS = 30
TAILORED_TO_ASK = 3
SHOW_ON_SITE = 12  # newest approved reviews on the public page


def _now() -> datetime:
    return datetime.now()


def _since(days: int) -> str:
    return (_now() - timedelta(days=days)).isoformat(timespec="seconds")


def good_moment(conn, uid: int) -> str | None:
    """Why it's a fair moment to ask this user, or None."""
    row = conn.execute(
        """SELECT SUM(CASE WHEN status = 'offer' THEN 1 ELSE 0 END) AS offers,
                  SUM(CASE WHEN status = 'interview' THEN 1 ELSE 0 END) AS interviews,
                  SUM(CASE WHEN tailored_resume IS NOT NULL THEN 1 ELSE 0 END) AS tailored
           FROM jobs WHERE user_id = ?""",
        (uid,),
    ).fetchone()
    if row and (row["offers"] or 0) > 0:
        return "offer"
    if row and (row["interviews"] or 0) > 0:
        return "interview"
    if row and (row["tailored"] or 0) >= TAILORED_TO_ASK:
        return "tailored"
    return None


def should_ask(conn, uid: int) -> str | None:
    reason = good_moment(conn, uid)
    if not reason:
        return None
    recent = conn.execute(
        """SELECT 1 FROM feedback WHERE user_id = ? AND (
               (rating IS NOT NULL AND created_at >= ?) OR (status = 'dismissed' AND created_at >= ?)) LIMIT 1""",
        (uid, _since(ASK_AGAIN_DAYS), _since(DISMISS_DAYS)),
    ).fetchone()
    return None if recent else reason


def default_name(full_name: str | None) -> str:
    """"Priya S." from "Priya Sharma": the first name and an initial, unless the user writes their own."""
    parts = (full_name or "").split()
    if not parts:
        return ""
    return f"{parts[0]} {parts[-1][0].upper()}." if len(parts) > 1 else parts[0]


def _clean(text: str) -> str:
    return " ".join((text or "").split())


# ------------------------------------------------------------------ the user
@router.get("/api/feedback/prompt")
def prompt(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    reason = should_ask(conn, uid)
    user = db.user_by_id(conn, uid)
    return {"ask": reason is not None, "reason": reason, "name": default_name(user["name"] if user else "")}


class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    body: str = Field(default="", max_length=1000)
    public_ok: bool = False
    display_name: str = Field(default="", max_length=60)
    role_label: str = Field(default="", max_length=80)
    reason: Literal["offer", "interview", "tailored", "manual"] = "manual"


@router.post("/api/feedback")
def send(body: FeedbackIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if conn.execute("SELECT 1 FROM feedback WHERE user_id = ? AND rating IS NOT NULL AND created_at >= ? LIMIT 1",
                    (uid, _since(1))).fetchone():
        raise HTTPException(429, "Thanks, we already have your feedback from today.")
    text = _clean(body.body)
    public_ok = body.public_ok and bool(text)  # a rating alone has nothing to show
    name = _clean(body.display_name)
    if public_ok and not name:
        user = db.user_by_id(conn, uid)
        name = default_name(user["name"] if user else "")
    conn.execute(
        "INSERT INTO feedback (user_id, rating, body, public_ok, display_name, role_label, reason, status, created_at) "
        "VALUES (?,?,?,?,?,?,?,'new',?)",
        (uid, body.rating, text, int(public_ok), name, _clean(body.role_label), body.reason,
         _now().isoformat(timespec="seconds")),
    )
    conn.commit()
    stars = f"{body.rating}★ " if body.rating else ""
    notify.push_admins(conn, "admin_feedback", f"feedback:{uid}:{_now():%Y%m%d}", f"New feedback {stars}".strip(),
                       (text or "")[:140], "/admin/ops")
    return {"saved": True, "public_ok": public_ok}


class DismissIn(BaseModel):
    reason: str = Field(default="", max_length=20)


@router.post("/api/feedback/dismiss")
def dismiss(body: DismissIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    conn.execute("INSERT INTO feedback (user_id, reason, status, created_at) VALUES (?,?,'dismissed',?)",
                 (uid, body.reason[:20], _now().isoformat(timespec="seconds")))
    conn.commit()
    return {"ok": True}


@router.get("/api/feedback/mine")
def mine(uid: int = Depends(current_user), conn=Depends(get_conn)):
    rows = conn.execute(
        "SELECT id, rating, body, public_ok, display_name, role_label, status, created_at FROM feedback "
        "WHERE user_id = ? AND rating IS NOT NULL ORDER BY id DESC", (uid,)).fetchall()
    return [{**dict(r), "public_ok": bool(r["public_ok"])} for r in rows]


@router.delete("/api/feedback/{fid}")
def delete(fid: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Take it back: gone from the site and from our records."""
    cur = conn.execute("DELETE FROM feedback WHERE id = ? AND user_id = ?", (fid, uid))
    conn.commit()
    if not cur.rowcount:
        raise HTTPException(404, "Not found")
    reset_public_cache()  # "gone from the site" means now, not after the cache runs out
    return {"deleted": True}


# ------------------------------------------------------------------ the site (no login)
# Every landing-page render asks for these; a short cache keeps that burst off the database pool. Cleared at once
# when an admin approves/hides one or a person deletes theirs; the version stops an older read overwriting that.
_PUBLIC_TTL = 300.0
_PUBLIC_LOCK = threading.Lock()
_PUBLIC_CACHE: dict[str, tuple[float, list]] = {}
_PUBLIC_VERSION = 0


def reset_public_cache() -> None:
    global _PUBLIC_VERSION
    with _PUBLIC_LOCK:
        _PUBLIC_CACHE.clear()
        _PUBLIC_VERSION += 1


@router.get("/api/public/testimonials")
def public_list(conn=Depends(get_lazy_conn)):
    use_cache = not db.TEST_SCOPE  # tests expect what they just wrote
    scope = db.scope()
    if use_cache:
        with _PUBLIC_LOCK:
            hit = _PUBLIC_CACHE.get(scope)
            if hit and time.monotonic() < hit[0]:
                return hit[1]
            ver = _PUBLIC_VERSION
    rows = conn.execute(
        "SELECT display_name, role_label, rating, body, created_at FROM feedback "
        "WHERE status = 'approved' AND public_ok = 1 AND body <> '' ORDER BY created_at DESC LIMIT ?",
        (SHOW_ON_SITE,)).fetchall()
    out = [{"name": r["display_name"] or "ApplyAlter user", "role": r["role_label"], "rating": r["rating"],
            "text": r["body"], "month": (r["created_at"] or "")[:7]} for r in rows]
    if use_cache:
        with _PUBLIC_LOCK:
            if _PUBLIC_VERSION == ver:
                _PUBLIC_CACHE[scope] = (time.monotonic() + _PUBLIC_TTL, out)
    return out


# ------------------------------------------------------------------ the admin
@router.get("/api/admin/feedback")
def admin_list(_: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute(
        """SELECT f.id, f.rating, f.body, f.public_ok, f.display_name, f.role_label, f.reason, f.status,
                  f.created_at, f.reviewed_at, u.email
           FROM feedback f JOIN users u ON u.id = f.user_id
           WHERE f.rating IS NOT NULL ORDER BY f.id DESC LIMIT 500""").fetchall()
    out = [{**dict(r), "public_ok": bool(r["public_ok"])} for r in rows]
    ratings = [r["rating"] for r in rows]
    return {
        "items": out,
        "count": len(ratings),
        "average": round(sum(ratings) / len(ratings), 2) if ratings else None,
        "by_star": {str(n): ratings.count(n) for n in range(1, 6)},
    }


class AdminFeedbackPatch(BaseModel):
    status: Literal["new", "approved", "hidden"]


@router.patch("/api/admin/feedback/{fid}")
def admin_set(fid: int, body: AdminFeedbackPatch, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    row = conn.execute("SELECT user_id, public_ok, body FROM feedback WHERE id = ? AND rating IS NOT NULL",
                       (fid,)).fetchone()
    if not row:
        raise HTTPException(404, "Not found")
    if body.status == "approved" and not (row["public_ok"] and row["body"]):
        raise HTTPException(400, "This person didn't agree to show it on the site, so it can't be published.")
    conn.execute("UPDATE feedback SET status = ?, reviewed_at = ? WHERE id = ?",
                 (body.status, _now().isoformat(timespec="seconds"), fid))
    conn.commit()
    reset_public_cache()
    from .admin_api import audit  # late import: admin_api imports a lot

    audit(conn, admin_id, f"feedback {body.status}", row["user_id"], f"feedback #{fid}")
    return {"id": fid, "status": body.status}
