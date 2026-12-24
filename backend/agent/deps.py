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
SLIDING_REFRESH_DAYS = 15  # renew session cookie automatically while active so users aren't logged out every week


def _cookie_secure() -> bool:
    """The same rule as api._cookie_secure (one place: mailer.is_public_deployment), so a renewed cookie never gets
    a different Secure flag from the login cookie."""
    from . import mailer

    return mailer.is_public_deployment()


def _resolve_user(request: Request, response: Response, session: str | None, conn, *, enforce_gate: bool) -> int:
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
    # The extension says which account it is showing (X-Expect-Account). It trusts that account for up to a minute
    # without asking /me, so a change sent just after someone else logged in on this browser is refused here
    # instead of landing in the other person's account; the panel then switches. Reads stay allowed.
    expect = request.headers.get("x-expect-account")
    if expect and expect != str(user["id"]) and request.method not in ("GET", "HEAD", "OPTIONS"):
        raise HTTPException(409, "You're now signed in as another account on ApplyAlter. Nothing was changed; "
                                 "the panel is switching to that account.", headers={"X-Account": str(user["id"])})
    # Sliding session renewal: active users stay signed in seamlessly up to SESSION_DAYS from their last visit.
    left = security.session_remaining_days(session) if session else None
    if left is not None and left < SLIDING_REFRESH_DAYS:
        response.set_cookie(
            COOKIE, security.create_token(user["id"], user["session_epoch"], sid=security.session_id(session)),
            max_age=security.SESSION_DAYS * 86400,
            httponly=True, samesite="lax", secure=_cookie_secure(), path="/",
        )
    if enforce_gate and not request.url.path.startswith(GATE_FREE):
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


def current_user(request: Request, response: Response, session: str | None = Cookie(default=None),
                 conn=Depends(get_conn)) -> int:
    """Strictly gated dependency: blocks unverified accounts on AI, Sparks, and daily-run endpoints."""
    return _resolve_user(request, response, session, conn, enforce_gate=True)


def soft_user(request: Request, response: Response, session: str | None = Cookie(default=None),
              conn=Depends(get_conn)) -> int:
    """Open-browse dependency for free read/save/skip/setup routes so new users see real jobs before OTP."""
    return _resolve_user(request, response, session, conn, enforce_gate=False)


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
