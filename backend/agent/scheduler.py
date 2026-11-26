"""Daily automatic run: every morning, search jobs for every active user and email new matches.

- Runs inside the web server (a background thread), once per day at the admin's chosen hour.
- With several server processes, a database "claim" makes sure only one of them runs it.
- Users are run one after another, so the shared job pool makes every user after the first fast.
- AI scoring is used when the user's AI is available and the daily limit allows it; otherwise
  the run still fetches and filters jobs (free) and the AI scores them on a later run.
- Users inactive for INACTIVE_DAYS are skipped, so nobody pays for accounts nobody uses.

Disable entirely with JOBPILOT_SCHEDULER=off (tests do this).
"""
from __future__ import annotations

import logging
import os
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from . import account, backup, db, mailer, platform_settings, runs
from .providers import choose

log = logging.getLogger(__name__)

CLAIM_KEY = "auto_run:last_date"
CHECK_EVERY_SECONDS = 60
INACTIVE_DAYS = 14
DIGEST_MAX_JOBS = 8

_thread: threading.Thread | None = None
_running = threading.Lock()   # held while a daily pass is in progress (this process)


@dataclass
class PassReport:
    started_at: str = ""
    finished_at: str = ""
    users_run: int = 0
    users_skipped: int = 0
    with_ai: int = 0
    emails_sent: int = 0
    errors: list[str] = field(default_factory=list)


LAST_REPORT: PassReport | None = None


def is_running() -> bool:
    return _running.locked()


def eligible_users(conn) -> list[int]:
    cutoff = (datetime.now() - timedelta(days=INACTIVE_DAYS)).isoformat(timespec="seconds")
    rows = conn.execute(
        """SELECT id FROM users WHERE disabled = 0 AND (last_seen_at IS NULL OR last_seen_at >= ?)
           ORDER BY id""", (cutoff,)).fetchall()
    return [r[0] for r in rows]


def _digest(conn, ctx, since: str) -> None:
    """Email the user the good matches today's run found (only if there are any)."""
    if not (ctx.cfg.get("schedule", {}).get("email_digest") and mailer.is_configured() and ctx.email_verified):
        return
    min_score = int(ctx.cfg["ai"].get("show_min_score", 60))
    rows = conn.execute(
        """SELECT title, company, location, score, reason FROM jobs
           WHERE user_id = ? AND fetched_at >= ? AND score >= ? AND status = 'new'
           ORDER BY score DESC LIMIT ?""", (ctx.user_id, since, min_score, DIGEST_MAX_JOBS)).fetchall()
    if not rows:
        return
    user = db.user_by_id(conn, ctx.user_id)
    lines = [f"- {r['score']}  {r['title']} at {r['company']} ({r['location'] or 'location not listed'})\n"
             f"      {r['reason'] or ''}" for r in rows]
    mailer.send(user["email"], f"{len(rows)} new job match{'es' if len(rows) > 1 else ''} for you today",
                f"""Hi {user['name']},

Today's search found these jobs that fit your resume:

{chr(10).join(lines)}

Review them and apply: {mailer.app_url()}/

You can turn off these emails or the daily search in Settings.
""")


def run_pass(force: bool = False) -> PassReport | None:
    """One daily pass over all eligible users. Returns None if another pass is already running."""
    global LAST_REPORT
    if not _running.acquire(blocking=False):
        return None
    report = PassReport(started_at=datetime.now().isoformat(timespec="seconds"))
    try:
        conn = db.connect()
        try:
            for uid in eligible_users(conn):
                try:
                    ctx = account.context(conn, uid)
                    if not force and not ctx.cfg.get("schedule", {}).get("daily_run", True):
                        report.users_skipped += 1
                        continue
                    if runs.begin(uid, trigger="auto") is None:  # user is running one by hand
                        report.users_skipped += 1
                        continue
                    use_ai = bool(choose(ctx) and ctx.resume) and not runs.limit_reached(conn, ctx, "run")[0]
                    since = datetime.now().isoformat(timespec="seconds")
                    runs.execute(ctx, use_ai)
                    report.users_run += 1
                    report.with_ai += int(use_ai)
                    before = len(mailer.OUTBOX)
                    _digest(conn, ctx, since)
                    report.emails_sent += int(len(mailer.OUTBOX) > before)
                except Exception as e:  # noqa: BLE001 - one user's problem must not stop the others
                    log.exception("Daily run failed for user %s", uid)
                    report.errors.append(f"user {uid}: {e}")
        finally:
            conn.close()
    finally:
        report.finished_at = datetime.now().isoformat(timespec="seconds")
        LAST_REPORT = report
        _running.release()
    log.info("Daily run done: %s", report)
    return report


def tick(now: datetime | None = None) -> bool:
    """Run today's pass if it's time and nobody ran it yet. True if this call ran it."""
    now = now or datetime.now()
    conn = db.connect()
    try:
        s = platform_settings.settings(conn)
        if not s["auto_run_enabled"] or now.hour < int(s["auto_run_hour"]):
            return False
        if not db.claim_daily(conn, CLAIM_KEY, now.strftime("%Y-%m-%d")):
            return False
    finally:
        conn.close()
    run_pass()
    return True


def _loop() -> None:
    while True:
        try:
            tick()
        except Exception:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Scheduler tick failed")
        backup.auto_backup("daily")  # no-op unless the last backup is ~a day old
        time.sleep(CHECK_EVERY_SECONDS)


def start() -> None:
    global _thread
    if os.getenv("JOBPILOT_SCHEDULER", "on").lower() == "off" or (_thread and _thread.is_alive()):
        return
    _thread = threading.Thread(target=_loop, name="daily-scheduler", daemon=True)
    _thread.start()
    log.info("Daily scheduler started")


def status(conn) -> dict:
    s = platform_settings.settings(conn)
    r = LAST_REPORT
    return {
        "enabled": s["auto_run_enabled"],
        "hour": s["auto_run_hour"],
        "last_date": db.get_setting(conn, CLAIM_KEY) or None,
        "running": is_running(),
        "last_report": r.__dict__ if r else None,
        "email_configured": mailer.is_configured(),
    }
