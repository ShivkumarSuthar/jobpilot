"""What signed-in people actually do, on the website and in the extension, so the admin can see where they get stuck.

Three sources, all first-party (nothing leaves our server):
- every API call that changes something (POST/PUT/PATCH/DELETE) is noted by the API middleware (`note_action`):
  scoring, tailoring, uploads, searches, status changes... from the website and the extension alike, with no
  tracking code at each call site;
- the screens people open (`view`) and a heartbeat every 30 s while the screen is in front and they did something
  in the last minute, sent by the website (`ActivityTracker`) and the extension (`trackActivity` in panel.js) to
  `POST /api/events`;
- the heartbeats make visits (`user_sessions`: a new one after 30 minutes without activity, as analytics tools
  count them) and their active minutes, so "how many times" and "how many minutes" are real time spent, not an
  open tab.

Writes are queued in memory and saved in batches every few seconds by one background thread: a burst of requests
never takes extra database connections (we had PoolTimeouts). Never stored: resume text, typed answers, email
bodies, query strings, IPs. Pages keep their path with ids as {id}. Kept 180 days.
"""
from __future__ import annotations

import logging
import re
import threading
import time
from contextvars import ContextVar
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from . import db, security
from .deps import get_conn, get_lazy_conn, require_admin

log = logging.getLogger(__name__)
router = APIRouter()

COOKIE = "session"
SESSION_GAP = timedelta(minutes=30)   # a visit ends after this long without activity
BEAT_MAX_S = 90                       # one heartbeat counts at most this many active seconds (they come every 30 s)
FLUSH_EVERY_S = 5.0
QUEUE_MAX = 20_000                    # if the database is down, drop the oldest rather than grow without end
KEEP_EVENTS_DAYS = 180
KEEP_SESSIONS_DAYS = 365
CALLS_PER_MIN = 60                    # per user, /api/events

# Calls that are not something the person did, or that would only repeat the screen views.
_SKIP_ACTIONS = re.compile(
    r"^/api/(events|client-error|admin/|auth/(me|first-touch|ai-touch|referral)|notifications/(read|seen|task-done)"
    r"|public/seo/redirect-hit|jobs/find$|ar/(check|role-count|items/[^/]+/(claim|release))$)")  # jobs/find: the extension asking "is this page saved?", not an action
_ID = re.compile(r"/(\d+|[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{24,})(?=/|$)", re.I)
_EVENT_NAME = re.compile(r"^[a-z][a-z0-9_.:-]{0,39}$")
_SID = re.compile(r"^[A-Za-z0-9_-]{8,40}$")

# Which client the current request came from (set by the API middleware). Background work started by a request
# (the tailor stream's thread copies the context) records under the same client; anything else is "server".
CLIENT: ContextVar[str] = ContextVar("activity_client", default="server")

# Login answers that set a new session cookie, and how the person logged in (route path -> words).
LOGIN_ROUTES = {
    "/api/auth/login": "password", "/api/auth/signup": "new account (email)", "/api/auth/mfa/verify": "2-step code",
    "/api/auth/oauth/{id}/callback": "Google", "/api/auth/reset": "password reset link",
}

_lock = threading.Lock()
_queue: list[tuple] = []          # ("event" | "beat", scope, row...)
_thread: threading.Thread | None = None
_rate: dict[int, tuple[float, int]] = {}
_last_prune = 0.0


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def clean_page(path: str) -> str:
    """The path without its query (it can hold a search) and with ids as {id}, so pages group together."""
    path = (path or "").split("?", 1)[0].split("#", 1)[0][:200]
    return _ID.sub("/{id}", path) or "/"


def client_of(request: Request) -> str:
    """'extension' for calls from the Chrome panel (its pages send their chrome-extension:// origin), else 'web'."""
    origin = request.headers.get("origin") or ""
    if origin.startswith("chrome-extension://") or request.headers.get("x-applyalter-client") == "extension":
        return "extension"
    return "web"


# ------------------------------------------------------------------ queue
def _push(item: tuple) -> None:
    global _thread
    with _lock:
        _queue.append(item)
        if len(_queue) > QUEUE_MAX:
            del _queue[: len(_queue) - QUEUE_MAX]
        if _thread is None and not db.TEST_SCOPE:  # tests call flush() themselves
            _thread = threading.Thread(target=_loop, daemon=True, name="activity-writer")
            _thread.start()


def note_action(uid: int | None, client: str, method: str, path: str, status: int) -> None:
    """From the API middleware: a signed-in person changed something. Failed calls are kept too (status shows it):
    a 402 (out of sparks) or 403 (a gate) is exactly where someone gets stuck."""
    # a streamed action answers 200 before its work starts: it notes its real ending itself (note())
    if not uid or method not in ("POST", "PUT", "PATCH", "DELETE") or _SKIP_ACTIONS.match(path) or path.endswith("/stream"):
        return
    _push(("event", db.scope(), uid, client, "", "action", clean_page(path), f"{method} {status}", _now()))


def note(uid: int | None, event: str, *, page: str = "", detail: str = "", client: str | None = None) -> None:
    """Something the server saw that is not one API call: a login, a search's result, an error the person met, the
    real ending of a streamed action. Memory only here, so it is safe from anywhere (error handlers included)."""
    if not uid:
        return
    _push(("event", db.scope(), uid, client or CLIENT.get(), "", event[:40], clean_page(page),
           str(detail or "")[:80], _now()))


def note_login(uid: int | None, route_path: str, set_cookie_headers: list[str]) -> None:
    """From the middleware: this answer logged someone in (a new session cookie). The request itself had no cookie,
    so the person is read from the new one."""
    how = LOGIN_ROUTES.get(route_path)
    if not how:
        return
    for h in set_cookie_headers:
        if h.startswith(f"{COOKIE}=") and not h.startswith(f"{COOKIE}=;") and 'Max-Age=0' not in h:
            sess = security.read_session(h.split(";", 1)[0].split("=", 1)[1].strip('"'))
            if sess:
                note(sess[0], "login", page=route_path, detail=how)
            return


def _loop() -> None:
    while True:
        time.sleep(FLUSH_EVERY_S)
        try:
            flush()
            _maybe_prune()
        except Exception:  # noqa: BLE001 - analytics must never take the app down; try again next round
            log.exception("Could not save activity")


def flush() -> int:
    """Save what is queued for this database scope (others are dropped: a finished test's leftovers). Returns rows."""
    scope = db.scope()
    with _lock:
        items = [i for i in _queue if i[1] == scope]
        _queue.clear()
    if not items:
        return 0
    events = [i[2:] for i in items if i[0] == "event"]
    beats = [i[2:] for i in items if i[0] == "beat"]
    conn = db.connect()
    try:
        if events:
            # a deleted account's last calls are skipped, not an error for the whole batch
            conn.executemany(
                "INSERT INTO user_events (user_id, client, sid, event, page, detail, created_at) "
                "SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)",
                [(*e, e[0]) for e in events])
        _save_visits(conn, beats, events)
        conn.commit()
    finally:
        conn.close()
    return len(items)


def _save_visits(conn, beats: list[tuple], events: list[tuple]) -> None:
    """Heartbeats and screen views -> visits. Actions the API saw go to the person's open visit on that client."""
    visits: dict[tuple, dict] = {}
    for uid, client, sid, seconds, views, at in beats:
        v = visits.setdefault((uid, client, sid), {"first": at, "last": at, "seconds": 0, "views": 0})
        v["first"], v["last"] = min(v["first"], at), max(v["last"], at)
        v["seconds"] += seconds
        v["views"] += views
    for (uid, client, sid), v in visits.items():
        # a visit made earlier from API calls alone (below) becomes this one, so it isn't counted twice
        conn.execute(
            "UPDATE user_sessions SET sid = ? WHERE id = (SELECT id FROM user_sessions WHERE user_id = ? AND client = ? "
            "AND sid LIKE 'api-%' AND last_at >= ? ORDER BY last_at DESC LIMIT 1) "
            "AND NOT EXISTS (SELECT 1 FROM user_sessions WHERE user_id = ? AND client = ? AND sid = ?)",
            (sid, uid, client, (datetime.fromisoformat(v["first"]) - SESSION_GAP).isoformat(timespec="seconds"),
             uid, client, sid))
        conn.execute(
            """INSERT INTO user_sessions (user_id, client, sid, started_at, last_at, active_seconds, views)
               SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)
               ON CONFLICT (user_id, client, sid) DO UPDATE SET last_at = GREATEST(user_sessions.last_at, excluded.last_at),
                 active_seconds = user_sessions.active_seconds + excluded.active_seconds,
                 views = user_sessions.views + excluded.views""",
            (uid, client, sid, v["first"], v["last"], v["seconds"], v["views"], uid))
    actions: dict[tuple, list] = defaultdict(list)
    for uid, client, sid, event, _page, _detail, at in events:
        if event == "action":
            actions[(uid, client)].append(at)
    for (uid, client), times in actions.items():
        since = (datetime.fromisoformat(min(times)) - SESSION_GAP).isoformat(timespec="seconds")
        cur = conn.execute(
            """UPDATE user_sessions SET actions = actions + ?, last_at = GREATEST(last_at, ?)
               WHERE id = (SELECT id FROM user_sessions WHERE user_id = ? AND client = ? AND last_at >= ?
                           ORDER BY last_at DESC LIMIT 1)""",
            (len(times), max(times), uid, client, since))
        if not cur.rowcount:
            # No open visit: a client without the tracker (an extension from before it). Count the visit anyway,
            # with no active minutes, so these people still show in the lists.
            conn.execute(
                """INSERT INTO user_sessions (user_id, client, sid, started_at, last_at, actions)
                   SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)
                   ON CONFLICT (user_id, client, sid) DO NOTHING""",
                (uid, client, f"api-{min(times)}", min(times), max(times), len(times), uid))


def _maybe_prune() -> None:
    global _last_prune
    if time.monotonic() - _last_prune < 86_400:
        return
    _last_prune = time.monotonic()
    conn = db.connect()
    try:
        conn.execute("DELETE FROM user_events WHERE created_at < ?",
                     ((datetime.now() - timedelta(days=KEEP_EVENTS_DAYS)).isoformat(timespec="seconds"),))
        conn.execute("DELETE FROM user_sessions WHERE started_at < ?",
                     ((datetime.now() - timedelta(days=KEEP_SESSIONS_DAYS)).isoformat(timespec="seconds"),))
        conn.commit()
    finally:
        conn.close()


# ------------------------------------------------------------------ what the website and extension send
class EventIn(BaseModel):
    event: str = Field(max_length=40)
    page: str = Field(default="", max_length=300)
    detail: str = Field(default="", max_length=80)


class EventsIn(BaseModel):
    client: Literal["web", "extension"] = "web"
    sid: str = Field(max_length=40)
    active_seconds: int = Field(default=0, ge=0, le=3600)
    events: list[EventIn] = Field(default_factory=list, max_length=30)


_LIVE_TTL = 300.0
_live: dict[tuple[str, str], tuple[float, bool]] = {}  # (scope, token) -> (until, still a valid login)
_live_lock = threading.Lock()


def _login_live(session: str, uid: int, epoch: int) -> bool:
    """Is this cookie still a login: not logged out, password not reset since. Asked of the database at most once
    per 5 minutes per cookie, so the heartbeat stays almost free."""
    key, now_m = (db.scope(), session), time.monotonic()
    with _live_lock:
        hit = _live.get(key)
        if hit and now_m < hit[0]:
            return hit[1]
        if len(_live) > 20_000:
            _live.clear()
    conn = db.connect()
    try:
        row = conn.execute("SELECT session_epoch FROM users WHERE id = ?", (uid,)).fetchone()
        ok = bool(row) and row[0] == epoch and not db.session_revoked(conn, session)
    finally:
        conn.close()
    with _live_lock:
        _live[key] = (now_m + _LIVE_TTL, ok)
    return ok


@router.post("/api/events", status_code=204)
def receive(body: EventsIn, session: str | None = Cookie(default=None)):
    """Screens opened + active time. Works before the phone/email check (that's a step people stop at), so it reads
    the login cookie itself instead of current_user; a logged-out cookie is refused (checked at most every 5 min)."""
    sess = security.read_session(session) if session else None
    if not sess:
        return None  # logged out: nothing to keep (sign-up pages are counted by the site analytics)
    uid = sess[0]
    if not _login_live(session, uid, sess[1]):
        return None
    if not _SID.match(body.sid):
        raise HTTPException(400, "Bad visit id.")
    now_m = time.monotonic()
    start, n = _rate.get(uid, (now_m, 0))
    if now_m - start > 60:
        start, n = now_m, 0
    if n >= CALLS_PER_MIN:
        return None  # a stuck loop in a client: drop quietly
    _rate[uid] = (start, n + 1)
    at, scope = _now(), db.scope()
    views = 0
    for e in body.events:
        name = e.event.strip().lower()
        if not _EVENT_NAME.match(name):
            continue
        views += name == "view"
        _push(("event", scope, uid, body.client, body.sid, name, clean_page(e.page), e.detail.strip()[:80], at))
    _push(("beat", scope, uid, body.client, body.sid, min(body.active_seconds, BEAT_MAX_S), views, at))
    return None


# ------------------------------------------------------------------ admin
_ADMIN_OUT = "AND u.role <> 'admin'"
ACTION_LABELS = {  # the API paths people use most, in words; anything else shows its path
    "/api/run": "Searched for jobs", "/api/resume": "Uploaded / saved resume", "/api/resume/review": "Resume review",
    "/api/resume/pdf": "Downloaded resume PDF", "/api/resume/docx": "Downloaded resume Word",
    "/api/resume/builder": "Saved in resume builder", "/api/config": "Saved settings (role, cities)",
    "/api/daily": "Changed daily search", "/api/search-titles": "Saved job titles",
    "/api/jobs/{id}/score": "Scored a job", "/api/jobs/{id}/resume/stream": "Tailored a resume",
    "/api/jobs/{id}/resume": "Tailored / edited a resume", "/api/jobs/{id}/resume/refine": "Refined a tailored resume",
    "/api/jobs/{id}/resume/reuse": "Reused a tailored resume", "/api/jobs/{id}/resume/rescore": "Re-checked a score",
    "/api/jobs/{id}/resume/questions": "Answered tailoring questions", "/api/jobs/{id}/cover-letter": "Cover letter",
    "/api/jobs/{id}": "Changed a job (status, notes)", "/api/jobs/{id}/apply/fill": "Autofilled a form",
    "/api/jobs/{id}/applications/{id}/submitted": "Submitted an application", "/api/jobs/{id}/people": "Found people",
    "/api/jobs/{id}/email": "Wrote an email", "/api/jobs/{id}/linkedin-note": "Wrote a LinkedIn note",
    "/api/jobs/{id}/followup": "Wrote a follow-up", "/api/jobs/lookup": "Opened a job (extension)",
    "/api/jobs/manual": "Added a job by hand", "/api/jobs/seed-from-preview": "Loaded starter jobs", "/api/profile/audit": "Profile check", "/api/profile/rewrite": "Profile rewrite",
    "/api/billing/order": "Opened checkout", "/api/billing/verify": "Paid", "/api/coins/daily": "Claimed daily sparks",
    "/api/auth/logout": "Logged out", "/api/auth/phone/send": "Asked for an SMS code",
    "/api/auth/phone/verify": "Verified mobile", "/api/auth/verify": "Confirmed email",
    "/api/auth/resend-verification": "Asked for the email link again", "/api/feedback": "Sent feedback",
    "/api/feedback/dismiss": "Closed the feedback question", "/api/report-problem": "Reported a problem",
    "/api/account/delete": "Deleted their account",
    "/api/ar/setup": "Auto apply: saved setup", "/api/ar/sessions": "Auto apply: started",
    "/api/ar/sessions/{id}": "Auto apply: paused / finished / next role", "/api/ar/items": "Auto apply: opened a job",
    "/api/ar/items/{id}": "Auto apply: changed a job", "/api/ar/items/{id}/work": "Auto apply: prepared a job",
    "/api/ar/items/{id}/proof": "Auto apply: marked as sent", "/api/ar/items/{id}/followup": "Auto apply: chose a follow-up",
    "/api/ar/followups/{id}": "Auto apply: answered a follow-up", "/api/ar/report/order": "Auto apply: changed role order",
}


# Named moments (from the clients or the server) in words. Those in STOPS are where someone hit a wall.
MOMENT_LABELS = {
    "login": "Logged in", "search_done": "Search finished", "search_failed": "Search failed",
    "daily_search_done": "Daily search finished", "error": "Saw an error",
    "spark_prompt": "Asked to confirm sparks", "not_enough_sparks": "Not enough sparks popup",
    "checkout_closed": "Closed the payment window", "payment_failed": "Payment failed",
}
STOPS = {"error", "search_failed", "payment_failed", "checkout_closed"}
_STOP_DETAILS = ("cancel", "not now", "0 new jobs")


def _is_stop(event: str, detail: str) -> bool:
    if event == "action":
        return not detail.endswith(("200", "201", "204"))
    return event in STOPS or any(detail.startswith(d) or detail.endswith(d) for d in _STOP_DETAILS)


def _label(event: str, page: str, detail: str) -> str:
    if event == "view":
        return f"Opened {page}"
    if event == "action":
        return ACTION_LABELS.get(page, page)
    base = MOMENT_LABELS.get(event, event.replace("_", " "))
    if event == "error":
        return f"{base} ({page})" if page else base
    return f"{base}: {detail}" if detail else base


def _minutes(seconds) -> float:
    return round((seconds or 0) / 60, 1)


@router.get("/api/admin/activity/user/{uid}")
def user_activity(uid: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """One person: visits and minutes (30 days and all time) and what they did, newest first."""
    flush()
    since = (datetime.now() - timedelta(days=30)).isoformat(timespec="seconds")
    agg = conn.execute(
        """SELECT COUNT(*) AS visits, COALESCE(SUM(active_seconds), 0) AS secs, MIN(started_at) AS first,
                  MAX(last_at) AS last,
                  COUNT(DISTINCT LEFT(started_at, 10)) AS days,
                  COALESCE(SUM(CASE WHEN started_at >= ? THEN 1 ELSE 0 END), 0) AS visits_30,
                  COALESCE(SUM(CASE WHEN started_at >= ? THEN active_seconds ELSE 0 END), 0) AS secs_30,
                  COALESCE(SUM(CASE WHEN client = 'extension' THEN active_seconds ELSE 0 END), 0) AS ext_secs
           FROM user_sessions WHERE user_id = ?""", (since, since, uid)).fetchone()
    visits = conn.execute(
        "SELECT client, started_at, last_at, active_seconds, views, actions FROM user_sessions WHERE user_id = ? "
        "ORDER BY started_at DESC LIMIT 30", (uid,)).fetchall()
    events = conn.execute(
        "SELECT client, event, page, detail, created_at FROM user_events WHERE user_id = ? ORDER BY id DESC LIMIT 300",
        (uid,)).fetchall()
    return {
        "visits": int(agg["visits"]), "minutes": _minutes(agg["secs"]), "days_active": int(agg["days"]),
        "visits_30": int(agg["visits_30"]), "minutes_30": _minutes(agg["secs_30"]),
        "extension_minutes": _minutes(agg["ext_secs"]), "first_at": agg["first"], "last_at": agg["last"],
        "sessions": [{**dict(v), "minutes": _minutes(v["active_seconds"])} for v in visits],
        "timeline": [{"client": e["client"], "at": e["created_at"], "kind": e["event"],
                      "label": _label(e["event"], e["page"], e["detail"]), "page": e["page"],
                      "failed": e["event"] != "view" and _is_stop(e["event"], e["detail"]),
                      "detail": e["detail"]} for e in events],
    }


def _funnel(conn, since: str) -> list[dict]:
    """People who signed up in the window, and how far each got. From what they have, not from events, so people
    from before event tracking count too."""
    from . import auto_emails  # its facts() is the same "how far did they get" the admin already uses

    jobs = {r["user_id"]: r for r in conn.execute(
        "SELECT user_id, COUNT(*) AS n, SUM(CASE WHEN score IS NOT NULL THEN 1 ELSE 0 END) AS scored "
        "FROM jobs GROUP BY user_id")}
    came_back = {r["user_id"] for r in conn.execute(
        "SELECT s.user_id FROM user_sessions s JOIN users u ON u.id = s.user_id "
        "WHERE LEFT(s.started_at, 10) > LEFT(u.created_at, 10) GROUP BY s.user_id")}
    from . import account

    phone_mode = account.phone_mode(conn)
    people = [f for f in auto_emails.facts(conn) if f["created_at"] >= since]
    steps = [
        ("signed_up", "Signed up", lambda f: True),
        ("verified", "Verified (email or mobile)", lambda f: not f["phone_needed"] if phone_mode else f["email_verified"]),
        ("resume", "Added a resume", lambda f: f["resume"]),
        ("role", "Chose a role", lambda f: f["role_set"]),
        ("jobs", "Got jobs (ran a search)", lambda f: (jobs.get(f["id"]) or {"n": 0})["n"] > 0),
        ("scored", "Scored a job", lambda f: (jobs.get(f["id"]) or {"scored": 0})["scored"] > 0),
        ("tailored", "Tailored a resume", lambda f: f["tailored"]),
        ("applied", "Marked a job applied", lambda f: f["applied"]),
        ("came_back", "Came back another day", lambda f: f["id"] in came_back),
        ("paid", "Paid", lambda f: f["paid"]),
    ]
    out, first = [], len(people) or 1
    for key, label, test in steps:
        n = sum(1 for f in people if test(f))
        out.append({"key": key, "label": label, "n": n, "pct": round(100 * n / first)})
    return out


@router.get("/api/admin/activity")
def overview(days: int = 30, _: int = Depends(require_admin), conn=Depends(get_lazy_conn)):
    """Everyone (admins left out): visits, active minutes, where they go, what they do, how far new people get."""
    flush()
    days = max(1, min(int(days), 365))
    since = (datetime.now() - timedelta(days=days)).isoformat(timespec="seconds")
    today = datetime.now().strftime("%Y-%m-%d")
    week = (datetime.now() - timedelta(days=7)).isoformat(timespec="seconds")
    tot = conn.execute(
        f"""SELECT COUNT(*) AS visits, COUNT(DISTINCT s.user_id) AS people, COALESCE(SUM(active_seconds), 0) AS secs,
                   COALESCE(SUM(CASE WHEN client = 'extension' THEN active_seconds ELSE 0 END), 0) AS ext_secs,
                   COUNT(DISTINCT CASE WHEN LEFT(started_at, 10) = ? THEN s.user_id END) AS today,
                   COUNT(DISTINCT CASE WHEN started_at >= ? THEN s.user_id END) AS week
            FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE started_at >= ? {_ADMIN_OUT}""",
        (today, week, since)).fetchone()
    people = int(tot["people"])
    rows = conn.execute(
        f"""SELECT u.id, u.name, u.email, COUNT(*) AS visits, COALESCE(SUM(s.active_seconds), 0) AS secs,
                   COALESCE(SUM(s.actions), 0) AS actions, MAX(s.last_at) AS last,
                   COUNT(DISTINCT LEFT(s.started_at, 10)) AS days
            FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.started_at >= ? {_ADMIN_OUT}
            GROUP BY u.id, u.name, u.email ORDER BY secs DESC LIMIT 100""", (since,)).fetchall()
    pages = conn.execute(
        f"""SELECT e.client, e.page, COUNT(*) AS n, COUNT(DISTINCT e.user_id) AS people FROM user_events e
            JOIN users u ON u.id = e.user_id WHERE e.event = 'view' AND e.created_at >= ? {_ADMIN_OUT}
            GROUP BY e.client, e.page ORDER BY people DESC, n DESC LIMIT 20""", (since,)).fetchall()
    actions = conn.execute(
        f"""SELECT e.client, e.page, COUNT(*) AS n, COUNT(DISTINCT e.user_id) AS people,
                   SUM(CASE WHEN e.detail LIKE '% 2__' THEN 0 ELSE 1 END) AS failed FROM user_events e
            JOIN users u ON u.id = e.user_id WHERE e.event = 'action' AND e.created_at >= ? {_ADMIN_OUT}
            GROUP BY e.client, e.page ORDER BY people DESC, n DESC LIMIT 20""", (since,)).fetchall()
    walls = conn.execute(
        f"""SELECT e.event, e.detail, e.page, e.user_id FROM user_events e JOIN users u ON u.id = e.user_id
            WHERE e.event NOT IN ('view', 'login', 'search_done', 'daily_search_done') AND e.created_at >= ? {_ADMIN_OUT}""",
        (since,)).fetchall()
    stuck: dict[str, dict] = {}
    for w in walls:
        if not _is_stop(w["event"], w["detail"]):
            continue
        what = _label(w["event"], w["page"], w["detail"]) if w["event"] != "action" else \
            f"{ACTION_LABELS.get(w['page'], w['page'])} failed ({w['detail'].split(' ')[-1]})"
        s_ = stuck.setdefault(what, {"label": what, "n": 0, "people": set()})
        s_["n"] += 1
        s_["people"].add(w["user_id"])
    walls_out = sorted(({"label": v["label"], "n": v["n"], "people": len(v["people"])} for v in stuck.values()),
                       key=lambda r: (-r["people"], -r["n"]))[:15]
    return {
        "walls": walls_out,
        "days": days, "people": people, "visits": int(tot["visits"]), "minutes": _minutes(tot["secs"]),
        "extension_minutes": _minutes(tot["ext_secs"]), "today": int(tot["today"]), "week": int(tot["week"]),
        "minutes_per_person": round(_minutes(tot["secs"]) / people, 1) if people else 0,
        "visits_per_person": round(int(tot["visits"]) / people, 1) if people else 0,
        "people_list": [{"id": r["id"], "name": r["name"], "email": r["email"], "visits": int(r["visits"]),
                         "minutes": _minutes(r["secs"]), "actions": int(r["actions"]), "days": int(r["days"]),
                         "last_at": r["last"]} for r in rows],
        "top_pages": [dict(r) for r in pages],
        "top_actions": [{**dict(r), "label": ACTION_LABELS.get(r["page"], r["page"]), "failed": int(r["failed"])}
                        for r in actions],
        "funnel": _funnel(conn, since),
    }
