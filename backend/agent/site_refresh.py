"""Tell the website that its public pages changed.

The website keeps each public page for a day (frontend/src/lib/siteFetch.ts): rebuilding them once a minute used up
Vercel's free server time and it paused the site (2027-01-01). So after an admin saved something those pages show, or
when a scheduled post goes live, we call its /site-refresh. Nothing is rebuilt then: each page is, on its next visit.

Needs the same SITE_REFRESH_SECRET here and on the website. Without it nothing is called and pages are up to an hour old.
"""
from __future__ import annotations

import logging
import os
import threading
import time
from datetime import datetime, timezone
from typing import Any

import requests

log = logging.getLogger(__name__)

WAIT = 3.0  # several saves in a row (a page and its menu entry) are one call
GAP = 60.0  # and someone saving all the time is at most one call a minute; the last save always gets its call
SAVES = tuple(f"/api/admin/{p}" for p in (
    "blog", "cms", "seo", "media", "feedback", "settings", "coins", "keys"))
NOT_SAVES = ("/blog/ai/", "/audit", "/preview")

_lock = threading.Lock()
_timer: threading.Timer | None = None
_last_call = 0.0
_checked_until: str | None = None


def secret() -> str:
    return os.getenv("SITE_REFRESH_SECRET", "").strip()


def after_request(method: str, path: str, status: int) -> None:
    """Called for every answered request: a saved change to what the website shows asks for a refresh."""
    if method not in ("GET", "HEAD", "OPTIONS") and status < 400 and path.startswith(SAVES) \
            and not any(x in path for x in NOT_SAVES):
        ask()


def ask() -> None:
    """Refresh the public pages in a moment, in the background."""
    global _timer
    if not secret():
        return
    with _lock:
        if _timer is not None:
            return  # one is coming anyway, and it reads what is saved by then
        wait = max(WAIT, GAP - (time.monotonic() - _last_call)) if _last_call else WAIT
        _timer = threading.Timer(wait, _run)
        _timer.daemon = True
        _timer.start()


def _run() -> None:
    global _timer, _last_call
    with _lock:
        _timer = None
        _last_call = time.monotonic()
    send()


def send() -> bool:
    """The call itself, tried twice. A failure is only logged: the pages are then a day old at most."""
    from . import mailer

    url = f"{mailer.app_url()}/site-refresh"
    why = ""
    for _ in range(2):
        try:
            r = requests.post(url, headers={"X-Refresh-Secret": secret()}, timeout=10)
            if r.status_code == 200:
                return True
            why = f"HTTP {r.status_code}"
        except requests.RequestException as e:
            why = type(e).__name__
    log.warning("The website could not be refreshed (%s): %s", url, why)
    return False


def check_scheduled(conn: Any) -> bool:
    """Every minute: a post whose publish time came goes live without anyone saving. True if the pages are refreshed.
    The first check after a start always does: a new version may show something else, and a post may have gone live
    while the server was off."""
    global _checked_until
    if not secret():
        return False
    now = datetime.now(timezone.utc).replace(microsecond=0)
    words = lambda t: t.isoformat().replace("+00:00", "Z")  # noqa: E731 - the format posts are stored in
    since, _checked_until = _checked_until, words(now)
    row = not since or conn.execute("SELECT 1 FROM cms_posts WHERE status = 'published' AND published_at > ? AND published_at <= ?"
                       " LIMIT 1", (since, _checked_until)).fetchone()
    if not row:
        return False
    from . import cms_seo

    cms_seo.reset_cache()  # the sitemap it keeps for 5 minutes doesn't have the post yet
    ask()
    return True
