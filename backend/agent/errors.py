"""Know when something breaks for users.

Unexpected errors (API requests, agent runs, the daily scheduler, and crashes in users' browsers) are saved,
grouped by a fingerprint (where + what kind), so one bug that hits 300 times is one row with a count.
The admin sees them in the admin panel and gets an email at once for a NEW kind of error, with the full log
(who, which page, the request, the traceback), and again when it keeps happening (10th, 100th, 1000th time).
Otherwise at most one email per error per day, and at most MAX_EMAILS_PER_DAY in total, so a broken source
doesn't flood the inbox. Emails go out in the background: the user's request never waits for them.

Each API request sets REQUEST (api.py middleware), so an error recorded anywhere while serving it, even deep in
the AI or search code, carries who and where.

Every error is also appended to a plain log file, <data dir>/logs/errors.log (rotated: 5 files of 5 MB), with
the full detail, so it can be read with `tail -f` on the server even when the database is the thing that broke.
Users never see any of this: they get a calm "busy" message (api.py); the admin gets the whole story.

Never raises: recording an error must not cause another one.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import threading
import time
import traceback
from contextvars import ContextVar
from datetime import datetime, timedelta

from logging.handlers import RotatingFileHandler

from . import db, mailer
from .paths import DATA_DIR

log = logging.getLogger(__name__)

# The error log file (see the module docstring). Opened on first use; a server that can't write it just skips it.
_file_log: logging.Logger | None = None
_file_lock = threading.Lock()


def _error_file() -> logging.Logger | None:
    global _file_log
    if _file_log is not None:
        return _file_log
    with _file_lock:
        if _file_log is None:
            try:
                folder = DATA_DIR / "logs"
                folder.mkdir(parents=True, exist_ok=True)
                handler = RotatingFileHandler(folder / "errors.log", maxBytes=5_000_000, backupCount=5, encoding="utf-8")
                handler.setFormatter(logging.Formatter("%(message)s"))
                lg = logging.getLogger("applyalter.errorfile")
                lg.setLevel(logging.INFO)
                lg.propagate = False  # only this file, not the console again
                lg.addHandler(handler)
                _file_log = lg
            except Exception:  # noqa: BLE001 - read-only disk and the like: the database copy is enough
                log.warning("Error log file not writable; errors go to the database only")
                _file_log = logging.getLogger("applyalter.errorfile.off")
                _file_log.disabled = True
    return _file_log


def _to_file(source: str, place: str, kind: str, message: str, detail: str, fp: str) -> None:
    try:
        lg = _error_file()
        if lg and not lg.disabled:
            stamp = datetime.now().isoformat(timespec="seconds")
            lg.info("=" * 100 + f"\n{stamp}  [{source}] {place}  {kind}: {message}\nfingerprint {fp}\n{detail}\n")
    except Exception:  # noqa: BLE001
        pass

MAX_DETAIL = 6000
MAX_EMAILS_PER_DAY = 20
REPEAT_ALERTS = (10, 100, 1000)  # also email when an error has happened this many times
# The request being served: {"method", "path", "user_id", "ip", "agent"} (set by api.py; None outside requests)
REQUEST: ContextVar[dict | None] = ContextVar("applyalter_request", default=None)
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


_POOL_TIMEOUT_COOLDOWN_S = 60.0
_last_pool_db_write: dict[str, float] = {}
_pool_db_lock = threading.Lock()


def _allow_pool_db_write() -> bool:
    scope = db.scope()
    now = time.monotonic()
    with _pool_db_lock:
        last = _last_pool_db_write.get(scope, 0.0)
        if now - last < _POOL_TIMEOUT_COOLDOWN_S:
            return False
        _last_pool_db_write[scope] = now
        return True


def record(source: str, place: str, exc: BaseException | None = None, *, kind: str = "", message: str = "",
           detail: str = "", user_id: int | None = None) -> None:
    try:
        if exc is not None:
            kind = kind or type(exc).__name__
            message = message or str(exc)
            if not detail:
                detail = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
                if exc.__traceback__ is None:
                    detail = "Traceback (caller):\n" + "".join(traceback.format_stack()[:-1]) + detail
        req = REQUEST.get()
        if req and user_id is None:
            user_id = req.get("user_id")
        kind, message = (kind or "Error")[:120], _scrub(message or "")[:500]
        is_pool_timeout = kind == "PoolTimeout"
        detail = _context(req, user_id, lookup_user=not is_pool_timeout, with_email=source == "report") + (detail or "")
        if len(detail) > MAX_DETAIL:  # keep the head (who/where) and the end of the traceback
            detail = detail[:800] + "\n...\n" + detail[-(MAX_DETAIL - 805):]
        detail = _scrub(detail)
        place = re.sub(r"/\d+", "/{id}", place)[:200]
        fp = _fingerprint(source, place, kind, detail)
        _to_file(source, place, kind, message, detail, fp)  # first, so it's kept even if the database is down
        if user_id and source != "report":  # their timeline in Admin -> Users -> Activity (memory only here)
            from . import activity

            activity.note(user_id, "error", page=place, detail=kind)
        if is_pool_timeout and not _allow_pool_db_write():
            return  # file log already has it; don't pile onto an exhausted pool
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
            _maybe_notify(conn, fp)
            _maybe_email(conn, fp)
            from . import autofix  # a NEW error may open a GitHub issue for the AI fixer (off by default)
            autofix.maybe_open(conn, fp, _spawn)
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - never let error reporting break the app
        log.exception("Could not record an error")


def _context(req: dict | None, user_id: int | None, *, lookup_user: bool = True, with_email: bool = False) -> str:
    """The head of every log: when, where (environment), who, and which request."""
    lines = [f"Time: {datetime.now().isoformat(timespec='seconds')}",
             f"Environment: {os.getenv('APPLYALTER_ENV') or 'development'}"]
    if user_id:
        if not lookup_user:
            lines.append(f"User: #{user_id}")
        else:
            try:
                conn = db.connect()
                try:
                    u = conn.execute("SELECT email, role FROM users WHERE id = ?", (user_id,)).fetchone()
                finally:
                    conn.close()
                # id + role only for errors: this text also goes to errors.log, which outlives a deleted account.
                # A "Report this problem" note keeps the email, so the admin can write back.
                who = f" {u['email']}" if u and with_email else ""
                lines.append(f"User: #{user_id}{who} ({u['role']})" if u else f"User: #{user_id}")
            except Exception:  # noqa: BLE001
                lines.append(f"User: #{user_id}")
    if req:
        lines.append(f"Request: {req.get('method')} {req.get('path')}")
        # no IP address: the privacy page promises none is kept (the user id is enough to find the person)
        if req.get("agent"):
            lines.append(f"Browser: {req['agent'][:200]}")
    return "\n".join(lines) + "\n\n"


def _maybe_notify(conn, fp: str) -> None:
    """Admin bell: a new error, and again (unread) at the times it is also mailed. User reports have their own."""
    row = conn.execute("SELECT source, place, kind, message, count FROM app_errors WHERE fingerprint = ?",
                       (fp,)).fetchone()
    if not row or row["source"] == "report" or not (row["count"] == 1 or row["count"] in REPEAT_ALERTS):
        return
    from . import notify
    title = (f"New error in {row['place']}" if row["count"] == 1
             else f"Error happened {row['count']} times: {row['place']}")
    notify.push_admins(conn, "admin_error", f"err:{fp}", title, f"{row['kind']}: {row['message']}"[:200],
                       "/admin/ops/errors")


def _maybe_email(conn, fp: str) -> None:
    row = conn.execute("SELECT * FROM app_errors WHERE fingerprint = ?", (fp,)).fetchone()
    if not row or not mailer.auth_configured():
        return
    now = datetime.now()
    # every user report is mailed (api.REPORT_LIMITER and MAX_EMAILS_PER_DAY keep that bounded)
    repeat = row["count"] in REPEAT_ALERTS or row["source"] == "report"
    if not repeat and row["emailed_at"] and datetime.fromisoformat(row["emailed_at"]) > now - timedelta(days=1):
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
    first = row["count"] == 1
    admin_errors_url = f"{mailer.app_url()}/admin/errors"
    body = (f"{'A new error' if first else 'An error is still happening'} on ApplyAlter ({row['source']}).\n\n"
            f"Where: {row['place']}\nError: {row['kind']}: {row['message']}\n"
            f"Seen {row['count']} time(s), first at {row['first_at']}, last at {row['last_at']}.\n\n"
            "Users were shown a friendly \"please try again\" message, not this error.\n\n"
            f"----- Full log -----\n{row['detail'] or '(no traceback)'}\n----- End of log -----\n\n"
            f"Admin panel: {admin_errors_url} (press \"Mark fixed\" after the fix)\n"
            "You get this at once for a new error, again at its 10th, 100th and 1000th time, "
            "otherwise at most once a day.")
    subject = f"[ApplyAlter {'NEW' if first else str(row['count']) + 'x'}] {row['kind']} in {row['place']}"[:150]
    template = {
        "headline": "Backend error detected" if first else f"Error repeated {row['count']}x",
        "blocks": [
            {
                "type": "kv",
                "rows": [
                    ("Source", str(row["source"])),
                    ("Where", str(row["place"])),
                    ("Error", f"{row['kind']}: {row['message']}"),
                    ("Seen", f"{row['count']} time(s) · last at {row['last_at']}"),
                ],
            },
            {"type": "code", "text": (row["detail"] or "(no traceback)")[:2500]},
            {"type": "muted", "text": "Users were shown a calm 'please try again' message, not this traceback."},
            {"type": "button", "label": "Open Admin Errors", "url": admin_errors_url, "fallback": False},
        ],
    }

    def send():  # in the background: the user's request must not wait for the mail server
        for to in admins:
            try:
                mailer.send_auth_email(to, subject, body, kind="alert",
                                       button=("Open Admin Errors", admin_errors_url),
                                       template=template)  # automated, no-reply channel
            except Exception:  # noqa: BLE001
                log.exception("Could not email an error alert")
    _spawn(send)


def _spawn(fn) -> None:
    """Run fn in the background (tests replace this to run it at once)."""
    threading.Thread(target=fn, daemon=True, name="error-alert").start()


def recent(conn, limit: int = 100) -> list[dict]:
    rows = conn.execute("SELECT * FROM app_errors ORDER BY last_at DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


def resolve(conn, fp: str) -> bool:
    cur = conn.execute("DELETE FROM app_errors WHERE fingerprint = ?", (fp,))
    conn.commit()
    from . import notify
    notify.drop_everywhere(conn, f"err:{fp}")
    return cur.rowcount > 0


def resolve_all(conn) -> int:
    cur = conn.execute("DELETE FROM app_errors")
    conn.commit()
    from . import notify
    notify.drop_everywhere(conn, "err:", prefix=True)
    return cur.rowcount or 0
