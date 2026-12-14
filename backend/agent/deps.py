"""FastAPI dependencies shared by the user API and the admin API."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import Cookie, Depends, HTTPException, Request, Response

from . import db, security

COOKIE = "session"
# Reachable before the user has verified their mobile number / email and chosen a plan: the steps themselves (auth, billing,
# choosing Free), and their own data (export / delete). Everything else answers 403 until then.
GATE_FREE = ("/api/auth/", "/api/billing", "/api/account/", "/api/admin/")


def get_conn():
    conn = db.connect()
    try:
        yield conn
    finally:
        conn.close()


class LazyConn:
    """Defers checking out a pooled Postgres connection until the route actually accesses it."""

    def __init__(self):
        self._conn = None

    def _real(self):
        if self._conn is None:
            self._conn = db.connect()
        return self._conn

    def __getattr__(self, name: str):
        return getattr(self._real(), name)

    def close(self) -> None:
        if self._conn is not None:
            self._conn.close()
            self._conn = None


def get_lazy_conn():
    conn = LazyConn()
    try:
        yield conn
    finally:
        conn.close()


TOUCH_EVERY = timedelta(hours=1)


def current_user(request: Request, response: Response, session: str | None = Cookie(default=None),
                 conn=Depends(get_conn)) -> int:
    sess = security.read_session(session) if session else None
    user = db.user_by_id(conn, sess[0]) if sess else None
    if not user or sess[1] != user["session_epoch"]:  # epoch changes on password reset
        raise HTTPException(401, "Please log in.")
    if db.session_revoked(conn, session):  # logged out in this browser
        raise HTTPException(401, "Please log in.")
    if user["disabled"]:
        raise HTTPException(403, "This account is disabled. Contact the admin.")
    # Which account answered: a browser tab (or the extension) opened as another account notices that someone
    # else logged in on this browser, and switches instead of mixing two people's data.
    response.headers["X-Account"] = str(user["id"])
    if not request.url.path.startswith(GATE_FREE):
        from . import account  # late import: account imports modules that import this one

        step = account.gate(conn, user)
        if step:
            msg = account.gate_message(step)
            raise HTTPException(403, msg, headers={"X-Next-Step": step})
    # "Last active" drives who gets the daily automatic run; write it at most once an hour.
    seen = user["last_seen_at"]
    if not seen or datetime.fromisoformat(seen) < datetime.now() - TOUCH_EVERY:
        db.touch_user(conn, user["id"])
        from . import geo  # where they are now (country / state / city; the IP is not kept)

        geo.remember(conn, user["id"], geo.client_ip(request))
    return user["id"]


def require_admin(uid: int = Depends(current_user), conn=Depends(get_conn)) -> int:
    from . import account  # late import, as in current_user

    user = db.user_by_id(conn, uid)
    if user["role"] != "admin":
        raise HTTPException(403, "Admins only.")
    if account.admin_needs_mfa(conn, user):
        raise HTTPException(403, "Turn on two-factor authentication (Account -> 2FA) to open the admin panel.",
                            headers={"X-Next-Step": "setup_mfa"})
    return uid


def admin_cost_fields(conn, uid: int, llm) -> dict:
    """The real AI cost of a call (dollars, tokens) for an API answer: admins only. Users pay in coins; the dollar
    cost means nothing to them, and it would show the margin on every coin."""
    user = db.user_by_id(conn, uid)
    if not user or user["role"] != "admin":
        return {}
    return {"cost_usd": round(llm.cost.usd, 4), "cost_summary": llm.cost.summary()}
