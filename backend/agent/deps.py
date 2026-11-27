"""FastAPI dependencies shared by the user API and the admin API."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import Cookie, Depends, HTTPException

from . import db, security

COOKIE = "session"


def get_conn():
    conn = db.connect()
    try:
        yield conn
    finally:
        conn.close()


TOUCH_EVERY = timedelta(hours=1)


def current_user(session: str | None = Cookie(default=None), conn=Depends(get_conn)) -> int:
    sess = security.read_session(session) if session else None
    user = db.user_by_id(conn, sess[0]) if sess else None
    if not user or sess[1] != user["session_epoch"]:  # epoch changes on password reset
        raise HTTPException(401, "Please log in.")
    if user["disabled"]:
        raise HTTPException(403, "This account is disabled. Contact the admin.")
    # "Last active" drives who gets the daily automatic run; write it at most once an hour.
    seen = user["last_seen_at"]
    if not seen or datetime.fromisoformat(seen) < datetime.now() - TOUCH_EVERY:
        db.touch_user(conn, user["id"])
    return user["id"]


def require_admin(uid: int = Depends(current_user), conn=Depends(get_conn)) -> int:
    if db.user_by_id(conn, uid)["role"] != "admin":
        raise HTTPException(403, "Admins only.")
    return uid
