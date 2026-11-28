"""Know when something breaks for users.

Unexpected errors (API requests, agent runs, the daily scheduler, and crashes in users' browsers) are saved,
grouped by a fingerprint (where + what kind), so one bug that hits 300 times is one row with a count.
The admin sees them in the admin panel and gets an email for a NEW kind of error (at most one email per
error per day, and at most MAX_EMAILS_PER_DAY in total), so a broken source doesn't flood the inbox.

Never raises: recording an error must not cause another one.
"""
from __future__ import annotations

import hashlib
import logging
import re
import traceback
from datetime import datetime, timedelta

from . import db, mailer

log = logging.getLogger(__name__)

MAX_DETAIL = 6000
MAX_EMAILS_PER_DAY = 10
_sent_today: dict[str, int] = {}

# Table: app_errors (created in db.SCHEMA).

_SECRETS = re.compile(r"(sk-ant-[\w-]{6})[\w-]+|(AIza[\w-]{4})[\w-]+|((?:api[_-]?key|token|password|secret)[\"'=: ]+)[^\s\"',&]+", re.I)


def _scrub(text: str) -> str:
    return _SECRETS.sub(lambda m: (m.group(1) or m.group(2) or m.group(3) or "") + "[hidden]", text or "")


def _fingerprint(source: str, place: str, kind: str, detail: str) -> str:
    # Last frame of our own code identifies the bug; line numbers stay out so a small edit keeps the group.
    frames = re.findall(r'File ".*?(agent/[\w/]+\.py)", line \d+, in (\w+)', detail or "")
    where = frames[-1] if frames else ""
    return hashlib.sha1(f"{source}|{place}|{kind}|{where}".encode()).hexdigest()[:20]


def record(source: str, place: str, exc: BaseException | None = None, *, kind: str = "", message: str = "",
           detail: str = "", user_id: int | None = None) -> None:
    try:
        if exc is not None:
            kind = kind or type(exc).__name__
            message = message or str(exc)
            detail = detail or "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
        kind, message = (kind or "Error")[:120], _scrub(message or "")[:500]
        detail = _scrub(detail)[-MAX_DETAIL:]
        place = re.sub(r"/\d+", "/{id}", place)[:200]
        fp = _fingerprint(source, place, kind, detail)
        now = datetime.now().isoformat(timespec="seconds")
        conn = db.connect()
        try:
            conn.execute(
                """INSERT INTO app_errors (fingerprint, source, place, kind, message, detail, first_at, last_at, last_user)
                   VALUES (?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(fingerprint) DO UPDATE SET count = app_errors.count + 1, last_at = excluded.last_at,
                     message = excluded.message, detail = excluded.detail, last_user = excluded.last_user""",
                (fp, source, place, kind, message, detail, now, now, user_id))
            conn.commit()
            _maybe_email(conn, fp)
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - never let error reporting break the app
        log.exception("Could not record an error")


def _maybe_email(conn, fp: str) -> None:
    row = conn.execute("SELECT * FROM app_errors WHERE fingerprint = ?", (fp,)).fetchone()
    if not row or not mailer.is_configured():
        return
    now = datetime.now()
    if row["emailed_at"] and datetime.fromisoformat(row["emailed_at"]) > now - timedelta(days=1):
        return
    day = now.strftime("%Y-%m-%d")
    if _sent_today.get(day, 0) >= MAX_EMAILS_PER_DAY:
        return
    admins = [r["email"] for r in conn.execute("SELECT email FROM users WHERE role = 'admin' AND disabled = 0")]
    if not admins:
        return
    if day not in _sent_today:  # new day: forget yesterday's count
        _sent_today.clear()
    _sent_today[day] = _sent_today.get(day, 0) + 1
    conn.execute("UPDATE app_errors SET emailed_at = ? WHERE fingerprint = ?", (now.isoformat(timespec="seconds"), fp))
    conn.commit()
    body = (f"Something failed on ApplyAlter ({row['source']}).\n\nWhere: {row['place']}\nError: {row['kind']}: "
            f"{row['message']}\nSeen {row['count']} time(s), last at {row['last_at']}.\n\n"
            f"Details are in the admin panel: {mailer.app_url()}/admin#errors\n\n"
            f"You get at most one email per error per day.")
    for to in admins:
        mailer.send(to, f"ApplyAlter error: {row['kind']} in {row['place']}"[:150], body)


def recent(conn, limit: int = 50) -> list[dict]:
    rows = conn.execute("SELECT * FROM app_errors ORDER BY last_at DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


def resolve(conn, fp: str) -> bool:
    cur = conn.execute("DELETE FROM app_errors WHERE fingerprint = ?", (fp,))
    conn.commit()
    return cur.rowcount > 0
