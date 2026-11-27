"""Is this job still open? Checked before you spend time applying.

  closed   the page is gone (404/410), says applications are closed, or its structured data has expired
  open     the page loads and still shows the job
  unknown  the site blocks automatic checks (403, captcha) or the link is a tracking redirect we can't follow

"unknown" is said plainly instead of guessing. One request per check, at most once a day per job unless the
user asks again. Uses the same SSRF-safe fetch as "Add a job".
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

from . import jobpage

RECHECK_HOURS = 24

CLOSED_PHRASES = re.compile(
    r"no longer accepting applications|this job (?:has )?(?:expired|is closed|is no longer available)|"
    r"(?:position|job|role|vacancy|requisition) (?:has been|is) (?:filled|closed)|job (?:posting )?(?:is )?no longer (?:active|available|exists)|"
    r"this posting (?:has been|is) (?:closed|removed)|applications? (?:are |is )?(?:now )?closed|"
    r"the job you are looking for (?:is no longer|has been|doesn'?t)|page you(?:'re| are) looking for (?:no longer exists|doesn'?t exist)",
    re.I,
)


def _expired(html_text: str, now: datetime) -> bool:
    for block in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', html_text, re.S | re.I):
        try:
            data = json.loads(block.strip())
        except ValueError:
            continue
        for p in jobpage._postings(data):
            until = p.get("validThrough")
            if not until:
                continue
            try:
                dt = datetime.fromisoformat(str(until).replace("Z", "+00:00"))
            except ValueError:
                continue
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            if dt < now:
                return True
    return False


def _visible_text(html_text: str) -> str:
    t = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", html_text, flags=re.S | re.I)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", t))


def check(url: str, title: str = "", now: datetime | None = None) -> tuple[str, str]:
    """(state, reason) for one job link."""
    now = now or datetime.now(timezone.utc)
    if not url:
        return "unknown", "No link saved for this job."
    try:
        status, final, body = jobpage.get(url)
    except jobpage.JobPageError as e:
        return "unknown", f"Couldn't check: {e}"
    if status in (404, 410):
        return "closed", "The job page has been removed."
    if status in (401, 403, 429) or status >= 500:
        return "unknown", "This site doesn't allow automatic checks. Open the link to see if it's still open."
    if status >= 400:
        return "unknown", f"The site answered with an error ({status})."
    if _expired(body, now):
        return "closed", "The posting's closing date has passed."
    text = _visible_text(body)
    m = CLOSED_PHRASES.search(text)
    if m:
        return "closed", f'The page says: "{m.group(0)}".'
    # Redirected away to a generic listings page? Then the job itself is likely gone.
    words = [w for w in re.findall(r"[a-z]{4,}", (title or "").lower())][:4]
    if final.rstrip("/") != url.strip().rstrip("/") and words and not any(w in text.lower() for w in words):
        return "closed", "The link now goes to a different page, without this job."
    return "open", "The job page is still up."


def due(checked_at: str | None, now: datetime | None = None) -> bool:
    if not checked_at:
        return True
    try:
        last = datetime.fromisoformat(checked_at)
    except ValueError:
        return True
    return (now or datetime.now()) - last >= timedelta(hours=RECHECK_HOURS)
