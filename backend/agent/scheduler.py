"""Daily automatic run: every morning, search jobs for every active user and email new matches.

- Runs inside the web server (a background thread), once per day at the admin's chosen hour (India time, IST).
- With several server processes, a database "claim" makes sure only one of them runs it.
- Users are run one after another, so the shared job pool makes every user after the first fast.
- AI scoring is used when the user's AI is available and the daily limit allows it; otherwise
  the run still fetches and filters jobs (free) and the AI scores them on a later run.
- Users inactive for INACTIVE_DAYS are skipped, so nobody pays for accounts nobody uses.

Disable entirely with APPLYALTER_SCHEDULER=off (tests do this; JOBPILOT_SCHEDULER also works).
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from . import account, coins, db, errors, followup, mailer, platform_settings, runs
from .config import search_ready

log = logging.getLogger(__name__)

CLAIM_KEY = "auto_run:last_date"
# The daily hour is India time whatever the server's clock is (Render runs on UTC: 7 there was 12:30 PM IST).
IST = timezone(timedelta(hours=5, minutes=30), "IST")
CHECK_EVERY_SECONDS = 60
INDEXNOW_EVERY_SECONDS = 3600  # tell search engines about new or edited pages at most hourly
_last_indexnow = [0.0]
INACTIVE_DAYS = 14
DIGEST_MAX_JOBS = 8

_thread: threading.Thread | None = None
_running = threading.Lock()   # held while a daily pass is in progress (this process)
_live_lock = threading.Lock()
LIVE_PROGRESS: dict | None = None


def _live_init(started_at: str) -> None:
    global LIVE_PROGRESS
    with _live_lock:
        LIVE_PROGRESS = {
            "started_at": started_at,
            "stage": "starting",
            "phase": "Starting daily automatic search",
            "catalog_done": 0,
            "catalog_total": 0,
            "catalog_current": [],
            "users_total": 0,
            "users_done": 0,
            "users_run": 0,
            "users_skipped": 0,
            "emails_sent": 0,
            "errors_count": 0,
            "active_tasks": {},
            "recent_done": [],
        }


def _live_update(**fields) -> None:
    with _live_lock:
        if LIVE_PROGRESS is None:
            return
        LIVE_PROGRESS.update(fields)


def _live_note(line: str) -> None:
    with _live_lock:
        if LIVE_PROGRESS is None:
            return
        LIVE_PROGRESS["recent_done"] = (LIVE_PROGRESS["recent_done"] + [line])[-10:]


def _live_active(uid: int, label: str) -> None:
    with _live_lock:
        if LIVE_PROGRESS is None:
            return
        LIVE_PROGRESS["active_tasks"][uid] = label


def _live_done_user(uid: int, note: str, *, run_delta: int = 0, skip_delta: int = 0,
                    email_delta: int = 0, err_delta: int = 0) -> None:
    with _live_lock:
        if LIVE_PROGRESS is None:
            return
        LIVE_PROGRESS["active_tasks"].pop(uid, None)
        LIVE_PROGRESS["users_done"] += 1
        LIVE_PROGRESS["users_run"] += run_delta
        LIVE_PROGRESS["users_skipped"] += skip_delta
        LIVE_PROGRESS["emails_sent"] += email_delta
        LIVE_PROGRESS["errors_count"] += err_delta
        LIVE_PROGRESS["recent_done"] = (LIVE_PROGRESS["recent_done"] + [note])[-10:]
        LIVE_PROGRESS["phase"] = (
            f"Scanning users ({LIVE_PROGRESS['users_done']}/{LIVE_PROGRESS['users_total']})"
        )


def _live_snapshot() -> dict | None:
    with _live_lock:
        if LIVE_PROGRESS is None:
            return None
        return {
            **LIVE_PROGRESS,
            "active_tasks": list(LIVE_PROGRESS["active_tasks"].values()),
            "recent_done": list(LIVE_PROGRESS["recent_done"]),
        }


def _live_clear() -> None:
    global LIVE_PROGRESS
    with _live_lock:
        LIVE_PROGRESS = None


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
    if not (ctx.cfg.get("schedule", {}).get("email_digest") and mailer.general_configured() and ctx.email_verified):
        return
    # Searches don't run AI (a job is scored when the user asks), so the best new jobs are the ones that share
    # the most skills with the user's list.
    limit = DIGEST_MAX_JOBS
    rows = conn.execute(
        """SELECT id, title, company, location, skill_matches FROM jobs
           WHERE user_id = ? AND fetched_at >= ? AND status = 'new' AND json_array_length(skill_matches) > 0
           ORDER BY json_array_length(skill_matches) DESC, id DESC LIMIT ?""",
        (ctx.user_id, since, limit)).fetchall()
    nudges = followup.due(conn, ctx.user_id)
    if not rows and not nudges:
        return
    user = db.user_by_id(conn, ctx.user_id)
    parts = []
    blocks: list[dict] = []
    app_base = mailer.app_url()
    if rows:
        lines = []
        for r in rows:
            skills = json.loads(r["skill_matches"] or "[]")
            skill_text = ", ".join(skills[:6])
            lines.append(f"- {r['title']} at {r['company']} ({r['location'] or 'location not listed'})\n"
                         f"      Matches your skills: {skill_text}")
            blocks.append({
                "type": "job_card",
                "title": r["title"],
                "meta": f"{r['company']} · {r['location'] or 'Location flexible'}",
                "pill": f"{len(skills)} skill match{'es' if len(skills) != 1 else ''}",
                "summary": f"Matches your skills: {skill_text}" if skill_text else "",
                "link_label": "View & tailor resume →",
                "link_url": f"{app_base}/jobs/{r['id']}",
            })
        parts.append("Today's search found these jobs that fit your skills:\n\n" + "\n".join(lines)
                     + f"\n\nOpen a job to check your AI match score and apply: {app_base}/jobs")
    if nudges:
        lines = [f"- {r['title']} at {r['company']} (applied {str(r['applied_at'])[:10]})" for r in nudges]
        parts.append(f"No answer yet on {len(nudges)} application{'s' if len(nudges) > 1 else ''}. "
                     "A short follow-up often gets a reply:\n\n" + "\n".join(lines)
                     + f"\n\nReady-made messages: {app_base}/tracker")
        blocks.append({"type": "section_label", "text": "Follow-up reminders"})
        for r in nudges:
            blocks.append({
                "type": "job_card",
                "title": r["title"],
                "meta": f"{r['company']} · Applied {str(r['applied_at'])[:10]}",
                "pill": "Follow up",
                "link_label": "Open follow-up drafts →",
                "link_url": f"{app_base}/tracker",
            })
    if rows:
        subject = f"{len(rows)} new job match{'es' if len(rows) > 1 else ''} for you today"
        headline = f"{len(rows)} strong match{'es' if len(rows) > 1 else ''} found today"
        if nudges:
            subject += f" + {len(nudges)} follow-up{'s' if len(nudges) > 1 else ''}"
    else:
        subject = f"{len(nudges)} application{'s' if len(nudges) > 1 else ''} to follow up on"
        headline = subject
    cta_url = f"{app_base}/jobs" if rows else f"{app_base}/tracker"
    cta_label = "See my matches" if rows else "Open tracker"
    blocks.append({"type": "button", "label": f"{cta_label} →", "url": cta_url, "fallback": False})
    blocks.append({"type": "muted", "text": "You can turn off these emails or adjust your daily search in Settings."})
    template = {
        "headline": headline,
        "subtitle": f"Hi {user['name']} — ranked against your saved resume & skills",
        "blocks": blocks,
    }
    body = "\n\n".join(parts)
    mailer.send_general_email(user["email"], subject, f"""Hi {user['name']},

{body}

You can turn off these emails or the daily search in Settings.
""", kind="digest", button=(cta_label, cta_url), unsubscribe_user=user["id"], template=template)


PARALLEL_USERS = 2  # users searched at the same time (default; admin setting "auto_run_parallel")


def _run_one(uid: int, force: bool, report: PassReport, lock: threading.Lock) -> None:
    """One user's daily search + digest using short-lived DB connections (releases the pool during scraping)."""
    try:
        _live_active(uid, f"User #{uid}: checking eligibility…")
        conn = db.connect()
        try:
            ctx = account.context(conn, uid)
        finally:
            conn.close()
        if not search_ready(ctx.cfg) or (not force and not ctx.cfg.get("schedule", {}).get("daily_run", True)):
            with lock:
                report.users_skipped += 1
            _live_done_user(uid, f"• User #{uid}: skipped (daily search not configured/off)", skip_delta=1)
            return
        if runs.begin(uid, trigger="auto") is None:  # user is running one by hand
            with lock:
                report.users_skipped += 1
            _live_done_user(uid, f"• User #{uid}: skipped (already running)", skip_delta=1)
            return
        use_ai = False  # jobs get their AI score when the user asks for it (agent/coins.py)
        since = datetime.now().isoformat(timespec="seconds")
        _live_active(uid, f"User #{uid}: fetching & matching jobs…")
        res = runs.execute(ctx, use_ai)
        _live_active(uid, f"User #{uid}: checking daily digest email…")
        before = len(mailer.OUTBOX)
        conn = db.connect()
        try:
            _digest(conn, ctx, since)
        finally:
            conn.close()
        sent = len(mailer.OUTBOX) > before
        with lock:
            report.users_run += 1
            report.with_ai += int(use_ai)
            report.emails_sent += int(sent)
        new_n = res.new_jobs if res else 0
        _live_done_user(
            uid,
            f"✓ User #{uid}: {new_n} new job{'s' if new_n != 1 else ''}" + (" · digest queued" if sent else ""),
            run_delta=1,
            email_delta=int(sent),
        )
    except Exception as e:  # noqa: BLE001 - one user's problem must not stop the others
        log.exception("Daily run failed for user %s", uid)
        errors.record("scheduler", "daily run", e, user_id=uid)
        with lock:
            report.errors.append(f"user {uid}: {e}")
        _live_done_user(uid, f"✕ User #{uid}: failed ({type(e).__name__})", err_delta=1)


def run_pass(force: bool = False) -> PassReport | None:
    """One daily pass over all eligible users, several at a time. Returns None if a pass is already running.

    Most of a user's run is waiting on the network (job APIs, the AI), so a few in parallel cut the morning pass
    from hours to minutes: about 1 minute per user with AI scoring -> 500 users took ~8 h one by one, ~2 h with 4.
    The shared job pool means users with similar searches mostly reuse each other's fetches."""
    global LAST_REPORT
    if not _running.acquire(blocking=False):
        return None
    started = datetime.now().isoformat(timespec="seconds")
    report = PassReport(started_at=started)
    lock = threading.Lock()
    _live_init(started)
    try:
        # First refresh the shared company catalog, so every user's run below finds today's openings.
        from . import catalog
        if catalog.AUTO_SWEEP:
            _live_update(stage="catalog", phase="Checking company catalog boards…")
            try:
                def _on_cat(done: int, total: int, cur: list[str]) -> None:
                    _live_update(
                        stage="catalog",
                        phase=f"Sweeping company catalog ({done}/{total} boards)" if total else "Company catalog up to date",
                        catalog_done=done,
                        catalog_total=total,
                        catalog_current=cur[:6],
                    )
                sw = catalog.sweep(on_progress=_on_cat)
                if sw:
                    _live_note(f"✓ Catalog sweep done ({sw['companies_read']}/{sw['due']} boards in {sw['seconds']}s)")
                else:
                    _live_note("• Catalog sweep skipped (already running)")
                # Once a week: look for more company boards with India jobs (runs in the background).
                from . import platform_settings as _ps
                c2 = db.connect()
                try:
                    skey = _ps.keys(c2).get("serper_key")
                    if skey and catalog.discovery_due(c2) and catalog.discover_in_background(skey):
                        _live_note("• Looking for more company boards (weekly discovery, in the background)")
                finally:
                    c2.close()
            except Exception:  # noqa: BLE001 - users still get every other source
                log.exception("Catalog sweep failed")
                _live_note("✕ Catalog sweep hit an error (continuing to users)")
        conn = db.connect()
        try:
            users = eligible_users(conn)
            workers = int(platform_settings.settings(conn).get("auto_run_parallel") or PARALLEL_USERS)
        finally:
            conn.close()
        _live_update(
            stage="users",
            users_total=len(users),
            catalog_current=[],
            phase=f"Scanning users (0/{len(users)})" if users else "No eligible users to scan",
        )
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=max(1, workers), thread_name_prefix="daily-run") as pool:
            for uid in users:
                pool.submit(_run_one, uid, force, report, lock)
    finally:
        report.finished_at = datetime.now().isoformat(timespec="seconds")
        LAST_REPORT = report
        _live_clear()
        _running.release()
    log.info("Daily run done: %s", report)
    return report


def tick(now: datetime | None = None) -> bool:
    """Run today's pass if it's time (IST) and nobody ran it yet. True if this call ran it."""
    now = now or datetime.now(IST)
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


def send_coin_reminders(now: datetime | None = None) -> int:
    """"Your coins expire soon" emails, about 3 days before (once per batch of coins, see coins.py). Coins that never
    expire get none. Runs on every scheduler check, whether or not the daily search is switched on. Returns emails
    sent."""
    if not mailer.general_configured():
        return 0
    conn = db.connect()
    sent = 0
    try:
        for uid, n, when in coins.due_expiry_reminders(conn, now):
            user = db.user_by_id(conn, uid)
            if not user or user["disabled"] or not user["email_verified"]:
                continue
            day = datetime.fromisoformat(when).strftime("%d %b")
            jobs_url = f"{mailer.app_url()}/jobs"
            account_url = f"{mailer.app_url()}/account"
            amount, expire = coins.unit(n), ("expires" if n == 1 else "expire")
            text = (f"Hi {user['name']},\n\n{amount} in your ApplyAlter account {expire} on {day}. Use them for match "
                    f"scores, tailored resumes, cover letters or interview prep before then:\n\n"
                    f"{jobs_url}\n\nYour balance and history: {account_url}\n")
            template = {
                "headline": f"{amount} {expire} on {day}",
                "subtitle": f"Hi {user['name']}, don't let your balance go unused.",
                "blocks": [
                    {
                        "type": "highlight",
                        "title": f"Expiring balance: {amount}",
                        "text": f"Use them before {day} on AI Resume Score, tailored resumes, cover letters, or interview prep.",
                    },
                    {"type": "button", "label": "Use my sparks →", "url": jobs_url, "fallback": False},
                    {"type": "secondary_link", "label": "View balance & history", "url": account_url},
                ],
            }
            try:
                mailer.send_general_email(user["email"], f"{amount} {expire} on {day}", text, kind="coin_reminder",
                                          button=("Use my sparks", jobs_url), template=template)
                sent += 1
            except Exception as e:  # noqa: BLE001 - one bad address must not stop the others
                log.warning("Coin reminder to user %s failed: %s", uid, e)
                errors.record("scheduler", "coin reminder", e, user_id=uid)
    finally:
        conn.close()
    return sent


def _loop() -> None:
    while True:
        try:
            tick()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Scheduler tick failed")
            errors.record("scheduler", "scheduler tick", e)
        try:
            send_coin_reminders()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Coin reminders failed")
            errors.record("scheduler", "coin reminders", e)
        if time.time() - _last_indexnow[0] >= INDEXNOW_EVERY_SECONDS:
            _last_indexnow[0] = time.time()
            try:
                from . import integrations
                c = db.connect()
                try:
                    integrations.indexnow_changed(c)  # new or edited public pages -> Bing & co.
                finally:
                    c.close()
            except Exception as e:  # noqa: BLE001 - keep the scheduler alive
                log.exception("IndexNow ping failed")
                errors.record("scheduler", "indexnow", e)
        try:
            mailer.flush_queue()  # queued emails held back by yesterday's limit, and retries
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Email queue failed")
            errors.record("scheduler", "email queue", e)
        time.sleep(CHECK_EVERY_SECONDS)


def start() -> None:
    global _thread
    if (os.getenv("APPLYALTER_SCHEDULER") or os.getenv("JOBPILOT_SCHEDULER") or "on").lower() == "off" or (_thread and _thread.is_alive()):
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
        "live": _live_snapshot() if is_running() else None,
        "last_report": r.__dict__ if r else None,
        "email_configured": mailer.general_configured(),
    }
