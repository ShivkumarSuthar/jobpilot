"""Daily automatic run: once a day, search jobs for every active user and email (and list in the app) new matches.

- Each user picks the hour they want their list by (India time, `schedule.hour`; empty = the admin's
  `auto_run_hour`). Their search starts in the hour before it, at a minute fixed per user (`slot_minute`), so
  people who pick the same hour are spread over that hour instead of all starting at once. Searches then wait in
  one small worker pool (`auto_run_parallel` at a time), so even a busy hour never fires many at the same moment.
- Runs inside the web server (a background thread, checked every minute) or from an outside cron.
- With several server processes, a per-user booking in `daily_runs` makes sure only one of them runs a user.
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
import zlib
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from . import account, coins, db, errors, followup, mailer, notify, outreach, platform_settings, runs, site_refresh
from .config import DAILY_HOURS, search_ready

log = logging.getLogger(__name__)

CLAIM_KEY = "auto_run:last_date"
# The daily hour is India time whatever the server's clock is (Render runs on UTC: 7 there was 12:30 PM IST).
IST = timezone(timedelta(hours=5, minutes=30), "IST")
CHECK_EVERY_SECONDS = 60
INDEXNOW_EVERY_SECONDS = 3600  # tell search engines about new or edited pages at most hourly
_last_indexnow = [0.0]
INACTIVE_DAYS = 14
SPREAD_MINUTES = 50  # searches start 60..10 minutes before the chosen hour, so the email lands before it
CATALOG_CLAIM_KEY = "auto_run:catalog_date"
PAUSE_CLAIM_KEY = "auto_run:pause_notice_date"
PRUNE_CLAIM_KEY = "auto_run:notify_prune_date"
# A booking from before this process started was lost with the process that held it (restart, deploy, crash): it is
# claimed again (db.claim_daily_run). A search "running" longer than this is taken as lost too.
LOST_RUNNING_MINUTES = 30
BOOTED_AT = datetime.now().isoformat(timespec="seconds")
# Users whose search is queued or running in this process: never re-claimed as lost while they are.
_in_flight: set[int] = set()
_in_flight_lock = threading.Lock()
# The user said no to our emails (the unsubscribe link or Settings): schedule.email_digest = false.
EMAILS_ON_SQL = "COALESCE(s.config_json::json->'schedule'->>'email_digest', 'true') <> 'false'"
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
    people = outreach.remind(conn, ctx.user_id)  # asked on LinkedIn: time to see who answered
    if not rows and not nudges and not people:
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
                "link_label": "View job",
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
                "meta": f"{r['company']} · Applied {datetime.fromisoformat(r['applied_at']):%d %b}",
                "link_label": "Open follow-up message",
                "link_url": f"{app_base}/tracker",
            })
    n_people = sum(len(j["people"]) for j in people)
    if people:
        parts.append(f"{n_people} {'people' if n_people > 1 else 'person'} to follow up with on LinkedIn:\n\n"
                     + "\n".join(f"- {j['title']} at {j['company']}: {', '.join(p['name'] for p in j['people'])}" for j in people)
                     + f"\n\nSee who answered: {app_base}{outreach.OPEN_PATH}")
        if rows or nudges:
            blocks.append({"type": "section_label", "text": "People to follow up with"})
        for j in people:
            n = len(j["people"])
            blocks.append({
                "type": "job_card",
                "title": j["title"],
                "meta": f"{j['company']} · {n} {'people' if n > 1 else 'person'}",
                "summary": ", ".join(p["name"] for p in j["people"]),
                "link_label": "See who answered",
                "link_url": f"{app_base}{outreach.OPEN_PATH}",
            })
    if rows:
        subject = f"{len(rows)} new job match{'es' if len(rows) > 1 else ''} for you today"
        headline = f"{len(rows)} new job{'s' if len(rows) > 1 else ''} for you today"
        if nudges:
            subject += f" + {len(nudges)} follow-up{'s' if len(nudges) > 1 else ''}"
        if people:
            subject += f" + {n_people} to follow up with"
    elif not nudges:
        subject = headline = f"{n_people} {'people' if n_people > 1 else 'person'} to follow up with today"
    else:
        subject = f"{len(nudges)} application{'s' if len(nudges) > 1 else ''} to follow up on"
        headline = subject
    cta_url = f"{app_base}/jobs" if rows else f"{app_base}/tracker" if nudges else f"{app_base}{outreach.OPEN_PATH}"
    cta_label = "See my matches" if rows else "Open tracker" if nudges else "See who answered"
    blocks.append({"type": "button", "label": cta_label, "url": cta_url, "fallback": False})
    template = {
        "headline": headline,
        "subtitle": (f"Hi {user['name']}, these match the most skills on your list." if rows
                     else f"Hi {user['name']}, a short follow-up often gets a reply." if nudges
                     else f"Hi {user['name']}, you wrote to them on LinkedIn. See who answered."),
        "blocks": blocks,
    }
    body = "\n\n".join(parts)
    mailer.send_general_email(user["email"], subject, f"""Hi {user['name']},

{body}

You can turn off these emails or the daily search in Settings.
""", kind="digest", button=(cta_label, cta_url), unsubscribe_user=user["id"], template=template)


PARALLEL_USERS = 2  # users searched at the same time (default; admin setting "auto_run_parallel")


def _today() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d")


def _save(uid: int, **fields) -> None:
    conn = db.connect()
    try:
        db.save_daily_run(conn, uid, _today(), **fields)
    finally:
        conn.close()


# Skips the user can fix get a notice; "off" (their choice) and "busy" (they're running one) don't.
_SKIP_NOTICE = {
    "no_role": ("Your daily search didn't run", "Add the role you're looking for so we know what to search.",
                "/settings"),
    "unverified": ("Your daily search didn't run", "Verify your mobile number to start the daily search.",
                   "/settings"),
    "email": ("Your daily search didn't run", "Confirm your email address to get the daily list.", "/settings"),
}


def _notice(fn, *args, **kw) -> None:
    conn = db.connect()
    try:
        fn(conn, *args, **kw)
    finally:
        conn.close()


def _failed_notice(conn) -> None:
    """One admin notice a day for failed daily runs, its count kept current."""
    day = _today()
    n = conn.execute("SELECT COUNT(*) AS n FROM daily_runs WHERE run_date = ? AND status = 'failed'",
                     (day,)).fetchone()["n"]
    notify.push_admins(conn, "admin_daily", f"daily_failed:{day}",
                       f"Daily search failed for {n} user{'s' if n != 1 else ''} today",
                       "The error log has the details.", "/admin/ops")


def _skip(uid: int, reason: str, note: str, report: PassReport, lock: threading.Lock) -> None:
    _save(uid, status="skipped", reason=reason, finished_at=datetime.now().isoformat(timespec="seconds"))
    if reason in _SKIP_NOTICE:
        title, body, link = _SKIP_NOTICE[reason]
        _notice(notify.push, uid, "daily_skipped", "daily_skip", title, body, link)
    with lock:
        report.users_skipped += 1
    _live_done_user(uid, f"• User #{uid}: skipped ({note})", skip_delta=1)


def _run_one(uid: int, force: bool, report: PassReport, lock: threading.Lock) -> None:
    """One user's daily search + digest using short-lived DB connections (releases the pool during scraping)."""
    with _in_flight_lock:
        _in_flight.add(uid)
    try:
        _run_one_inner(uid, force, report, lock)
    finally:
        with _in_flight_lock:
            _in_flight.discard(uid)


def _run_one_inner(uid: int, force: bool, report: PassReport, lock: threading.Lock) -> None:
    try:
        _live_active(uid, f"User #{uid}: checking eligibility…")
        conn = db.connect()
        try:
            ctx = account.context(conn, uid)
        finally:
            conn.close()
        if not search_ready(ctx.cfg):
            return _skip(uid, "no_role", "no role to search for", report, lock)
        if not force and not ctx.cfg.get("schedule", {}).get("daily_run", True):
            return _skip(uid, "off", "daily search off", report, lock)
        # the daily search starts once the account is verified (mobile number) and the email is confirmed
        if ctx.verification_required and not ctx.identity_verified:
            return _skip(uid, "unverified", "not verified", report, lock)
        if ctx.email_required and not ctx.email_verified:
            return _skip(uid, "email", "email not confirmed", report, lock)
        if runs.begin(uid, trigger="auto") is None:  # user is running one by hand
            return _skip(uid, "busy", "already running", report, lock)
        use_ai = False  # jobs get their AI score when the user asks for it (agent/coins.py)
        since = datetime.now().isoformat(timespec="seconds")
        _save(uid, status="running", reason=None, started_at=since, finished_at=None, new_jobs=0, emailed=0)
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
        new_n = res.new_jobs if res else 0
        _save(uid, status="done", new_jobs=new_n, emailed=int(sent),
              finished_at=datetime.now().isoformat(timespec="seconds"))
        _notice(notify.resolve, uid, "daily_skip")
        if new_n:
            _notice(notify.push, uid, "daily_ready", "daily_ready",
                    f"Your daily list is ready: {new_n} new job{'s' if new_n != 1 else ''}",
                    "Picked for your role today. Newest first.", "/dashboard")
        with lock:
            report.users_run += 1
            report.with_ai += int(use_ai)
            report.emails_sent += int(sent)
        _live_done_user(
            uid,
            f"✓ User #{uid}: {new_n} new job{'s' if new_n != 1 else ''}" + (" · digest queued" if sent else ""),
            run_delta=1,
            email_delta=int(sent),
        )
    except Exception as e:  # noqa: BLE001 - one user's problem must not stop the others
        log.exception("Daily run failed for user %s", uid)
        errors.record("scheduler", "daily run", e, user_id=uid)
        try:
            _save(uid, status="failed", reason=str(e)[:200], finished_at=datetime.now().isoformat(timespec="seconds"))
            _notice(_failed_notice)
        except Exception:  # noqa: BLE001
            log.exception("Could not record the failed daily run of user %s", uid)
        with lock:
            report.errors.append(f"user {uid}: {e}")
        _live_done_user(uid, f"✕ User #{uid}: failed ({type(e).__name__})", err_delta=1)


def _sweep_catalog() -> None:
    """Refresh the shared company catalog, so the user searches after it find today's openings."""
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
        _sweep_catalog()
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


def slot_minute(user_id: int) -> int:
    """The minute (0..SPREAD_MINUTES-1) within the hour before their chosen hour when this user's search starts.
    Fixed per user, and spread evenly, so a popular hour doesn't start everyone at the same moment."""
    return zlib.crc32(f"daily:{user_id}".encode()) % SPREAD_MINUTES


def user_hour(cfg: dict, default_hour: int) -> int:
    hour = (cfg.get("schedule") or {}).get("hour")
    return hour if isinstance(hour, int) and DAILY_HOURS[0] <= hour <= DAILY_HOURS[1] else _default_hour(default_hour)


def _default_hour(h) -> int:
    """The admin's hour, kept inside the hours a user may pick (the search starts in the hour before)."""
    return min(max(int(h), DAILY_HOURS[0]), DAILY_HOURS[1])


def starts_at(day: datetime, hour: int, user_id: int) -> datetime:
    """When this user's search starts on `day` (India time) for a list by `hour`."""
    base = day.astimezone(IST).replace(hour=hour, minute=0, second=0, microsecond=0)
    return base - timedelta(hours=1) + timedelta(minutes=slot_minute(user_id))


def due_users(conn, now: datetime) -> list[int]:
    """Users whose search should start by `now` and haven't had today's yet: active, not switched off."""
    cutoff = (datetime.now() - timedelta(days=INACTIVE_DAYS)).isoformat(timespec="seconds")
    default = _default_hour(platform_settings.settings(conn)["auto_run_hour"])
    rows = conn.execute(
        """SELECT u.id, s.config_json::json->'schedule'->>'hour' AS hour
           FROM users u LEFT JOIN user_settings s ON s.user_id = u.id
           LEFT JOIN daily_runs d ON d.user_id = u.id
           WHERE u.disabled = 0 AND (u.last_seen_at IS NULL OR u.last_seen_at >= ?)
             AND COALESCE(s.config_json::json->'schedule'->>'daily_run', 'true') <> 'false'
             AND (d.run_date IS NULL OR d.run_date <> ?)
           ORDER BY u.id""", (cutoff, now.strftime("%Y-%m-%d"))).fetchall()
    due = []
    for r in rows:
        try:
            hour = int(r["hour"]) if r["hour"] not in (None, "") else default
        except ValueError:
            hour = default
        if not DAILY_HOURS[0] <= hour <= DAILY_HOURS[1]:
            hour = default
        if starts_at(now, hour, r["id"]) <= now:
            due.append(r["id"])
    return due


_pool_lock = threading.Lock()
_pool: dict = {"executor": None, "size": 0}
_day_report = PassReport()
_day_lock = threading.Lock()


def _executor(size: int):
    """One worker pool per process: at most `size` users' searches at the same moment, the rest wait in line."""
    from concurrent.futures import ThreadPoolExecutor

    with _pool_lock:
        if _pool["executor"] is None or _pool["size"] != size:
            if _pool["executor"] is not None:
                _pool["executor"].shutdown(wait=False)  # the old one finishes what it holds
            _pool["executor"] = ThreadPoolExecutor(max_workers=size, thread_name_prefix="daily-run")
            _pool["size"] = size
        return _pool["executor"]


def tick(now: datetime | None = None) -> bool:
    """Start the searches that are due (each user's own slot, India time). True if this call started any."""
    now = now or datetime.now(IST)
    if now.tzinfo is None:
        now = now.replace(tzinfo=IST)
    conn = db.connect()
    try:
        try:
            notify.check_sources(conn)
        except Exception:  # noqa: BLE001 - a health notice must never stop the daily search
            log.exception("Source health check failed")
        try:
            site_refresh.check_scheduled(conn)
        except Exception:  # noqa: BLE001 - neither must a page refresh
            log.exception("Scheduled posts check failed")
        s = platform_settings.settings(conn)
        if not s["auto_run_enabled"]:
            return False
        today = now.strftime("%Y-%m-%d")
        claimed = [uid for uid in due_users(conn, now) if db.claim_daily_run(conn, uid, today)]
        claimed += _reclaim_lost(conn, today)
        if not claimed:
            return False
        workers = max(1, int(s.get("auto_run_parallel") or PARALLEL_USERS))
        sweep = db.claim_daily(conn, CATALOG_CLAIM_KEY, today)
    finally:
        conn.close()
    if sweep:  # the day's first searches: refresh the company catalog before them
        try:
            _sweep_catalog()
        except Exception:  # noqa: BLE001 - searches still use every other source
            log.exception("Catalog sweep failed")
    pool = _executor(workers)
    for uid in claimed:
        pool.submit(_run_one, uid, False, _day_report, _day_lock)
    log.info("Daily search started for %d user(s)", len(claimed))
    return True


def _reclaim_lost(conn, today: str) -> list[int]:
    """Today's bookings lost with a process that stopped (still queued from before this process started, or running
    since before it started or for over LOST_RUNNING_MINUTES): claimed again, once across processes."""
    running_before = max(BOOTED_AT, (datetime.now() - timedelta(minutes=LOST_RUNNING_MINUTES))
                         .isoformat(timespec="seconds"))
    rows = conn.execute(
        """SELECT user_id FROM daily_runs WHERE run_date = ? AND finished_at IS NULL
             AND ((status = 'queued' AND COALESCE(claimed_at, '') < ?)
               OR (status = 'running' AND COALESCE(started_at, '') < ?))""",
        (today, BOOTED_AT, running_before)).fetchall()
    with _in_flight_lock:
        mine = set(_in_flight)
    out = [r["user_id"] for r in rows if r["user_id"] not in mine
           and db.claim_daily_run(conn, r["user_id"], today, queued_before=BOOTED_AT, running_before=running_before)]
    if out:
        log.info("Daily search re-queued for %d user(s) after a restart", len(out))
    return out


def send_pause_notices(now: datetime | None = None) -> int:
    """Once a day: tell users whose daily search stopped because they've been away INACTIVE_DAYS, once per time
    away (a new visit restarts it, and a later absence may email again). Returns emails sent."""
    if not mailer.general_configured():
        return 0
    now = now or datetime.now(IST)
    conn = db.connect()
    sent = 0
    try:
        if not db.claim_daily(conn, PAUSE_CLAIM_KEY, now.strftime("%Y-%m-%d")):
            return 0
        cutoff = (datetime.now() - timedelta(days=INACTIVE_DAYS)).isoformat(timespec="seconds")
        rows = conn.execute(
            """SELECT u.id, u.name, u.email FROM users u
               JOIN daily_runs d ON d.user_id = u.id
               LEFT JOIN user_settings s ON s.user_id = u.id
               WHERE u.disabled = 0 AND u.email_verified = 1 AND u.last_seen_at < ? AND d.status = 'done'
                 AND (d.paused_notice_at IS NULL OR d.paused_notice_at < u.last_seen_at)
                 AND COALESCE(s.config_json::json->'schedule'->>'daily_run', 'true') <> 'false'
                 AND """ + EMAILS_ON_SQL,
            (cutoff,)).fetchall()
        url = f"{mailer.app_url()}/dashboard"
        for r in rows:
            text = (f"Hi {r['name']},\n\nYou haven't visited ApplyAlter for {INACTIVE_DAYS} days, so we've paused your "
                    f"daily job search. Nothing is lost: open ApplyAlter once and it starts again the next morning.\n\n"
                    f"{url}\n")
            template = {
                "eyebrow": "",  # the headline already says it
                "headline": "Your daily job search is paused",
                "subtitle": f"Hi {r['name']}, we stopped it while you were away.",
                "blocks": [
                    {"type": "highlight", "title": "One visit restarts it",
                     "text": "Open ApplyAlter and your daily list comes back the next morning, at the time you chose."},
                    {"type": "button", "label": "Restart my daily search", "url": url, "fallback": False},
                ],
            }
            try:
                conn.park()  # sending only queues the email, on its own connection: don't hold two at once
                mailer.send_general_email(r["email"], "Your daily job search is paused", text, kind="digest",
                                          button=("Restart my daily search", url), unsubscribe_user=r["id"],
                                          template=template)
                conn.execute("UPDATE daily_runs SET paused_notice_at = ? WHERE user_id = ?",
                             (datetime.now().isoformat(timespec="seconds"), r["id"]))
                conn.commit()
                sent += 1
            except Exception as e:  # noqa: BLE001 - one bad address must not stop the others
                log.warning("Pause notice to user %s failed: %s", r["id"], e)
                errors.record("scheduler", "pause notice", e, user_id=r["id"])
    finally:
        conn.close()
    return sent


def send_coin_reminders(now: datetime | None = None) -> int:
    """"Your coins expire soon" emails, about 3 days before (once per batch of coins, see coins.py). Coins that never
    expire and daily sparks get none, nor do people who turned our emails off (unsubscribe). Each email carries the
    one-click unsubscribe link. Runs on every scheduler check, whether or not the daily search is switched on.
    Returns emails sent."""
    if not mailer.general_configured():
        return 0
    conn = db.connect()
    sent = 0
    try:
        for uid, n, when in coins.due_expiry_reminders(conn, now):
            user = db.user_by_id(conn, uid)
            if not user or user["disabled"] or not user["email_verified"]:
                continue
            if not conn.execute(f"SELECT 1 FROM users u LEFT JOIN user_settings s ON s.user_id = u.id "
                                f"WHERE u.id = ? AND {EMAILS_ON_SQL}", (uid,)).fetchone():
                continue  # unsubscribed
            day = datetime.fromisoformat(when).strftime("%d %b")
            jobs_url = f"{mailer.app_url()}/jobs"
            account_url = f"{mailer.app_url()}/account"
            amount, expire = coins.unit(n), ("expires" if n == 1 else "expire")
            text = (f"Hi {user['name']},\n\n{amount} in your ApplyAlter account {expire} on {day}. Use them for match "
                    f"scores, tailored resumes and cover letters before then:\n\n"
                    f"{jobs_url}\n\nYour balance and history: {account_url}\n")
            template = {
                "headline": f"{amount} {expire} on {day}",
                "subtitle": f"Hi {user['name']}, don't let your balance go unused.",
                "blocks": [
                    {
                        "type": "highlight",
                        "title": "What you can use them for",
                        "text": "AI match scores, tailored resumes and cover letters.",
                    },
                    {"type": "button", "label": "Use my sparks", "url": jobs_url, "fallback": False},
                    {"type": "secondary_link", "label": "View balance & history", "url": account_url},
                ],
            }
            try:
                conn.park()  # sending only queues the email, on its own connection: don't hold two at once
                mailer.send_general_email(user["email"], f"{amount} {expire} on {day}", text, kind="coin_reminder",
                                          button=("Use my sparks", jobs_url), unsubscribe_user=uid,
                                          template=template)
                sent += 1
            except Exception as e:  # noqa: BLE001 - one bad address must not stop the others
                log.warning("Coin reminder to user %s failed: %s", uid, e)
                errors.record("scheduler", "coin reminder", e, user_id=uid)
    finally:
        conn.close()
    return sent


def prune_notices(now: datetime | None = None) -> int:
    """Once a day (across processes): bell notices older than notify.KEEP_DAYS go. Reading the bell never deletes."""
    now = now or datetime.now(IST)
    conn = db.connect()
    try:
        if not db.claim_daily(conn, PRUNE_CLAIM_KEY, now.strftime("%Y-%m-%d")):
            return 0
        return notify.prune(conn)
    finally:
        conn.close()


def _loop() -> None:
    while True:
        try:
            tick()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Scheduler tick failed")
            errors.record("scheduler", "scheduler tick", e)
        try:
            send_pause_notices()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Pause notices failed")
            errors.record("scheduler", "pause notices", e)
        try:
            send_coin_reminders()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Coin reminders failed")
            errors.record("scheduler", "coin reminders", e)
        try:
            prune_notices()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Bell prune failed")
            errors.record("scheduler", "bell prune", e)
        try:
            from . import auto_emails  # here: it needs admin_api, which needs this module
            auto_emails.run_due()
        except Exception as e:  # noqa: BLE001 - keep the scheduler alive
            log.exception("Auto emails failed")
            errors.record("scheduler", "auto emails", e)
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
    today = dict(conn.execute("SELECT status, COUNT(*) FROM daily_runs WHERE run_date = ? GROUP BY status",
                              (_today(),)).fetchall())
    last_date = conn.execute("SELECT MAX(run_date) FROM daily_runs").fetchone()[0]
    return {
        "enabled": s["auto_run_enabled"],
        "hour": s["auto_run_hour"],  # the default; users may pick their own
        "last_date": last_date or db.get_setting(conn, CLAIM_KEY) or None,
        # today's searches so far, by state (queued, running, done, skipped, failed)
        "today": today,
        "running": is_running(),
        "live": _live_snapshot() if is_running() else None,
        "last_report": r.__dict__ if r else None,
        "email_configured": mailer.general_configured(),
    }


SKIP_REASONS = {
    "no_role": "Add the role you want, so we know what to search for.",
    "unverified": "Verify your mobile number to start the daily search.",
    "email": "Confirm your email: the daily list is sent there.",
    "off": "You switched the daily search off.",
    "busy": "A search you started yourself was running, so today's was skipped.",
}


def user_status(conn, ctx) -> dict:
    """Everything the daily-search card needs: is it on, what's missing, when the next list comes, how the last went."""
    s = ctx.platform or platform_settings.settings(conn)
    sched = ctx.cfg.get("schedule") or {}
    default = _default_hour(s.get("auto_run_hour", 6))
    hour = user_hour(ctx.cfg, default)
    steps = {
        "search": search_ready(ctx.cfg),
        "verified": not (ctx.verification_required and not ctx.identity_verified),
        "email": not (ctx.email_required and not ctx.email_verified),
    }
    chosen = bool(sched.get("daily_run", True))
    admin_on = bool(s.get("auto_run_enabled", True))
    ready = all(steps.values())
    row = db.daily_run(conn, ctx.user_id)
    now = datetime.now(IST)
    today = now.strftime("%Y-%m-%d")
    ran_today = bool(row and row["run_date"] == today)
    next_at, soon = None, False
    if chosen and admin_on and ready:
        when = now.replace(hour=hour, minute=0, second=0, microsecond=0)
        if ran_today:
            when += timedelta(days=1)
        elif when <= now:
            soon = True  # turned on (or the hour moved) after today's slot: it starts within a minute or two
        next_at = when.isoformat()
    last = None
    if row and row["status"] in ("done", "skipped", "failed", "running", "queued"):
        last = {
            "date": row["run_date"], "status": row["status"],
            "reason": SKIP_REASONS.get(row["reason"] or "") if row["status"] == "skipped" else None,
            "new_jobs": row["new_jobs"], "emailed": bool(row["emailed"]),
            "started_at": row["started_at"], "finished_at": row["finished_at"],
        }
    return {
        "on": chosen and admin_on and ready,
        "chosen": chosen,
        "admin_on": admin_on,
        "ready": ready,
        "steps": steps,
        "hour": hour,
        "custom_hour": isinstance(sched.get("hour"), int),
        "default_hour": default,
        "hours": list(range(DAILY_HOURS[0], DAILY_HOURS[1] + 1)),
        "email_digest": bool(sched.get("email_digest", True)),
        "next_at": next_at,
        "soon": soon,
        "last": last,
    }


def latest_jobs(conn, user_id: int, limit: int = 30) -> dict:
    """The jobs the user's latest daily search found (the same ones the email lists, and more), best first."""
    row = db.daily_run(conn, user_id)
    if not row or row["status"] != "done" or not row["started_at"]:
        return {"date": row["run_date"] if row else None, "jobs": []}
    rows = conn.execute(
        """SELECT id, title, company, location, status, skill_matches, score FROM jobs
           WHERE user_id = ? AND fetched_at >= ?
           ORDER BY json_array_length(skill_matches) DESC, id DESC LIMIT ?""",
        (user_id, row["started_at"], limit)).fetchall()
    jobs = []
    for r in rows:
        skills = json.loads(r["skill_matches"] or "[]")
        jobs.append({"id": r["id"], "title": r["title"], "company": r["company"], "location": r["location"],
                     "status": r["status"], "score": r["score"], "skills": skills[:6], "skill_count": len(skills)})
    return {"date": row["run_date"], "finished_at": row["finished_at"], "jobs": jobs}
