"""Verified work emails for the recruiters / hiring managers people.py found. Accuracy first: nothing is guessed.

We never build "first.last@company.com" ourselves. An email is shown only when an email-finder service returns it
AND its own mailbox check says "valid" (not catch-all, not unknown). Otherwise the person stays email-less and the
user reaches them on LinkedIn (connection note) instead.

Provider (pluggable, the admin's key decides): Hunter.io Email Finder, looked up by the LinkedIn profile we already
have (linkedin_handle) plus name + company. We ask Hunter for verification_status=valid only, so a non-valid
address is neither returned nor charged. Extra checks of our own:
  * the address must belong to THIS company (Hunter's company name or domain matches the job's company): a person
    who moved on gets the new employer's email from Hunter, which is the wrong inbox for this job;
  * accept_all (catch-all) domains are dropped: "valid" there proves nothing.

Shared cache (contact_emails, by profile URL): every user who sees the same person gets the answer free.
  valid  kept VALID_DAYS (people change jobs), then looked up again
  none   "no verified email" kept NONE_DAYS, so we don't ask again and again
  bad    a user's mail bounced: never shown again, never looked up again
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta

import requests

from .trust import norm

HUNTER_FINDER = "https://api.hunter.io/v2/email-finder"
TIMEOUT = 25
VALID_DAYS = 90
NONE_DAYS = 30

EMAIL = re.compile(r"^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
PROFILE = re.compile(r"^https?://([a-z]{2,3}\.)?(www\.)?linkedin\.com/in/([^/?#]+)/?$", re.I)


class EmailFindError(Exception):
    """Shown to the user."""


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def canon_url(url: str) -> str:
    m = PROFILE.match((url or "").strip().split("?")[0])
    return f"https://www.linkedin.com/in/{m.group(3).lower()}" if m else ""


def _row(conn, url: str):
    return conn.execute("SELECT email, status, source, checked_at FROM contact_emails WHERE profile_url = ?",
                        (canon_url(url),)).fetchone()


def _fresh(row) -> bool:
    if not row:
        return False
    if row["status"] == "bad":
        return True  # never looked up again
    days = VALID_DAYS if row["status"] == "valid" else NONE_DAYS
    return datetime.fromisoformat(row["checked_at"]) >= datetime.now() - timedelta(days=days)


def known(conn, url: str) -> dict | None:
    """What we already know (free): {"email", "status": "valid"|"none"} or None (never checked / expired).
    A bounced address reads as "none": the UI never shows it."""
    row = _row(conn, url)
    if not _fresh(row):
        return None
    if row["status"] == "valid":
        return {"email": row["email"], "status": "valid"}
    return {"email": None, "status": "none"}


def annotate(conn, people: list[dict]) -> list[dict]:
    """Copy of the people list with each person's cached email status (email/email_status keys)."""
    out = []
    for p in people or []:
        k = known(conn, p.get("url", ""))
        out.append({**p, "email": k["email"] if k else None, "email_status": k["status"] if k else None})
    return out


def _put(conn, url: str, email: str | None, status: str, source: str) -> None:
    conn.execute(
        """INSERT INTO contact_emails (profile_url, email, status, source, checked_at) VALUES (?,?,?,?,?)
           ON CONFLICT(profile_url) DO UPDATE SET email=excluded.email, status=excluded.status,
               source=excluded.source, checked_at=excluded.checked_at""",
        (canon_url(url), email, status, source, _now()),
    )
    conn.commit()


def found_this_month(conn) -> int:
    """Verified emails the provider returned this calendar month (what the free plan counts)."""
    month = datetime.now().strftime("%Y-%m")
    row = conn.execute("SELECT COUNT(*) FROM contact_emails WHERE source = 'hunter' AND status IN ('valid','bad') "
                       "AND checked_at >= ?", (f"{month}-01",)).fetchone()
    return int(row[0] or 0)


def _same_company(company: str, data: dict) -> bool:
    """Does Hunter's answer belong to the job's company? Compares the company's core name ("acme") with
    Hunter's company name and the email's domain."""
    from .people import company_core
    want = company_core(company)
    if not want:
        return False
    theirs = f" {norm(data.get('company') or '')} "
    domain = (data.get("email") or "").rsplit("@", 1)[-1].lower()
    squashed = want.replace(" ", "")
    return f" {want} " in theirs or (len(squashed) >= 3 and squashed in domain.replace("-", ""))


def _hunter(key: str, url: str, name: str, company: str) -> dict | None:
    from . import errors
    handle = PROFILE.match(canon_url(url)).group(3)
    params = {"api_key": key, "linkedin_handle": handle, "company": company,
              "verification_status": "valid", "max_duration": 15}
    if name.strip():
        params["full_name"] = name.strip()[:100]
    try:
        r = requests.get(HUNTER_FINDER, params=params, timeout=TIMEOUT)
    except requests.RequestException as e:
        errors.record("email_find", "Hunter.io not reachable", e, kind="EmailFindDown")
        raise EmailFindError("Email search didn't answer. Please try again in a minute.") from e
    if r.status_code == 401:
        errors.record("email_find", "Hunter.io key rejected", kind="EmailFindKey",
                      message="Hunter answered 401: replace the key under Admin -> Keys & Settings.")
        raise EmailFindError("Email search isn't working right now. We've been told and are fixing it.")
    if r.status_code in (403, 429):
        errors.record("email_find", "Hunter.io limit reached", kind="EmailFindQuota",
                      message=f"Hunter answered {r.status_code}: {r.text[:300]}")
        raise EmailFindError("Email search has reached its limit for now. Please try again later.")
    if r.status_code in (400, 404, 451):  # unknown person / bad handle / person asked not to be processed
        return None
    if r.status_code != 200:
        errors.record("email_find", "Hunter.io error", kind="EmailFindError",
                      message=f"Hunter answered {r.status_code}", detail=r.text[:2000])
        raise EmailFindError("Email search isn't working right now. Please try again later.")
    try:
        return (r.json() or {}).get("data") or None
    except ValueError:
        return None


def _accept(data: dict | None, company: str) -> str | None:
    """The email, only if it passes every accuracy check."""
    if not data:
        return None
    email = (data.get("email") or "").strip().lower()
    status = ((data.get("verification") or {}).get("status") or "").lower()
    if not EMAIL.match(email) or status != "valid" or data.get("accept_all"):
        return None
    if not _same_company(company, data):
        return None
    return email


def lookup(conn, key: str, url: str, name: str, company: str) -> dict:
    """Look a person up (provider call). Returns {"email", "status"}; status "valid" or "none".
    Call known() first: this always asks the provider."""
    if not canon_url(url):
        raise EmailFindError("That isn't a LinkedIn profile link.")
    email = _accept(_hunter(key, url, name, company), company)
    _put(conn, url, email, "valid" if email else "none", "hunter")
    return {"email": email, "status": "valid" if email else "none"}


def report_bounce(conn, email: str) -> int:
    """A user's mail to this address bounced (or it's someone else now): hide it for everyone."""
    email = (email or "").strip().lower()
    if not EMAIL.match(email):
        return 0
    cur = conn.execute("UPDATE contact_emails SET status = 'bad', checked_at = ? WHERE email = ? AND status = 'valid'",
                       (_now(), email))
    conn.commit()
    return cur.rowcount or 0
