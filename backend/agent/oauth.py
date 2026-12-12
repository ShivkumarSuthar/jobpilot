"""Sign in with Google, GitHub or LinkedIn (OAuth 2.0 authorization-code flow).

A provider shows on the login page only when the admin has entered its client ID and secret (Admin -> Email &
site -> Login with...). The redirect URL to register with each provider is
    <site address>/api/auth/oauth/<provider>/callback
(the web app forwards /api/* to this server, so the session cookie lands on the site's own domain).

Only an email address the provider says is verified is accepted. That email is the account: an existing account
with it logs in (and counts as verified); otherwise a new account is created, already verified, with no password
(the user can set one later with "Forgot password"). The `state` parameter is signed and bound to this browser by
a short-lived cookie, so a login can't be started in one browser and finished in another (CSRF).
"""
from __future__ import annotations

import os
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import jwt
import requests

from . import db, platform_settings, security

STATE_COOKIE = "oauth_state"
STATE_MINUTES = 10
TIMEOUT = 15


@dataclass(frozen=True)
class Provider:
    id: str
    name: str
    authorize: str
    token: str
    scope: str


PROVIDERS: dict[str, Provider] = {
    "google": Provider("google", "Google", "https://accounts.google.com/o/oauth2/v2/auth",
                       "https://oauth2.googleapis.com/token", "openid email profile"),
    "github": Provider("github", "GitHub", "https://github.com/login/oauth/authorize",
                       "https://github.com/login/oauth/access_token", "read:user user:email"),
    "linkedin": Provider("linkedin", "LinkedIn", "https://www.linkedin.com/oauth/v2/authorization",
                         "https://www.linkedin.com/oauth/v2/accessToken", "openid profile email"),
}


class OAuthError(Exception):
    """Shown to the user on the login page."""


_CACHE_TTL_SECONDS = 60.0
_cache_lock = threading.Lock()
_cached_providers: list[dict] | None = None
_cache_expires_at: float = 0.0
_cache_scope: str | None = None


def reset_cache() -> None:
    global _cache_expires_at, _cache_scope
    with _cache_lock:
        _cache_expires_at = 0.0
        _cache_scope = None


def credentials(conn, pid: str) -> tuple[str, str]:
    k = platform_settings.keys(conn)
    return (k.get(f"{pid}_client_id") or "").strip(), (k.get(f"{pid}_client_secret") or "").strip()


def enabled_cached(*, allow_stale: bool = False) -> list[dict] | None:
    scope = getattr(db, "TEST_SCOPE", None)
    with _cache_lock:
        if _cached_providers is not None and _cache_scope == scope and (allow_stale or time.monotonic() < _cache_expires_at):
            return [dict(item) for item in _cached_providers]
    return None


def enabled_from_env() -> list[dict]:
    out: list[dict] = []
    for p in PROVIDERS.values():
        cid = (os.getenv(platform_settings.KEY_ENV[f"{p.id}_client_id"]) or "").strip()
        csec = (os.getenv(platform_settings.KEY_ENV[f"{p.id}_client_secret"]) or "").strip()
        if cid and csec:
            out.append({"id": p.id, "name": p.name})
    return out


def enabled(conn) -> list[dict]:
    """The providers the admin set up, for the login page buttons."""
    global _cached_providers, _cache_expires_at, _cache_scope
    k = platform_settings.keys(conn)
    out = [
        {"id": p.id, "name": p.name}
        for p in PROVIDERS.values()
        if (k.get(f"{p.id}_client_id") or "").strip() and (k.get(f"{p.id}_client_secret") or "").strip()
    ]
    scope = getattr(db, "TEST_SCOPE", None)
    with _cache_lock:
        _cached_providers = [dict(item) for item in out]
        _cache_expires_at = time.monotonic() + _CACHE_TTL_SECONDS
        _cache_scope = scope
    return out


def redirect_uri(app_url: str, pid: str) -> str:
    return f"{app_url.rstrip('/')}/api/auth/oauth/{pid}/callback"


# ------------------------------------------------------------------ state (signed, bound to the browser)
def _state_key() -> bytes:
    return security._derive("oauth-state")


def make_state(pid: str, next_path: str) -> tuple[str, str]:
    """(state for the provider, nonce for the browser cookie)."""
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    state = jwt.encode({"p": pid, "n": nonce, "next": next_path, "iat": now,
                        "exp": now + timedelta(minutes=STATE_MINUTES)}, _state_key(), algorithm="HS256")
    return state, nonce


def read_state(state: str, cookie_nonce: str | None, pid: str) -> str:
    """The `next` path, if the state is valid, for this provider, and started in this browser."""
    try:
        data = jwt.decode(state or "", _state_key(), algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise OAuthError("The sign-in link expired. Please try again.") from e
    if data.get("p") != pid or not cookie_nonce or not secrets.compare_digest(str(data.get("n")), cookie_nonce):
        raise OAuthError("This sign-in didn't start in this browser. Please try again.")
    return safe_next(data.get("next"))


def safe_next(path: str | None) -> str:
    """Only same-site paths (no open redirects). Browsers read "/\\evil.com" like "//evil.com", and drop tabs or
    newlines inside a URL, so backslashes and control characters are refused too."""
    ok = (isinstance(path, str) and path.startswith("/") and not path.startswith("//")
          and "\\" not in path and not any(ord(c) < 0x20 or ord(c) == 0x7f for c in path))
    return path if ok else "/dashboard"


def authorize_url(conn, pid: str, app_url: str, state: str) -> str:
    p = PROVIDERS[pid]
    client_id, _ = credentials(conn, pid)
    params = {"client_id": client_id, "redirect_uri": redirect_uri(app_url, pid), "response_type": "code",
              "scope": p.scope, "state": state}
    if pid == "google":
        params["prompt"] = "select_account"
    return f"{p.authorize}?{urlencode(params)}"


# ------------------------------------------------------------------ code -> verified email + name
def _post_token(conn, pid: str, code: str, app_url: str) -> str:
    p = PROVIDERS[pid]
    client_id, secret = credentials(conn, pid)
    try:
        r = requests.post(p.token, timeout=TIMEOUT, headers={"Accept": "application/json"},
                          data={"client_id": client_id, "client_secret": secret, "code": code,
                                "grant_type": "authorization_code", "redirect_uri": redirect_uri(app_url, pid)})
        data = r.json()
    except (requests.RequestException, ValueError) as e:
        raise OAuthError(f"{p.name} didn't answer. Please try again in a minute.") from e
    token = data.get("access_token")
    if not token:
        from . import errors  # the real reason goes to the admin, not the user
        errors.record("oauth", f"{p.name} token exchange failed", kind="OAuthError",
                      message=f"{r.status_code}: {data.get('error')}: {data.get('error_description') or ''}")
        raise OAuthError(f"{p.name} sign-in didn't work. Please try again, or sign up with email.")
    return token


def _get(url: str, token: str):
    try:
        r = requests.get(url, timeout=TIMEOUT, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        r.raise_for_status()
        return r.json()
    except (requests.RequestException, ValueError) as e:
        from . import errors
        errors.record("oauth", "provider profile request failed", e, kind="OAuthError")
        raise OAuthError("Sign-in didn't finish. Please try again in a minute.") from e


def profile(conn, pid: str, code: str, app_url: str) -> tuple[str, str]:
    """(verified email, name) for the signed-in person. Raises OAuthError."""
    token = _post_token(conn, pid, code, app_url)
    if pid in ("google", "linkedin"):  # OpenID Connect userinfo
        url = ("https://openidconnect.googleapis.com/v1/userinfo" if pid == "google"
               else "https://api.linkedin.com/v2/userinfo")
        info = _get(url, token)
        email, verified = (info.get("email") or "").strip().lower(), info.get("email_verified")
        if not email or verified not in (True, "true"):
            raise OAuthError(f"Your {PROVIDERS[pid].name} email isn't verified. Verify it there, or sign up with email.")
        return email, (info.get("name") or info.get("given_name") or email.split("@")[0]).strip()
    # GitHub: the primary, verified address from /user/emails (the profile email may be hidden)
    user = _get("https://api.github.com/user", token)
    emails = _get("https://api.github.com/user/emails", token) or []
    pick = next((e for e in emails if e.get("primary") and e.get("verified")), None) or \
        next((e for e in emails if e.get("verified")), None)
    if not pick:
        raise OAuthError("Your GitHub account has no verified email. Verify one on GitHub, or sign up with email.")
    return pick["email"].strip().lower(), (user.get("name") or user.get("login") or "").strip() or pick["email"].split("@")[0]
