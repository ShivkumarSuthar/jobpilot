"""Plans and passes: what each plan costs, how long it runs and what it includes. The one place for these rules.

A pass is bought once (no auto-renewal) and runs for a fixed number of days. Plans:

  free    always       1 AI score a day, 1 application (lifetime), top 20 new jobs a day, rest locked
  base    7 days  199  5 AI scores a day,  7 applications,  1 interview practice,  7 recruiter searches
  max     7 days  349  15 a day,          25 applications,  5 practice,          35 recruiter searches
  sprint  14 days 599  15 a day,          50 applications, 10 practice,          75 recruiter searches
  month   30 days 999  15 a day,         100 applications, 20 practice,         150 recruiter searches
                       (offered only to users who already bought 2 passes)

What is counted (usage rows written by the API, see db.record_usage):
  AI score            one per job, only when the user asks for it; resets every day at midnight
  applications        one per job: the first AI document for a job (resume, cover letter, mail, kit, LinkedIn note)
                      uses one application; more documents for that job are included (up to MAX_DOCS_PER_JOB).
                      A resume review or an "open to work" post (no job) uses one application each.
  interview practice  one per interview prep pack or mock interview (a mock allows MAX_MOCK_TURNS answers)
  recruiter search    one per company searched (saved results are free)
Everything except the daily AI score is counted over the whole pass; nothing carries over to the next pass.

Buying while a pass runs: the same or a smaller plan starts when the current pass (and any already bought) ends.
A bigger plan starts at once; the unused part of the current pass is taken off its price.
From the third pass in a row (bought before the last one ended, or within 2 days), there is 10% off.
Admins are never limited.
"""
from __future__ import annotations

import json
import threading
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timedelta

from . import db


@dataclass(frozen=True)
class Plan:
    code: str
    name: str
    price_inr: int
    days: int                 # 0 = no end (free)
    score_per_day: int
    applications: int         # per pass (free: lifetime)
    practice: int
    recruiter: int
    jobs_per_day: int | None  # None = every job
    packs: tuple[str, ...]
    rank: int                 # bigger = more; decides upgrade vs. queue
    min_passes: int = 0       # shown only after this many paid passes


@dataclass(frozen=True)
class Pack:
    code: str
    name: str
    price_inr: int
    feature: str              # 'score' | 'applications' | 'practice' | 'recruiter'
    amount: int


SCORE_PACKS = ("score10", "score30")
PLANS: dict[str, Plan] = {
    "free": Plan("free", "Free", 0, 0, 1, 1, 0, 0, 20, (), 0),
    "base": Plan("base", "Base", 199, 7, 5, 7, 1, 7, None,
                 SCORE_PACKS + ("apps10", "practice5", "recruiter20"), 1),
    "max": Plan("max", "Max", 349, 7, 15, 25, 5, 35, None, SCORE_PACKS, 2),
    "sprint": Plan("sprint", "Max Sprint", 599, 14, 15, 50, 10, 75, None, SCORE_PACKS, 3),
    "month": Plan("month", "Max 30 days", 999, 30, 15, 100, 20, 150, None, SCORE_PACKS, 4, min_passes=2),
}
PAID = ("base", "max", "sprint", "month")
PACKS: dict[str, Pack] = {
    "score10": Pack("score10", "+10 AI scores", 19, "score", 10),
    "score30": Pack("score30", "+30 AI scores", 49, "score", 30),
    "apps10": Pack("apps10", "+10 applications", 49, "applications", 10),
    "practice5": Pack("practice5", "+5 interview practice", 49, "practice", 5),
    "recruiter20": Pack("recruiter20", "+20 recruiter searches", 29, "recruiter", 20),
}

# The values above are the defaults. The admin can change prices, days and what each plan includes
# (Admin -> Plans & Payments); those changes are stored in app_settings["plans_config"] and applied by refresh().
DEFAULT_PLANS = dict(PLANS)
DEFAULT_PACKS = dict(PACKS)
PLAN_FIELDS = {"price_inr": (1, 100_000), "days": (1, 365), "score_per_day": (0, 1000), "applications": (0, 100_000),
               "practice": (0, 10_000), "recruiter": (0, 100_000)}
FREE_FIELDS = {"score_per_day": (0, 100), "applications": (0, 100), "jobs_per_day": (0, 1000)}
PACK_FIELDS = {"price_inr": (1, 100_000), "amount": (1, 10_000)}
CONFIG_KEY = "plans_config"
_applied: str | None = None
_lock = threading.Lock()

SCORE_KINDS = ("score",)
JOB_DOC_KINDS = ("kit", "resume", "cover_letter", "email", "linkedin_note")
OTHER_DOC_KINDS = ("resume_review", "social_post")
PRACTICE_KINDS = ("interview_prep", "mock_interview")
RECRUITER_KINDS = ("people",)
MOCK_TURN = "mock_turn"
MAX_DOCS_PER_JOB = 12       # documents (incl. regenerations) for one job in one pass
MAX_MOCK_TURNS = 15         # answers in one mock interview
STREAK_PASSES = 2           # paid passes before the renewal discount applies
STREAK_GAP_DAYS = 2
STREAK_DISCOUNT = 0.10
REMIND_BEFORE = timedelta(hours=60)  # "ends soon" email: about 2 days before (the check runs every hour)
REMIND_ENDED_FOR = timedelta(days=2)  # "has ended" email: only for passes that ended recently
REMIND_FROM_HOUR = 9                 # no reminder emails at night
REFUND_HOURS = 24
REFUND_MAX_USE = 0.10       # refund only if less than 10% of the pass was used


class QuotaError(Exception):
    """Raised when a plan doesn't include something (or it is used up). The API answers 402 with this message."""


def _iso(t: datetime) -> str:
    return t.isoformat(timespec="seconds")


def _now(now: datetime | None = None) -> datetime:
    return now or datetime.now()


# ------------------------------------------------------------------ passes
def current_pass(conn, uid: int, now: datetime | None = None):
    t = _iso(_now(now))
    return conn.execute(
        "SELECT * FROM passes WHERE user_id = ? AND status = 'active' AND starts_at <= ? AND ends_at > ? "
        "ORDER BY starts_at DESC, id DESC LIMIT 1", (uid, t, t)).fetchone()


def upcoming_passes(conn, uid: int, now: datetime | None = None) -> list:
    return conn.execute("SELECT * FROM passes WHERE user_id = ? AND status = 'active' AND starts_at > ? "
                        "ORDER BY starts_at", (uid, _iso(_now(now)))).fetchall()


def _chain_end(conn, uid: int, now: datetime) -> datetime:
    """When the last active (current or upcoming) pass ends; `now` if there is none."""
    row = conn.execute("SELECT MAX(ends_at) FROM passes WHERE user_id = ? AND status = 'active' AND ends_at > ?",
                       (uid, _iso(now))).fetchone()
    return datetime.fromisoformat(row[0]) if row and row[0] else now


def paid_passes(conn, uid: int) -> int:
    return conn.execute("SELECT COUNT(*) FROM passes WHERE user_id = ? AND source = 'payment' "
                        "AND status != 'refunded'", (uid,)).fetchone()[0]


def plan_of(conn, uid: int, now: datetime | None = None) -> tuple[Plan, object]:
    refresh(conn)
    p = current_pass(conn, uid, now)
    return (PLANS.get(p["plan"], PLANS["max"]) if p else PLANS["free"]), p


def offered(conn, uid: int) -> list[Plan]:
    refresh(conn)
    n = paid_passes(conn, uid)
    return [PLANS[c] for c in PAID if PLANS[c].min_passes <= n]


def quote(conn, uid: int, code: str, now: datetime | None = None) -> dict:
    """What buying plan `code` costs this user right now, and when it would start."""
    now = _now(now)
    refresh(conn)
    plan = PLANS.get(code)
    if not plan or code == "free":
        raise QuotaError("Unknown plan.")
    if plan.min_passes > paid_passes(conn, uid):
        raise QuotaError(f"{plan.name} is offered after {plan.min_passes} passes.")
    price = plan.price_inr * 100
    discount = 0
    if paid_passes(conn, uid) >= STREAK_PASSES:
        last = conn.execute("SELECT MAX(ends_at) FROM passes WHERE user_id = ? AND source = 'payment' "
                            "AND status != 'refunded'", (uid,)).fetchone()[0]
        if last and datetime.fromisoformat(last) >= now - timedelta(days=STREAK_GAP_DAYS):
            discount = round(price * STREAK_DISCOUNT)
    cur = current_pass(conn, uid, now)
    credit, replaces, starts = 0, None, now
    if cur and PLANS.get(cur["plan"], PLANS["max"]).rank < plan.rank and not upcoming_passes(conn, uid, now):
        start, end = datetime.fromisoformat(cur["starts_at"]), datetime.fromisoformat(cur["ends_at"])
        left = max(0.0, (end - now).total_seconds()) / max(1.0, (end - start).total_seconds())
        credit = int((cur["amount_paise"] or 0) * left)
        replaces = cur["id"]
    else:
        starts = _chain_end(conn, uid, now)
    amount = max(100, price - discount - credit)  # Razorpay's minimum is ₹1
    return {"plan": code, "price_paise": price, "discount_paise": discount, "credit_paise": credit,
            "amount_paise": amount, "starts_at": _iso(starts), "starts_now": starts <= now,
            "replaces_pass": replaces, "days": plan.days}


def add_pass(conn, uid: int, code: str, *, source: str = "payment", amount_paise: int = 0,
             order_id: str | None = None, replaces: int | None = None, now: datetime | None = None) -> dict:
    """Start (or queue) a pass. `replaces` = upgrade: that pass ends now and the new one starts now."""
    now = _now(now)
    refresh(conn)
    plan = PLANS[code]
    if replaces:
        cur = conn.execute("UPDATE passes SET ends_at = ?, status = 'replaced' WHERE id = ? AND user_id = ? "
                           "AND status = 'active' AND ends_at > ?", (_iso(now), replaces, uid, _iso(now)))
        start = now if cur.rowcount else _chain_end(conn, uid, now)
    else:
        start = _chain_end(conn, uid, now)
    end = start + timedelta(days=plan.days)
    cur = conn.execute(
        "INSERT INTO passes (user_id, plan, starts_at, ends_at, order_id, amount_paise, source, status, created_at) "
        "VALUES (?,?,?,?,?,?,?, 'active', ?)",
        (uid, code, _iso(start), _iso(end), order_id, amount_paise, source, _iso(now)))
    conn.commit()
    return dict(conn.execute("SELECT * FROM passes WHERE id = ?", (cur.lastrowid,)).fetchone())


def add_pack(conn, uid: int, pass_id: int, code: str, order_id: str | None, amount_paise: int) -> None:
    conn.execute("INSERT INTO pass_packs (user_id, pass_id, pack, order_id, amount_paise, created_at) "
                 "VALUES (?,?,?,?,?,?)", (uid, pass_id, code, order_id, amount_paise, _iso(datetime.now())))
    conn.commit()


def check_pack(conn, uid: int, code: str, now: datetime | None = None):
    """The current pass a pack would be added to (raises if this plan can't have it)."""
    refresh(conn)
    pack = PACKS.get(code)
    if not pack:
        raise QuotaError("Unknown pack.")
    plan, p = plan_of(conn, uid, now)
    if not p:
        raise QuotaError("Packs are added to a running plan. Choose a plan first.")
    if code not in plan.packs:
        raise QuotaError(f"{pack.name} isn't available on {plan.name}.")
    return p


def end_pass(conn, order_id: str) -> None:
    """A refunded pass: it stops now (an upcoming one never starts)."""
    t = _iso(datetime.now())
    conn.execute("UPDATE passes SET status = 'refunded', ends_at = CASE WHEN ends_at > ? THEN "
                 "MAX(starts_at, ?) ELSE ends_at END WHERE order_id = ?", (t, t, order_id))
    conn.execute("DELETE FROM pass_packs WHERE order_id = ?", (order_id,))
    conn.commit()


# ------------------------------------------------------------------ counting
def _count(conn, uid: int, kinds: tuple, since: str) -> int:
    return conn.execute(f"SELECT COUNT(*) FROM usage WHERE user_id = ? AND kind IN ({','.join('?' * len(kinds))}) "
                        "AND created_at >= ?", (uid, *kinds, since)).fetchone()[0]


def _applications(conn, uid: int, since: str) -> tuple[int, set[int]]:
    jobs = {r[0] for r in conn.execute(
        f"SELECT DISTINCT job_id FROM usage WHERE user_id = ? AND kind IN ({','.join('?' * len(JOB_DOC_KINDS))}) "
        "AND created_at >= ? AND job_id IS NOT NULL", (uid, *JOB_DOC_KINDS, since))}
    return len(jobs) + _count(conn, uid, OTHER_DOC_KINDS, since), jobs


def _extra(conn, pass_id: int | None, feature: str) -> int:
    if not pass_id:
        return 0
    total = 0
    for r in conn.execute("SELECT pack FROM pass_packs WHERE pass_id = ?", (pass_id,)):
        pack = PACKS.get(r["pack"])
        if pack and pack.feature == feature:
            total += pack.amount
    return total


def _score_usage(conn, uid: int, plan: Plan, p, now: datetime) -> dict:
    today = now.strftime("%Y-%m-%d")
    used_today = _count(conn, uid, SCORE_KINDS, today)
    extra = _extra(conn, p["id"] if p else None, "score")
    extra_used = 0
    if p and extra:
        for r in conn.execute("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS n FROM usage WHERE user_id = ? "
                              "AND kind = 'score' AND created_at >= ? GROUP BY d", (uid, p["starts_at"])):
            extra_used += max(0, r["n"] - plan.score_per_day)
    return {"used_today": used_today, "per_day": plan.score_per_day,
            "extra": extra, "extra_left": max(0, extra - extra_used)}


def usage(conn, uid: int, is_admin: bool = False, now: datetime | None = None) -> dict:
    """The plan, its dates and every counter, as shown to the user."""
    now = _now(now)
    plan, p = plan_of(conn, uid, now)
    since = p["starts_at"] if p else ""   # free: the application is lifetime
    apps_used, _ = _applications(conn, uid, since)
    pid = p["id"] if p else None
    nxt = upcoming_passes(conn, uid, now)
    return {
        "plan": asdict(plan),
        "admin": is_admin,
        "pass": ({"starts_at": p["starts_at"], "ends_at": p["ends_at"],
                  "days_left": max(0, (datetime.fromisoformat(p["ends_at"]) - now).days)} if p else None),
        "upcoming": [{"plan": r["plan"], "starts_at": r["starts_at"], "ends_at": r["ends_at"]} for r in nxt],
        "score": _score_usage(conn, uid, plan, p, now),
        "applications": {"used": apps_used, "limit": plan.applications + _extra(conn, pid, "applications")},
        "practice": {"used": _count(conn, uid, PRACTICE_KINDS, since) if p else 0,
                     "limit": plan.practice + _extra(conn, pid, "practice")},
        "recruiter": {"used": _count(conn, uid, RECRUITER_KINDS, since) if p else 0,
                      "limit": plan.recruiter + _extra(conn, pid, "recruiter")},
        "jobs_per_day": plan.jobs_per_day,
    }


def _locked(plan: Plan, what: str) -> QuotaError:
    if plan.code == "free":
        return QuotaError(f"{what} is part of the paid plans. Choose Base, Max or Max Sprint to use it.")
    return QuotaError(f"You've used all the {what.lower()} in your {plan.name} pass. "
                      "Add a pack or move to a bigger plan.")


def check(conn, uid: int, feature: str, *, is_admin: bool = False, job_id: int | None = None,
          now: datetime | None = None) -> None:
    """Raise QuotaError when `feature` ('score' | 'application' | 'practice' | 'recruiter' | 'mock_turn')
    isn't available right now. Call before the AI or search runs; the usage row afterwards counts it."""
    if is_admin:
        return
    now = _now(now)
    plan, p = plan_of(conn, uid, now)
    since = p["starts_at"] if p else ""
    if feature == "score":
        s = _score_usage(conn, uid, plan, p, now)
        if s["used_today"] >= s["per_day"] and s["extra_left"] <= 0:
            if plan.code == "free":
                raise QuotaError("Today's free AI score is used. Choose a plan for more scores every day, "
                                 "or check again tomorrow.")
            raise QuotaError(f"You've used today's {s['per_day']} AI scores. Add a score pack, or check again "
                             "tomorrow.")
    elif feature == "application":
        used, jobs = _applications(conn, uid, since)
        if job_id is not None and job_id in jobs:
            n = conn.execute(f"SELECT COUNT(*) FROM usage WHERE user_id = ? AND job_id = ? AND kind IN "
                             f"({','.join('?' * len(JOB_DOC_KINDS))}) AND created_at >= ?",
                             (uid, job_id, *JOB_DOC_KINDS, since)).fetchone()[0]
            if n >= MAX_DOCS_PER_JOB:
                raise QuotaError(f"This job already has {MAX_DOCS_PER_JOB} AI documents in this pass. "
                                 "Edit the ones you have, or try again with your next pass.")
            return
        limit = plan.applications + _extra(conn, p["id"] if p else None, "applications")
        if used >= limit:
            if plan.code == "free":
                raise QuotaError("Your free application (tailored resume, cover letter and mail) is used. "
                                 "Choose a plan to apply to more jobs with AI.")
            raise _locked(plan, "Applications")
    elif feature in ("practice", "recruiter"):
        label = "Interview practice" if feature == "practice" else "Recruiter search"
        if not p:
            raise _locked(plan, label)
        kinds = PRACTICE_KINDS if feature == "practice" else RECRUITER_KINDS
        limit = (plan.practice if feature == "practice" else plan.recruiter) + _extra(conn, p["id"], feature)
        if _count(conn, uid, kinds, since) >= limit:
            raise _locked(plan, "Interview practice" if feature == "practice" else "Recruiter searches")
    elif feature == MOCK_TURN:
        start = conn.execute("SELECT MAX(created_at) FROM usage WHERE user_id = ? AND kind = 'mock_interview' "
                             "AND job_id = ?", (uid, job_id)).fetchone()[0]
        if not start:
            raise QuotaError("Start the mock interview first.")
        turns = conn.execute("SELECT COUNT(*) FROM usage WHERE user_id = ? AND kind = ? AND job_id = ? "
                             "AND created_at >= ?", (uid, MOCK_TURN, job_id, start)).fetchone()[0]
        if turns >= MAX_MOCK_TURNS:
            raise QuotaError("This mock interview is finished. Start a new one to practise again.")
    else:
        raise ValueError(feature)


def visible_job_ids(conn, uid: int, is_admin: bool = False, now: datetime | None = None) -> set[int] | None:
    """Free plan: which new jobs are shown (the best `jobs_per_day` found in the last 24 hours, by skill match).
    Jobs the user already acted on are always shown. None = no limit."""
    if is_admin:
        return None
    plan, _ = plan_of(conn, uid, now)
    if plan.jobs_per_day is None:
        return None
    since = _iso(_now(now) - timedelta(days=1))
    best = conn.execute(
        "SELECT id FROM jobs WHERE user_id = ? AND status = 'new' AND fetched_at >= ? "
        "ORDER BY json_array_length(skill_matches) DESC, id DESC LIMIT ?", (uid, since, plan.jobs_per_day))
    acted = conn.execute("SELECT id FROM jobs WHERE user_id = ? AND status != 'new'", (uid,))
    return {r[0] for r in best} | {r[0] for r in acted}


def refundable(conn, pass_row, now: datetime | None = None) -> bool:
    """The refund rule: within REFUND_HOURS of buying, and less than REFUND_MAX_USE of the pass used."""
    now = _now(now)
    if now - datetime.fromisoformat(pass_row["created_at"]) > timedelta(hours=REFUND_HOURS):
        return False
    plan = PLANS.get(pass_row["plan"], PLANS["max"])
    since = pass_row["starts_at"]
    uid = pass_row["user_id"]
    used = _applications(conn, uid, since)[0] + _count(conn, uid, PRACTICE_KINDS, since) \
        + _count(conn, uid, RECRUITER_KINDS, since)
    total = plan.applications + plan.practice + plan.recruiter
    return used < total * REFUND_MAX_USE


# ------------------------------------------------------------------ reminder emails
def _followed(conn, row) -> bool:
    """Another pass is already bought to run after this one (no gap): no reminder needed."""
    return conn.execute("SELECT 1 FROM passes WHERE user_id = ? AND status = 'active' AND id != ? AND ends_at > ? "
                        "AND starts_at <= ?", (row["user_id"], row["id"], row["ends_at"], row["ends_at"])).fetchone() is not None


def _claim(conn, pass_id: int, col: str, now: datetime) -> bool:
    """Mark a reminder as sent, once (safe with several server processes)."""
    cur = conn.execute(f"UPDATE passes SET {col} = ? WHERE id = ? AND {col} IS NULL", (_iso(now), pass_id))
    conn.commit()
    return cur.rowcount == 1


def due_reminders(conn, now: datetime | None = None) -> list[tuple[dict, str]]:
    """Passes that need an email now: ('soon', pass) about 2 days before the end, ('ended', pass) after it.
    Each is returned once: the caller sends it right away."""
    now = _now(now)
    refresh(conn)
    if now.hour < REMIND_FROM_HOUR:
        return []
    out: list[tuple[dict, str]] = []
    for r in conn.execute("SELECT * FROM passes WHERE status = 'active' AND reminded_soon_at IS NULL "
                          "AND starts_at <= ? AND ends_at > ? AND ends_at <= ?",
                          (_iso(now), _iso(now), _iso(now + REMIND_BEFORE))).fetchall():
        if not _followed(conn, r) and _claim(conn, r["id"], "reminded_soon_at", now):
            out.append((dict(r), "soon"))
    for r in conn.execute("SELECT * FROM passes WHERE status = 'active' AND reminded_end_at IS NULL "
                          "AND ends_at <= ? AND ends_at > ?", (_iso(now), _iso(now - REMIND_ENDED_FOR))).fetchall():
        if not _followed(conn, r) and not current_pass(conn, r["user_id"], now) \
                and _claim(conn, r["id"], "reminded_end_at", now):
            out.append((dict(r), "ended"))
    return out


def reminder_email(conn, row: dict, kind: str, app_url: str, now: datetime | None = None) -> tuple[str, str]:
    """(subject, text) for a pass reminder."""
    now = _now(now)
    plan = PLANS.get(row["plan"], PLANS["max"])
    ends = datetime.fromisoformat(row["ends_at"])
    when = ends.strftime("%d %b")
    try:
        q = quote(conn, row["user_id"], plan.code, now)
    except QuotaError:
        q = None
    price = f"₹{round(q['amount_paise'] / 100)}" if q else f"₹{plan.price_inr}"
    deal = (f" Renew now and get ₹{round(q['discount_paise'] / 100)} off for renewing in a row."
            if q and q["discount_paise"] else "")
    link = f"{app_url}/settings#billing"
    if kind == "soon":
        u = usage(conn, row["user_id"], now=now)
        left = [f"- {u['applications']['limit'] - u['applications']['used']} applications",
                f"- {u['practice']['limit'] - u['practice']['used']} interview practice",
                f"- {u['recruiter']['limit'] - u['recruiter']['used']} recruiter searches"]
        hours = (ends - now).total_seconds() / 3600
        in_days = "tomorrow" if hours <= 36 else "in 2 days"
        subject = f"Your {plan.name} pass ends {in_days}"
        text = (f"Your {plan.name} pass ends on {when}. You still have:\n\n" + "\n".join(left) +
                f"\n\nUse them before it ends; nothing carries over to the next pass.\n\n"
                f"To keep going, buy another {plan.name} pass ({price} for {plan.days} days). It starts the day this "
                f"one ends, so you lose no days.{deal}\n\n{link}")
    else:
        subject = f"Your {plan.name} pass has ended"
        text = (f"Your {plan.name} pass ended on {when}. You're on the free plan now: your saved jobs, tracker and "
                f"documents are all still there.\n\n"
                f"To keep getting AI match scores, tailored applications and recruiter searches, buy another pass "
                f"({plan.name}: {price} for {plan.days} days).{deal}\n\n{link}")
    return subject, text


# ------------------------------------------------------------------ admin-editable plans
def refresh(conn) -> None:
    """Apply the admin's plan changes (cheap: one small read; rebuilt only when they changed)."""
    global PLANS, PACKS, _applied
    raw = db.get_setting(conn, CONFIG_KEY) or {}
    key = json.dumps(raw, sort_keys=True)
    if key == _applied:
        return
    with _lock:
        plans_, packs_ = dict(DEFAULT_PLANS), dict(DEFAULT_PACKS)
        for code, vals in (raw.get("plans") or {}).items():
            if code in plans_:
                fields = FREE_FIELDS if code == "free" else PLAN_FIELDS
                plans_[code] = replace(plans_[code], **{k: int(v) for k, v in vals.items() if k in fields})
        for code, vals in (raw.get("packs") or {}).items():
            if code in packs_:
                packs_[code] = replace(packs_[code], **{k: int(v) for k, v in vals.items() if k in PACK_FIELDS})
        PLANS, PACKS, _applied = plans_, packs_, key


def config(conn) -> dict:
    """Every plan and pack as it is now, with the defaults, for the admin page."""
    refresh(conn)

    def plan_row(code: str) -> dict:
        p, d = PLANS[code], DEFAULT_PLANS[code]
        fields = FREE_FIELDS if code == "free" else PLAN_FIELDS
        return {"code": code, "name": p.name, "values": {k: getattr(p, k) for k in fields},
                "defaults": {k: getattr(d, k) for k in fields}, "min_passes": p.min_passes}

    def pack_row(code: str) -> dict:
        k, d = PACKS[code], DEFAULT_PACKS[code]
        plans_with = [c for c in PAID if code in PLANS[c].packs]
        return {"code": code, "name": k.name, "feature": k.feature, "plans": plans_with,
                "values": {f: getattr(k, f) for f in PACK_FIELDS}, "defaults": {f: getattr(d, f) for f in PACK_FIELDS}}

    return {"plans": [plan_row(c) for c in ("free",) + PAID], "packs": [pack_row(c) for c in PACKS],
            "limits": {"plan": PLAN_FIELDS, "free": FREE_FIELDS, "pack": PACK_FIELDS}}


def save_config(conn, patch: dict) -> dict:
    """Change plans/packs: {"plans": {"max": {"price_inr": 399}}, "packs": {"score10": {"price_inr": 29}}}.
    Only the given fields change; a value equal to the default is dropped. Already-bought passes keep their
    dates; new limits apply to everyone from now on."""
    current = db.get_setting(conn, CONFIG_KEY) or {}
    out = {"plans": dict(current.get("plans") or {}), "packs": dict(current.get("packs") or {})}
    for section, table, defaults in (("plans", None, DEFAULT_PLANS), ("packs", PACK_FIELDS, DEFAULT_PACKS)):
        for code, vals in (patch.get(section) or {}).items():
            if code not in defaults:
                raise QuotaError(f"Unknown {section[:-1]} {code!r}.")
            fields = table or (FREE_FIELDS if code == "free" else PLAN_FIELDS)
            row = dict(out[section].get(code) or {})
            for k, v in (vals or {}).items():
                if k not in fields:
                    raise QuotaError(f"{code}: '{k}' can't be changed.")
                try:
                    v = int(v)
                except (TypeError, ValueError) as e:
                    raise QuotaError(f"{code}: '{k}' must be a number.") from e
                lo, hi = fields[k]
                if not lo <= v <= hi:
                    raise QuotaError(f"{code}: '{k}' must be between {lo} and {hi}.")
                if v == getattr(defaults[code], k):
                    row.pop(k, None)
                else:
                    row[k] = v
            if row:
                out[section][code] = row
            else:
                out[section].pop(code, None)
    db.set_setting(conn, CONFIG_KEY, out)
    refresh(conn)
    return config(conn)
