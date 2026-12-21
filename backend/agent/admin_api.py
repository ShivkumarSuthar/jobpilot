"""Admin API: platform keys and settings, users, usage. Every route requires an admin."""
from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import threading

from . import cms_seo, account, catalog, coins, curated, db, errors, geo, mailer, platform_settings, scheduler
from . import claude_bill
from .llm import USD_TO_INR
from .deps import get_conn, require_admin
from .llm import LLMError
from .platform_settings import SettingsError

router = APIRouter(prefix="/api/admin", tags=["admin"])

RAZORPAY_FEE = 0.0236  # 2% + 18% GST on the fee, per payment (Razorpay standard pricing)


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def audit(conn, admin_id: int | None, action: str, target: int | None = None, detail: str = "") -> None:
    """Record what an admin did. Never raises: the action itself already happened."""
    try:
        admin = db.user_by_id(conn, admin_id) if admin_id else None
        tgt = db.user_by_id(conn, target) if target else None
        conn.execute("INSERT INTO admin_audit (admin_id, admin_email, action, target_user, target_email, detail, "
                     "created_at) VALUES (?,?,?,?,?,?,?)",
                     (admin_id, admin["email"] if admin else None, action, target, tgt["email"] if tgt else None,
                      detail[:500], _now()))
        conn.commit()
    except Exception:  # noqa: BLE001
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass


# ------------------------------------------------------------------ overview
@router.get("/overview")
def overview(_: int = Depends(require_admin), conn=Depends(get_conn)):
    today, month = db.today(), db.month_start()
    week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
    u_row = conn.execute(
        f"""SELECT COUNT(*) AS users,
                  SUM(CASE WHEN disabled = 1 THEN 1 ELSE 0 END) AS disabled_users,
                  SUM(CASE WHEN email_verified = 0 THEN 1 ELSE 0 END) AS unverified_users,
                  SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_users_today,
                  SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_users_week,
                  SUM(CASE WHEN COALESCE(last_seen_at, created_at) >= ? THEN 1 ELSE 0 END) AS active_week,
                  SUM(CASE WHEN COALESCE(last_seen_at, created_at) >= ? THEN 1 ELSE 0 END) AS active_today,
                  SUM(CASE WHEN {_PAID} THEN 1 ELSE 0 END) AS paying_users
           FROM users u WHERE u.role != 'admin'""",  # the admins themselves aren't users of the business
        (today, week_ago, week_ago, today),
    ).fetchone()
    doc_placeholders = ",".join("?" * len(DOC_KINDS))
    us_row = conn.execute(
        f"""SELECT SUM(CASE WHEN kind = 'run' AND created_at >= ? THEN 1 ELSE 0 END) AS searches_today,
                   SUM(CASE WHEN kind = 'score' AND created_at >= ? THEN 1 ELSE 0 END) AS ai_scores_today,
                   SUM(CASE WHEN kind IN ({doc_placeholders}) AND created_at >= ? THEN 1 ELSE 0 END) AS ai_docs_today,
                   COALESCE(SUM(CASE WHEN billing = 'platform' AND created_at >= ? THEN cost_usd ELSE 0 END), 0) AS cost_today,
                   COALESCE(SUM(CASE WHEN billing = 'platform' THEN cost_usd ELSE 0 END), 0) AS cost_month
            FROM usage WHERE created_at >= ?""",
        (today, today, *DOC_KINDS, today, today, min(today, month)),
    ).fetchone()
    pooled_jobs = conn.execute("SELECT COUNT(*) FROM job_pool").fetchone()[0]
    ai_signups = ai_signup_stats(conn)
    mail = mailer.status(conn=conn)

    return {
        "users": int(u_row["users"] or 0),
        "disabled_users": int(u_row["disabled_users"] or 0),
        # opened the app today (last_seen_at, noted hourly), not "used AI today"
        "active_today": int(u_row["active_today"] or 0),
        "new_users_today": int(u_row["new_users_today"] or 0),
        "new_users_week": int(u_row["new_users_week"] or 0),
        "active_week": int(u_row["active_week"] or 0),
        "paying_users": int(u_row["paying_users"] or 0),
        # Searches are free (no AI); AI runs only when a user asks: a score, or a document.
        "searches_today": int(us_row["searches_today"] or 0),
        "ai_scores_today": int(us_row["ai_scores_today"] or 0),
        "ai_docs_today": int(us_row["ai_docs_today"] or 0),
        "platform_cost_today": round(float(us_row["cost_today"] or 0), 4),
        "platform_cost_month": round(float(us_row["cost_month"] or 0), 4),
        "usd_to_inr": USD_TO_INR,
        "pooled_jobs": int(pooled_jobs or 0),
        "ai_signups": ai_signups,
        "unverified_users": int(u_row["unverified_users"] or 0),
        "email_configured": mailer.auth_configured(),
        "general_email_configured": mailer.general_configured(),
        "email": mail,
        "auto_run": scheduler.status(conn),
        "setup_warnings": setup_warnings(conn, mail=mail),
    }


AI_SIGNUP_DAYS = 30


def ai_signup_stats(conn, days: int = AI_SIGNUP_DAYS) -> dict:
    """Sign-ups that came from an AI answer (ChatGPT, Perplexity...) in the last `days`: per assistant and per
    landing page, which shows the pages AI assistants recommend."""
    since = (datetime.now() - timedelta(days=days)).isoformat(timespec="seconds")
    total = conn.execute("SELECT COUNT(*) FROM users WHERE created_at >= ? AND role != 'admin'", (since,)).fetchone()[0]
    by_source = conn.execute(
        """SELECT ai_source AS source, COUNT(*) AS n FROM users WHERE created_at >= ? AND ai_source IS NOT NULL
           GROUP BY ai_source ORDER BY n DESC, ai_source""", (since,)).fetchall()
    by_landing = conn.execute(
        """SELECT COALESCE(ai_landing, '') AS path, COUNT(*) AS n FROM users WHERE created_at >= ? AND ai_source IS NOT NULL
           GROUP BY COALESCE(ai_landing, '') ORDER BY n DESC, path LIMIT 8""", (since,)).fetchall()
    ai = sum(int(r["n"]) for r in by_source)
    return {"days": days, "total": ai, "all_signups": int(total or 0),
            "by_source": [{"source": r["source"], "n": int(r["n"])} for r in by_source],
            "by_landing": [{"path": r["path"] or "(unknown)", "n": int(r["n"])} for r in by_landing]}


def _counts(conn, expr: str, since: str, where: str = "", limit: int = 10) -> list[dict]:
    rows = conn.execute(f"""SELECT {expr} AS k, COUNT(*) AS n FROM users
                            WHERE created_at >= ? AND role != 'admin' {where}
                            GROUP BY {expr} ORDER BY n DESC, k LIMIT {int(limit)}""", (since,)).fetchall()
    return [{"key": r["k"] or "(unknown)", "n": int(r["n"])} for r in rows]


@router.get("/signup-insights")
def signup_insights(days: int = 30, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Where the last `days` of sign-ups are (state, city, country, from agent/geo.py) and how they found us
    (source, medium, campaign, landing page, from the first visit). Admins are left out."""
    from . import geo

    days = max(1, min(int(days), 365))
    since = (datetime.now() - timedelta(days=days)).isoformat(timespec="seconds")
    total = conn.execute("SELECT COUNT(*) FROM users WHERE created_at >= ? AND role != 'admin'", (since,)).fetchone()[0]
    located = "AND signup_country IS NOT NULL"
    return {
        "days": days,
        "total": int(total or 0),
        "located": conn.execute(f"SELECT COUNT(*) FROM users WHERE created_at >= ? AND role != 'admin' {located}",
                                (since,)).fetchone()[0],
        "geo_ready": geo.available(),
        "attribution": geo.ATTRIBUTION,
        "by_state": _counts(conn, "signup_region", since, "AND signup_country = 'IN'"),
        "by_city": _counts(conn, "signup_city", since, located),
        "by_country": _counts(conn, "signup_country", since, located),
        # an AI answer (ai_source) counts as its own source when no first visit was recorded
        "by_source": _counts(conn, "COALESCE(signup_source, ai_source)", since),
        "by_medium": _counts(conn, "signup_medium", since, "AND signup_medium IS NOT NULL"),
        "by_campaign": _counts(conn, "signup_campaign", since, "AND signup_campaign IS NOT NULL"),
        "by_landing": _counts(conn, "COALESCE(signup_landing, ai_landing)", since,
                              "AND COALESCE(signup_landing, ai_landing) IS NOT NULL", limit=8),
    }


DOC_KINDS = ("kit", "resume", "cover_letter", "email", "linkedin_note", "resume_review", "resume_bullet",
             "resume_summary", "resume_import", "social_post", "interview_prep", "mock_interview", "resume_update")


def setup_warnings(conn, mail: dict | None = None) -> list[str]:
    """Things that make a public, paid site unsafe or unapprovable. Shown at the top of the Admin page."""
    s = platform_settings.settings(conn)
    keys = platform_settings.keys(conn)
    public = mailer.is_public_deployment()
    out = []
    has_platform_ai = bool(keys.get("anthropic_key") or keys.get("gemini_key"))
    if public and not mailer.auth_configured():
        out.append("Account emails (Resend) are not set up. New users can't confirm their email, so they get no AI, "
                   "and nobody can reset a password. Add the Resend API key and the no-reply sender under Email & site.")
    if public and not mailer.general_configured():
        out.append("General emails (Brevo) are not set up: daily job emails, spark reminders and announcements are "
                   "not sent. Add the Brevo API key and the general sender under Email & site.")
    if not public and has_platform_ai and s["billing_enabled"]:
        out.append("The site address under Email & site is not an https:// address: email links point to "
                   f"{mailer.app_url()} and login cookies aren't marked secure.")
    if public and not s["require_email_verification"] and has_platform_ai:
        out.append("Email verification is off: anyone can sign up many accounts and spend your platform AI key.")
    mail = mail if mail is not None else mailer.status(conn=conn)
    for ch, provider in (("auth", "Resend"), ("general", "Brevo")):
        lim, used = mail[ch]["limit"], mail[ch]["sent_today"]
        if lim and used >= 0.8 * lim:
            out.append(f"{provider} has sent {used} of its {lim} emails today. "
                       + ("Account emails over the limit are refused by Resend: raise the plan, then the limit "
                          "under Email & site." if ch == "auth" else
                          "The rest wait in the queue until tomorrow; raise the Brevo plan and the limit to send more."))
    if has_platform_ai and not int(s.get("platform_daily_budget_usd") or 0):
        out.append("No daily AI budget for the whole site. Set one under Platform settings, and a spend limit "
                   "in your AI provider's console.")
    cheap = "claude-haiku-5-5"
    if has_platform_ai and s["ai_provider"] == "claude":
        pricey = [label for key, label in (("scoring_model", "scoring"), ("writing_model", "resumes and letters"))
                  if s.get(key) != cheap]
        if pricey:
            out.append(f"The AI model for {' and '.join(pricey)} is not Haiku 5.5. Spark prices assume Haiku; other "
                       "models cost 20-40x more per call. Change it under AI settings.")
    for pid, name in (("google", "Google"), ("github", "GitHub"), ("linkedin", "LinkedIn")):
        if bool(keys.get(f"{pid}_client_id")) != bool(keys.get(f"{pid}_client_secret")):
            out.append(f"Login with {name}: enter both the client ID and the client secret, or the button stays hidden.")
    if s["billing_enabled"]:
        if not has_platform_ai:
            out.append("Payments are on but there is no platform AI key: paying users would get no AI.")
        if not keys.get("razorpay_webhook_secret"):
            out.append("Payments are on but the Razorpay webhook secret is not set (Sparks & Payments): a user who "
                       "closes the tab right after paying won't get their sparks.")
        missing = [label for key, label in (("operator_name", "business name"), ("contact_email", "contact email"),
                                             ("operator_address", "address"), ("operator_phone", "phone"))
                   if not str(s.get(key) or "").strip()]
        if missing:
            out.append("Payments are on but the Contact page is missing your " + ", ".join(missing)
                       + ". Razorpay requires these details.")
    return out


# ------------------------------------------------------------------ users
_BALANCE = """(SELECT COALESCE(SUM(l.remaining), 0) FROM coin_lots l WHERE l.user_id = u.id AND l.remaining > 0
               AND l.expires_at > :now)"""
# Paying = a payment that wasn't fully refunded. (It used to be "has a bought lot": refunded buyers kept counting,
# and Users, Announce and Revenue disagreed.)
PAID_STATUSES = "('paid', 'partially_refunded')"
_PAID = f"EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id AND p.status IN {PAID_STATUSES})"


@router.get("/users")
def list_users(q: str = "", plan: str = "", status: str = "", sort: str = "", limit: int = 50, offset: int = 0,
               user_id: int | None = None, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Users, newest first (or sorted by paid / cost / coins / active). q: name or email;
    status: paid / free / admin / unverified / disabled / no_coins."""
    today, month, now = db.today(), db.month_start(), _now()
    limit, offset = max(1, min(200, limit)), max(0, offset)
    where, args = ["1 = 1"], {"now": now, "today": today, "month": month}
    if user_id is not None:  # one user's row (the detail drawer)
        where.append("u.id = :uid")
        args["uid"] = user_id
    if q.strip():
        # also by place or source: "Pune", "Bihar", "linkedin"
        where.append("(u.email ILIKE :q OR u.name ILIKE :q OR u.signup_city ILIKE :q OR u.signup_region ILIKE :q "
                     "OR u.last_city ILIKE :q OR u.last_region ILIKE :q OR u.signup_source ILIKE :q "
                     "OR u.ai_source ILIKE :q OR u.signup_campaign ILIKE :q)")
        args["q"] = f"%{q.strip()}%"
    status = status or {"free": "free"}.get(plan, "paid" if plan else "")
    if status == "paid":
        where.append(_PAID)
    elif status == "free":
        where.append(f"NOT {_PAID}")
    elif status == "no_coins":
        where.append(f"{_BALANCE} = 0")
    elif status == "admin":
        where.append("u.role = 'admin'")
    elif status == "unverified":
        where.append("u.email_verified = 0")
    elif status == "no_phone":
        where.append("u.phone_verified = 0")
    elif status == "disabled":
        where.append("u.disabled = 1")
    # "<key>" sorts high to low, "<key>_asc" low to high. Only whitelisted columns reach SQL.
    order_cols = {
        "": "u.id",
        "joined": "u.id",
        "paid": "paid_total_paise",
        "cost": "platform_cost_month",
        "coins": "coins",
        "active": "COALESCE(u.last_seen_at, u.created_at)",
        "name": "LOWER(COALESCE(NULLIF(u.name, ''), u.email))",
    }
    asc = sort.endswith("_asc")
    col = order_cols.get(sort.removesuffix("_asc"), "u.id")
    order_by = f"{col} {'ASC' if asc else 'DESC'}, u.id DESC"
    w = " AND ".join(where)
    total = conn.execute(f"SELECT COUNT(*) FROM users u WHERE {w}", args).fetchone()[0]
    rows = conn.execute(
        f"""SELECT u.id, u.email, u.name, u.role, u.disabled, u.created_at, u.email_verified, u.last_seen_at,
              u.phone, u.phone_verified, u.signup_city, u.signup_region, u.signup_country,
              u.last_city, u.last_region, u.last_country, COALESCE(u.signup_source, u.ai_source) AS source,
              u.signup_medium, u.signup_campaign,
              (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id) AS jobs,
              (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id AND j.applied_at IS NOT NULL) AS applied,
              (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.kind = 'score' AND g.created_at >= :today)
                AS scores_today,
              (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.created_at >= :today AND g.kind IN
                ({','.join(repr(k) for k in DOC_KINDS)})) AS docs_today,
              (SELECT COALESCE(SUM(cost_usd), 0) FROM usage g
                 WHERE g.user_id = u.id AND g.billing = 'platform' AND g.created_at >= :month) AS platform_cost_month,
              (SELECT COALESCE(SUM(amount_paise), 0) FROM payments y
                 WHERE y.user_id = u.id AND y.status IN ('paid', 'partially_refunded')) AS paid_total_paise,
              -- last time they used the app (deps.current_user notes it hourly); before that was kept, the last
              -- AI action (an account that only browses showed "—" or an old date)
              COALESCE(u.last_seen_at, (SELECT MAX(created_at) FROM usage g WHERE g.user_id = u.id), u.created_at)
                AS last_active,
              (SELECT COALESCE(-SUM(c.delta), 0) FROM coin_ledger c WHERE c.user_id = u.id AND c.delta < 0
                 AND c.refunded = 0 AND c.kind NOT IN ('revoked', 'admin_deduct') AND c.created_at >= :month) AS coins_spent_month,
              {_BALANCE} AS coins, CASE WHEN {_PAID} THEN 1 ELSE 0 END AS paid
           FROM users u WHERE {w} ORDER BY {order_by} LIMIT :limit OFFSET :offset""",
        {**args, "limit": limit, "offset": offset}).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["disabled"] = bool(d["disabled"])
        d["email_verified"] = bool(d["email_verified"])
        d["phone_verified"] = bool(d["phone_verified"])
        d["signup_location"] = geo.label(d.pop("signup_city"), d.pop("signup_region"), d.pop("signup_country"))
        d["last_location"] = geo.label(d.pop("last_city"), d.pop("last_region"), d.pop("last_country"))
        d["paid"] = bool(d["paid"])
        d["platform_cost_month"] = round(d["platform_cost_month"], 4)
        out.append(d)
    return {"users": out, "total": total, "limit": limit, "offset": offset}


def _user_row(conn, user_id: int) -> dict:
    return list_users(user_id=user_id, limit=1, conn=conn)["users"][0]


@router.get("/users/{user_id}")
def user_detail(user_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Everything support needs about one user: coins (balance, batches, history), payments, AI use, admin
    actions."""
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    since = (datetime.now() - timedelta(days=30)).strftime("%Y-%m-%d")
    usage_rows = conn.execute(
        "SELECT kind, COUNT(*) AS n, COALESCE(SUM(cost_usd), 0) AS cost_usd FROM usage "  # searches ('run') use no AI
        "WHERE user_id = ? AND created_at >= ? AND kind != 'run' GROUP BY kind ORDER BY n DESC", (user_id, since)).fetchall()
    return {
        "user": _user_row(conn, user_id),
        "coins": coins.summary(conn, user_id),
        "lots": [dict(r) for r in conn.execute(
            "SELECT id, source, coins, remaining, expires_at, order_id, note, created_at FROM coin_lots "
            "WHERE user_id = ? ORDER BY id DESC", (user_id,))],
        "history": coins.history(conn, user_id, 100),
        "payments": [dict(r) for r in conn.execute(
            "SELECT order_id, payment_id, item, amount_paise, status, created_at, paid_at FROM payments "
            "WHERE user_id = ? ORDER BY id DESC", (user_id,))],
        "ai_last_30_days": [
            {"kind": r["kind"], "n": r["n"], "cost_usd": round(float(r["cost_usd"] or 0), 4)}
            for r in usage_rows
        ],
        "audit": [dict(r) for r in conn.execute(
            "SELECT admin_email, action, detail, created_at FROM admin_audit WHERE target_user = ? "
            "ORDER BY id DESC LIMIT 50", (user_id,))],
    }


class UserPatch(BaseModel):
    role: Literal["admin", "user"] | None = None
    disabled: bool | None = None


@router.patch("/users/{user_id}")
def update_user(user_id: int, body: UserPatch, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    target = db.user_by_id(conn, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    if user_id == admin_id and (body.disabled or body.role == "user"):
        raise HTTPException(400, "You cannot disable or demote your own account.")
    fields: dict = {}
    if body.role is not None:
        fields["role"] = body.role
    if body.disabled is not None:
        fields["disabled"] = int(body.disabled)
    if body.disabled:
        fields["session_epoch"] = (target["session_epoch"] or 0) + 1  # log them out everywhere
    db.update_user(conn, user_id, **fields)
    if body.role is not None and body.role != target["role"]:
        audit(conn, admin_id, "role", user_id, f"{target['role']} -> {body.role}")
    if body.disabled is not None and bool(body.disabled) != bool(target["disabled"]):
        audit(conn, admin_id, "disable" if body.disabled else "enable", user_id)
    return _user_row(conn, user_id)


@router.post("/users/{user_id}/verify")
def verify_user(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Mark the email as confirmed (e.g. the user shows the email reached them another way)."""
    if not db.user_by_id(conn, user_id):
        raise HTTPException(404, "User not found")
    db.update_user(conn, user_id, email_verified=1)
    audit(conn, admin_id, "verify_email", user_id)
    return _user_row(conn, user_id)


@router.post("/users/{user_id}/clear-phone")
def clear_phone(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Remove the verified mobile number (the user lost it, or it belongs to someone else): they verify a new one.
    Their sessions end, so the next visit asks for the number."""
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    db.update_user(conn, user_id, phone=None, phone_verified=0, phone_legacy=0,
                   session_epoch=(u["session_epoch"] or 0) + 1)
    audit(conn, admin_id, "clear_phone", user_id)
    return _user_row(conn, user_id)


# ------------------------------------------------------------------ mobile number rollout
class PhoneRollout(BaseModel):
    email: bool = True


def _phone_pending(conn) -> list[tuple[int, str, str]]:
    """Joined before phone checks, no number yet, active, email confirmed: who the rollout email goes to."""
    return [(r["id"], r["email"], r["name"]) for r in conn.execute(
        "SELECT id, email, name FROM users WHERE disabled = 0 AND role != 'admin' AND phone_legacy = 1 "
        "AND phone_verified = 0 AND email_verified = 1 ORDER BY id")]


@router.get("/phone-rollout")
def phone_rollout_status(_: int = Depends(require_admin), conn=Depends(get_conn)):
    from . import sms_otp

    one = lambda q: conn.execute(q).fetchone()[0]  # noqa: E731
    dev = sms_otp.dev_mode(conn)
    return {
        "sms_configured": sms_otp.configured(conn),
        "channel": sms_otp.channel(conn),
        "dev_mode": dev,
        "dev_allowed": sms_otp.dev_allowed(),  # off on the public site: the switch is greyed out there
        "test_numbers": len(platform_settings.settings(conn)["sms_test_numbers"] or []),
        # Dev mode only (no SMS sent): the last codes, newest first, so testers can type them in
        "outbox": [{"phone": p, "code": c, "at": t} for p, c, t in reversed(sms_otp.OUTBOX)] if dev else [],
        "active": account.phone_mode(conn),
        "rollout": account.phone_rollout(conn),
        "grace_days": int(platform_settings.settings(conn)["phone_grace_days"]),
        "verified_users": one("SELECT COUNT(*) FROM users WHERE phone_verified = 1"),
        "pending_existing": len(_phone_pending(conn)),
        "email_configured": mailer.general_configured(),
    }


@router.post("/phone-rollout")
def start_phone_rollout(body: PhoneRollout, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Existing users must verify their mobile number within the grace period (Settings: phone_grace_days); until
    then they can skip. Optionally emails them (in the background). Starting again moves the deadline."""
    import threading
    from . import sms_otp

    if not account.phone_mode(conn):
        raise HTTPException(400, "Set up MSG91 verification codes (WhatsApp or SMS) first, with the mobile number check on.")
    code_via = "WhatsApp" if sms_otp.channel(conn) == "whatsapp" else "SMS"
    days = int(platform_settings.settings(conn)["phone_grace_days"])
    deadline = datetime.now() + timedelta(days=days)
    db.set_setting(conn, account.PHONE_ROLLOUT_KEY, {"deadline": deadline.isoformat(timespec="seconds"),
                                                     "started_at": _now()})
    to = _phone_pending(conn) if body.email else []
    if to:
        day = deadline.strftime("%d %b %Y")
        url = f"{mailer.app_url()}/dashboard"

        def send_all():
            for _uid, email, name in to:
                try:
                    text = (f"Hi {name},\n\nTo keep ApplyAlter accounts safe and free of fake sign-ups, we now verify "
                            f"each account's mobile number with a one-time {code_via} code. It takes under a minute.\n\n"
                            f"Please verify your number by {day}. After that date ApplyAlter will ask for it before "
                            f"opening.\n\n{url}\n\nYour number is used only to secure your account. We never "
                            f"share it with anyone.\n")
                    template = {"headline": "Verify your mobile number",
                                "blocks": [{"type": "p", "text": f"Hi {name},"},
                                           {"type": "p", "text": f"To keep ApplyAlter accounts safe and free of fake "
                                            f"sign-ups, we now verify each account's mobile number with a one-time {code_via} "
                                            "code. It takes under a minute."},
                                           {"type": "p", "text": f"Please verify your number by {day}. After that "
                                            "date ApplyAlter will ask for it before opening."},
                                           {"type": "button", "label": "Verify my number", "url": url, "fallback": True},
                                           {"type": "muted", "text": "Your number is used only to secure your account. "
                                            "We never share it with anyone."}]}
                    mailer.send_general_email(email, "Verify your mobile number on ApplyAlter", text,
                                              kind="announcement", button=("Verify my number", url), template=template)
                except Exception as e:  # noqa: BLE001
                    errors.record("admin", "phone rollout email", e)

        threading.Thread(target=send_all, daemon=True, name="phone-rollout").start()
    audit(conn, admin_id, "phone_rollout", None, f"deadline {deadline:%Y-%m-%d}, emails {len(to)}")
    return {"ok": True, "deadline": deadline.isoformat(timespec="seconds"), "emails": len(to),
            "email_configured": mailer.general_configured()}


@router.post("/users/{user_id}/resend-verification")
def resend_verification(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u["email_verified"]:
        raise HTTPException(400, "This email is already confirmed.")
    account.send_verification(conn, user_id)
    audit(conn, admin_id, "resend_verification", user_id)
    return {"ok": True, "email_configured": mailer.auth_configured()}


@router.post("/users/{user_id}/reset-password")
def send_reset(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Email the user a password reset link (the admin never sees or sets the password)."""
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u["disabled"]:
        raise HTTPException(400, "Enable the account first.")
    account.request_password_reset(conn, u["email"])
    audit(conn, admin_id, "send_password_reset", user_id)
    return {"ok": True, "email_configured": mailer.auth_configured()}


class DeleteUser(BaseModel):
    confirm_email: str = Field(max_length=200)


@router.delete("/users/{user_id}")
def delete_user(user_id: int, body: DeleteUser, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Delete an account and its data. The admin types the user's email to confirm."""
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if user_id == admin_id:
        raise HTTPException(400, "Delete your own account from Settings -> Your data.")
    if body.confirm_email.strip().lower() != u["email"].lower():
        raise HTTPException(400, "Type the user's email exactly to confirm.")
    if u["role"] == "admin" and db.count_admins(conn) <= 1:
        raise HTTPException(400, "This is the only admin.")
    audit(conn, admin_id, "delete_user", user_id, u["email"])
    db.delete_user(conn, user_id)
    return {"ok": True}


# ------------------------------------------------------------------ daily automatic run
@router.post("/auto-run")
def run_daily_now(_: int = Depends(require_admin)):
    """Start the daily search for all active users now (respects each user's on/off setting)."""
    if scheduler.is_running():
        raise HTTPException(409, "The daily search is already running.")
    threading.Thread(target=scheduler.run_pass, daemon=True).start()
    return {"ok": True}


# ------------------------------------------------------------------ platform settings
@router.get("/settings")
def get_settings(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return platform_settings.settings(conn)


@router.put("/settings")
def put_settings(patch: dict, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if patch.get("billing_enabled") and not platform_settings.settings(conn)["billing_enabled"] \
            and not platform_settings.keys(conn).get("razorpay_webhook_secret"):
        raise HTTPException(400, "Add the Razorpay webhook secret first (Sparks & Payments -> Razorpay keys, and the "
                                 "same secret on the webhook in your Razorpay dashboard): without it, a user who "
                                 "closes the tab after paying gets nothing.")
    before = platform_settings.settings(conn)
    try:
        saved = platform_settings.save_settings(conn, patch)
    except SettingsError as e:
        raise HTTPException(400, str(e)) from e
    changed = {k: saved[k] for k in patch if k in saved and before.get(k) != saved[k]}
    if "sms_test_code" in changed:
        changed["sms_test_code"] = "(changed)"  # the audit log is no place for a code that gets past the phone check
    if changed:
        audit(conn, admin_id, "settings", None, json.dumps(changed)[:500])
    if "brand_palette" in changed or any(k.startswith("contact_") or k.startswith("operator_") for k in changed):
        cms_seo.reset_cache()  # public bootstrap / JSON-LD carries brand & contact info
    return saved


class PlatformKeys(BaseModel):
    # An unknown key is refused (422) instead of silently dropped: a key added to platform_settings.KEY_ENV but
    # not here used to show "saved" in Admin while nothing was stored. tests/test_admin checks the two match.
    model_config = {"extra": "forbid"}
    anthropic_key: str | None = Field(default=None, max_length=300)
    gemini_key: str | None = Field(default=None, max_length=300)
    anthropic_admin_key: str | None = Field(default=None, max_length=300)
    adzuna_app_id: str | None = Field(default=None, max_length=100)
    adzuna_app_key: str | None = Field(default=None, max_length=100)
    jooble_key: str | None = Field(default=None, max_length=200)
    jsearch_key: str | None = Field(default=None, max_length=200)
    serper_key: str | None = Field(default=None, max_length=200)
    hunter_key: str | None = Field(default=None, max_length=200)
    dataforseo_login: str | None = Field(default=None, max_length=200)
    dataforseo_password: str | None = Field(default=None, max_length=200)
    razorpay_key_id: str | None = Field(default=None, max_length=100)
    razorpay_key_secret: str | None = Field(default=None, max_length=200)
    razorpay_webhook_secret: str | None = Field(default=None, max_length=200)
    smtp_password: str | None = Field(default=None, max_length=300)
    resend_api_key: str | None = Field(default=None, max_length=300)
    brevo_api_key: str | None = Field(default=None, max_length=300)
    inbound_email_secret: str | None = Field(default=None, max_length=200)
    google_client_id: str | None = Field(default=None, max_length=300)
    google_client_secret: str | None = Field(default=None, max_length=300)
    github_client_id: str | None = Field(default=None, max_length=300)
    github_client_secret: str | None = Field(default=None, max_length=300)
    linkedin_client_id: str | None = Field(default=None, max_length=300)
    linkedin_client_secret: str | None = Field(default=None, max_length=300)
    pagespeed_api_key: str | None = Field(default=None, max_length=300)
    google_service_account_json: str | None = Field(default=None, max_length=12000)
    github_autofix_token: str | None = Field(default=None, max_length=500)
    careerjet_affid: str | None = Field(default=None, max_length=100)
    msg91_auth_key: str | None = Field(default=None, max_length=200)


@router.get("/claude-bill")
def get_claude_bill(days: int = 30, refresh: bool = False, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Claude's real daily cost (Anthropic Usage and Cost API) next to our own figure for the same days."""
    days = max(7, min(days, 90))
    key = platform_settings.keys(conn).get("anthropic_admin_key")
    return {**claude_bill.refresh(conn, key, days=days, force=refresh), "usd_to_inr": USD_TO_INR}


@router.get("/keys")
def get_platform_keys(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return platform_settings.key_status(conn)


@router.put("/keys")
def put_platform_keys(body: PlatformKeys, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Only fields that are sent are changed. Empty string removes a key. AI keys are verified first."""
    from . import api  # late import: tests replace api.verify_api_key

    sent = body.model_dump(exclude_none=True)
    if "razorpay_key_id" in sent and sent["razorpay_key_id"].strip() and not sent["razorpay_key_id"].strip().startswith("rzp_"):
        raise HTTPException(400, "A Razorpay Key ID starts with rzp_live_ or rzp_test_.")
    if "adzuna_app_id" in sent or "adzuna_app_key" in sent:
        if bool(sent.get("adzuna_app_id", "").strip()) != bool(sent.get("adzuna_app_key", "").strip()):
            raise HTTPException(400, "Enter both the Adzuna App ID and App Key.")
    if sent.get("anthropic_admin_key", "").strip() and not sent["anthropic_admin_key"].strip().startswith("sk-ant-admin"):
        raise HTTPException(400, "An Admin API key starts with sk-ant-admin. Make one in the Claude Console under Admin keys.")
    if sent.get("resend_api_key", "").strip() and not sent["resend_api_key"].strip().startswith("re_"):
        raise HTTPException(400, "A Resend API key starts with re_.")
    if sent.get("brevo_api_key", "").strip() and not sent["brevo_api_key"].strip().startswith("xkeysib-"):
        raise HTTPException(400, "A Brevo API key starts with xkeysib- (an SMTP key, xsmtpsib-, goes under SMTP).")
    if "google_service_account_json" in sent and sent["google_service_account_json"].strip():
        try:
            sa = json.loads(sent["google_service_account_json"])
            if not isinstance(sa, dict) or not sa.get("client_email") or not sa.get("private_key"):
                raise HTTPException(400, "Service Account JSON must include client_email and private_key.")
        except json.JSONDecodeError as e:
            raise HTTPException(400, f"Invalid Service Account JSON: {e.msg}") from e
    for field, raw in sent.items():
        value = raw.strip()
        if value:
            try:
                if field == "anthropic_key":
                    api.verify_api_key(value)
                elif field == "gemini_key":
                    api.gemini_models(value, refresh=True)
            except LLMError as e:
                raise HTTPException(400, str(e)) from e
        platform_settings.set_key(conn, field, value or None)
        if field == "anthropic_admin_key":
            db.set_setting(conn, claude_bill.SETTING, None)
        audit(conn, admin_id, "key_set" if value else "key_removed", None, field)  # never the key itself
    return platform_settings.key_status(conn)


class EmailTest(BaseModel):
    channel: Literal["auth", "general"] = "auth"


@router.get("/email/status")
def email_status(_: int = Depends(require_admin)):
    """Which provider each email channel uses now and who it sends from (no secrets)."""
    return mailer.status()


@router.post("/email/test")
def test_email(body: EmailTest | None = None, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Send a test email to the admin now on one channel (auth = Resend, general = Brevo), and say what the
    provider answered."""
    channel = body.channel if body else "auth"
    me = db.user_by_id(conn, admin_id)
    err = mailer.send_test(me["email"], channel)
    audit(conn, admin_id, "email_test", None, f"{channel}: " + ("ok" if not err else err[:200]))
    if err:
        raise HTTPException(400, f"The {channel} email didn't go out: {err}")
    return {"ok": True, "to": me["email"], "channel": channel, **mailer.status()[channel]}


# ------------------------------------------------------------------ fake-hiring reports
@router.get("/reports")
def reports(_: int = Depends(require_admin), conn=Depends(get_conn)):
    """Jobs users flagged as fake hiring, most reported first (latest 200)."""
    rows = conn.execute(
        """SELECT r.job_key,
                  SUM(CASE WHEN r.reason = 'scam' THEN 1 ELSE 0 END) AS scam,
                  SUM(CASE WHEN r.reason = 'not_hiring' THEN 1 ELSE 0 END) AS not_hiring,
                  SUM(CASE WHEN r.reason = 'closed' THEN 1 ELSE 0 END) AS closed,
                  MAX(r.created_at) AS last_at,
                  (SELECT title FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS title,
                  (SELECT company FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS company,
                  (SELECT url FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS url
           FROM job_reports r GROUP BY r.job_key
           ORDER BY COUNT(*) DESC, last_at DESC LIMIT 200""",
    ).fetchall()
    return [dict(r) for r in rows]


# ------------------------------------------------------------------ company catalog (read daily for all users)
class CatalogAdd(BaseModel):
    url: str = Field(min_length=4, max_length=500)
    name: str = Field(default="", max_length=120)


class CatalogPatch(BaseModel):
    active: bool


@router.get("/catalog")
def catalog_list(_: int = Depends(require_admin), conn=Depends(get_conn)):
    catalog.ensure_seed(conn)
    return {"companies": catalog.listing(conn), "summary": catalog.summary(conn), "sweeping": catalog.is_sweeping(),
            "discovery": {**catalog.discovery_status(conn),
                          "available": bool(platform_settings.keys(conn).get("serper_key"))}}


@router.post("/catalog")
def catalog_add(body: CatalogAdd, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Add a company from its careers link (Greenhouse, Lever, Ashby, Recruitee, SmartRecruiters, Workable, or the
    company's own careers page). It is read once now, so the result shows at once."""
    try:
        row = catalog.add(conn, body.url, body.name, admin_id)
    except catalog.CatalogError as e:
        raise HTTPException(400, str(e)) from e
    audit(conn, admin_id, "catalog_add", None, f"{row['name']} ({row['system']}: {row['ident']})"[:200])
    return row


@router.patch("/catalog/{row_id}")
def catalog_patch(row_id: int, body: CatalogPatch, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not catalog.set_active(conn, row_id, body.active):
        raise HTTPException(404, "Not found")
    audit(conn, admin_id, "catalog_on" if body.active else "catalog_off", None, str(row_id))
    return {"ok": True}


@router.delete("/catalog/{row_id}")
def catalog_delete(row_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not catalog.remove(conn, row_id):
        raise HTTPException(404, "Not found")
    audit(conn, admin_id, "catalog_remove", None, str(row_id))
    return {"ok": True}


@router.post("/catalog/sweep")
def catalog_sweep(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Read every company in the catalog now, in the background (it can take a while)."""
    started = catalog.sweep_in_background(force=True)
    if started:
        audit(conn, admin_id, "catalog_sweep", None, "")
    return {"started": started, "sweeping": catalog.is_sweeping()}


@router.post("/catalog/discover")
def catalog_discover(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Find more company boards with India jobs from Google results (Serper.dev), in the background.
    Each board is read once and kept only if it has a job located in India."""
    key = platform_settings.keys(conn).get("serper_key")
    if not key:
        raise HTTPException(400, "Add the Serper.dev key under Keys & Settings first.")
    started = catalog.discover_in_background(key)
    if started:
        audit(conn, admin_id, "catalog_discover", None, "")
    return {"started": started, **catalog.discovery_status(conn)}


# ------------------------------------------------------------------ job sources: health and API quotas
@router.get("/sources")
def sources_health(_: int = Depends(require_admin), conn=Depends(get_conn)):
    """Requests, jobs, errors and quota skips per job source: today and the last 7 days, plus quota use."""
    from datetime import datetime, timedelta

    today = datetime.now().strftime("%Y-%m-%d")
    week = (datetime.now() - timedelta(days=6)).strftime("%Y-%m-%d")
    month = datetime.now().strftime("%Y-%m-01")
    rows = conn.execute(
        """SELECT source,
                  SUM(CASE WHEN day = :t THEN calls END) AS calls_today, SUM(CASE WHEN day = :t THEN jobs END) AS jobs_today,
                  SUM(CASE WHEN day = :t THEN errors END) AS errors_today,
                  SUM(calls) AS calls_week, SUM(jobs) AS jobs_week, SUM(errors) AS errors_week, SUM(skipped) AS skipped_week,
                  MAX(CASE WHEN jobs > 0 THEN day END) AS last_jobs_day
           FROM source_usage WHERE day >= :w GROUP BY source ORDER BY source""",
        {"t": today, "w": week},
    ).fetchall()
    s = platform_settings.settings(conn)
    quotas = []
    for src, key, period, since in (("jsearch", "jsearch_monthly_limit", "month", month),
                                    ("adzuna", "adzuna_daily_limit", "day", today),
                                    ("dataforseo", "dataforseo_daily_limit", "day", today)):
        limit = int(s.get(key) or 0)
        quotas.append({"source": src, "period": period, "limit": limit, "used": db.source_calls(conn, src, since),
                       "setting": key})
    # source_usage also holds two counters that aren't job sources: "dedupe" (its "jobs" are duplicates removed,
    # shown under coverage) and "serper_discovery" (company discovery: API calls, never jobs). Dedupe is left out;
    # discovery stays for its calls but with jobs_source False, so it isn't counted as a source finding no jobs.
    out = [{**{k: (r[k] or 0) if k not in ("source", "last_jobs_day") else r[k] for k in r.keys()},
            "jobs_source": r["source"] not in NOT_JOB_SOURCES} for r in rows if r["source"] != "dedupe"]
    return {"sources": out, "quotas": quotas, "coverage": _coverage(conn, today, week)}


NOT_JOB_SOURCES = {"dedupe", "serper_discovery"}


def _coverage(conn, today: str, week: str) -> dict:
    """What the shared job pool really holds (measured, never estimated): live jobs per source, new today,
    in India / remote, duplicates removed and agency posts among today's new jobs."""
    from . import trust
    from .sources import INDIA_PLACES
    per = conn.execute(
        """SELECT source, COUNT(*) AS live, SUM(CASE WHEN first_seen >= :t THEN 1 ELSE 0 END) AS new_today
           FROM job_pool WHERE fetched_at >= :w GROUP BY source ORDER BY COUNT(*) DESC""",
        {"t": today, "w": week}).fetchall()
    new_rows = conn.execute("SELECT source, company, location, remote, description FROM job_pool "
                            "WHERE first_seen >= ? LIMIT 20000", (today,)).fetchall()
    agency = sum(1 for r in new_rows if trust.agency_reason(r["company"], r["description"]))
    india = sum(1 for r in new_rows if r["remote"] or INDIA_PLACES.search(r["location"] or ""))
    direct = sum(1 for r in new_rows if r["source"] in trust.COMPANY_BOARDS)
    dup = conn.execute("SELECT COALESCE(SUM(CASE WHEN day = ? THEN jobs END), 0), COALESCE(SUM(jobs), 0) "
                       "FROM source_usage WHERE source = 'dedupe' AND day >= ?", (today, week)).fetchone()
    return {"per_source": [{"source": r["source"], "live_week": int(r["live"] or 0), "new_today": int(r["new_today"] or 0)}
                           for r in per],
            "new_today": len(new_rows), "new_today_india_or_remote": india, "new_today_direct": direct,
            "new_today_agency": agency, "duplicates_today": int(dup[0]), "duplicates_week": int(dup[1])}


# ------------------------------------------------------------------ jobs the admin posts for users
class CuratedIn(BaseModel):
    url: str = Field(default="", max_length=2000)
    title: str = Field(min_length=2, max_length=200)
    company: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=120)
    description: str = Field(min_length=80, max_length=20000)
    posted: str = Field(default="", max_length=40)
    audience: Literal["match", "all"] = "match"


@router.post("/jobs")
def post_job(body: CuratedIn, uid: int = Depends(require_admin), conn=Depends(get_conn)):
    """Post a job found elsewhere (LinkedIn, Naukri, a group...) to users' job lists."""
    import re
    from datetime import datetime

    url = body.url.strip()
    if url and not re.match(r"^https?://", url, re.I):
        raise HTTPException(400, "The link must start with http:// or https://")
    cur = conn.execute(
        """INSERT INTO curated_jobs (title, company, location, url, description, posted, audience, created_at,
                                     created_by) VALUES (?,?,?,?,?,?,?,?,?)""",
        (body.title.strip(), body.company.strip(), body.location.strip(), url, body.description.strip(),
         body.posted.strip(), body.audience, datetime.now().isoformat(timespec="seconds"), uid))
    conn.commit()
    row = conn.execute("SELECT * FROM curated_jobs WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"id": row["id"], **curated.deliver_all(conn, row)}


@router.get("/jobs")
def list_posted_jobs(_: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute(
        """SELECT c.id, c.title, c.company, c.location, c.url, c.audience, c.created_at, c.removed_at,
                  (SELECT COUNT(*) FROM jobs j WHERE j.job_key = 'curated:' || c.id) AS delivered,
                  (SELECT COUNT(*) FROM jobs j WHERE j.job_key = 'curated:' || c.id AND j.applied_at IS NOT NULL) AS applied
           FROM curated_jobs c ORDER BY c.id DESC LIMIT 200""").fetchall()
    return [dict(r) for r in rows]


# ------------------------------------------------------------------ jobs users added, waiting for review
class JobRequestReview(BaseModel):
    approve: bool
    reason: str = Field(default="", max_length=300)        # shown to the user when rejected
    audience: Literal["match", "all"] = "match"


@router.get("/autofill")
def autofill_stats(days: int = 30, _: int = Depends(require_admin), conn=Depends(get_conn)):
    from . import apply
    return apply.fill_stats(conn, max(1, min(days, 365)))


@router.get("/job-requests")
def job_requests(status: Literal["pending", "approved", "rejected"] = "pending",
                 _: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute(
        """SELECT s.id, s.title, s.company, s.location, s.url, s.description, s.posted, s.status, s.reason,
                  s.created_at, s.reviewed_at, s.curated_id, u.email AS user_email, u.name AS user_name,
                  (SELECT COUNT(*) FROM job_submissions o WHERE o.status = 'pending' AND o.id <> s.id
                     AND ((o.url <> '' AND o.url = s.url)
                          OR (LOWER(o.title) = LOWER(s.title) AND LOWER(o.company) = LOWER(s.company)))) AS same_pending
           FROM job_submissions s JOIN users u ON u.id = s.user_id
           WHERE s.status = ? ORDER BY s.id DESC LIMIT 200""", (status,)).fetchall()
    counts = {r["status"]: r["n"] for r in conn.execute(
        "SELECT status, COUNT(*) AS n FROM job_submissions GROUP BY status")}
    return {"items": [dict(r) for r in rows],
            "counts": {k: counts.get(k, 0) for k in ("pending", "approved", "rejected")}}


@router.post("/job-requests/{req_id}")
def review_job_request(req_id: int, body: JobRequestReview, uid: int = Depends(require_admin),
                       conn=Depends(get_conn)):
    """Approve: the job becomes a curated post and reaches every user whose search fits (the one who added it
    already has it). Reject: it stays private to the user, with the reason shown on their copy."""
    from datetime import datetime

    row = conn.execute("SELECT * FROM job_submissions WHERE id = ?", (req_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Request not found")
    if row["status"] != "pending":
        raise HTTPException(409, f"Already {row['status']}.")
    now = datetime.now().isoformat(timespec="seconds")
    if not body.approve:
        conn.execute("UPDATE job_submissions SET status = 'rejected', reason = ?, reviewed_at = ?, reviewed_by = ? "
                     "WHERE id = ?", (body.reason.strip(), now, uid, req_id))
        conn.commit()
        audit(conn, uid, "job_request_reject", row["user_id"], f"{row['title']} at {row['company']}"[:200])
        return {"ok": True, "status": "rejected"}
    if len((row["description"] or "").strip()) < 80:
        raise HTTPException(400, "The description is too short to match it to people's searches. Reject it, or "
                                 "post it yourself under Posted jobs with a fuller description.")
    cur = conn.execute(
        """INSERT INTO curated_jobs (title, company, location, url, description, posted, audience, created_at,
                                     created_by) VALUES (?,?,?,?,?,?,?,?,?)""",
        (row["title"], row["company"], row["location"], row["url"], row["description"], row["posted"],
         body.audience, now, uid))
    curated_id = cur.lastrowid
    conn.execute("UPDATE job_submissions SET status = 'approved', reason = '', curated_id = ?, reviewed_at = ?, "
                 "reviewed_by = ? WHERE id = ?", (curated_id, now, uid, req_id))
    conn.commit()
    post = conn.execute("SELECT * FROM curated_jobs WHERE id = ?", (curated_id,)).fetchone()
    reach = curated.deliver_all(conn, post)
    audit(conn, uid, "job_request_approve", row["user_id"], f"{row['title']} at {row['company']}"[:200])
    return {"ok": True, "status": "approved", **reach}


@router.delete("/jobs/{post_id}")
def remove_posted_job(post_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    if not conn.execute("SELECT 1 FROM curated_jobs WHERE id = ?", (post_id,)).fetchone():
        raise HTTPException(404, "Post not found")
    return {"removed_from_lists": curated.remove(conn, post_id)}


# ------------------------------------------------------------------ errors
@router.get("/errors")
def list_errors(_: int = Depends(require_admin), conn=Depends(get_conn)):
    """Open errors, each with its auto-fix status read from GitHub. Errors whose fix PR was merged are marked
    fixed here, so the admin never has to do it by hand."""
    from . import autofix
    rows, _removed = autofix.with_status(conn, errors.recent(conn))
    return rows


@router.delete("/errors/{fingerprint}")
def resolve_error(fingerprint: str, _: int = Depends(require_admin), conn=Depends(get_conn)):
    if not errors.resolve(conn, fingerprint):
        raise HTTPException(404, "Not found")
    return {"ok": True}


@router.post("/errors/{fingerprint}/autofix")
def send_error_to_autofix(fingerprint: str, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Open the auto-fix GitHub issue for this error now (also for errors over the daily limit or seen before
    auto-fix was on). 503 = not set up / GitHub refused: the admin reads what to do."""
    import requests
    from . import autofix
    try:
        url = autofix.open_now(conn, fingerprint)
    except autofix.AutofixError as e:
        raise HTTPException(503, str(e)) from e
    except requests.RequestException as e:
        raise HTTPException(503, "Could not reach GitHub. Try again in a minute.") from e
    audit(conn, admin_id, "autofix_issue", None, f"{fingerprint} -> {url}")
    return {"ok": True, "issue_url": url}


@router.delete("/errors")
def resolve_all_errors(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {"ok": True, "cleared": errors.resolve_all(conn)}


# ------------------------------------------------------------------ payments (coin packs)
@router.get("/payments")
def list_payments(status: str = "", q: str = "", pack: str = "", days: int = 0,
                  _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Latest payments (filterable by status, query, pack, and day window)."""
    month = datetime.now().strftime("%Y-%m-01")
    clauses, args = ["1 = 1"], []
    if status in ("paid", "created", "refunded", "partially_refunded"):
        clauses.append("p.status = ?")
        args.append(status)
    if pack.strip():
        clauses.append("p.item = ?")
        args.append(pack.strip())
    if days > 0:
        since = (datetime.now() - timedelta(days=min(365, days) - 1)).strftime("%Y-%m-%d")
        clauses.append("COALESCE(p.paid_at, p.created_at) >= ?")
        args.append(since)
    if q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(u.email ILIKE ? OR p.order_id ILIKE ? OR COALESCE(p.payment_id, '') ILIKE ? OR COALESCE(p.item, '') ILIKE ?)")
        args.extend([like, like, like, like])
    where = "WHERE " + " AND ".join(clauses)
    rows = conn.execute(
        f"""SELECT p.order_id, p.payment_id, p.amount_paise, p.coins, p.status, p.created_at, p.paid_at, p.item,
                   u.email, p.user_id, p.refunded_paise, p.refunded_at
            FROM payments p LEFT JOIN users u ON u.id = p.user_id {where}
            ORDER BY COALESCE(p.paid_at, p.created_at) DESC LIMIT 200""", args).fetchall()
    total = conn.execute("SELECT COALESCE(SUM(amount_paise), 0) FROM payments WHERE status IN ('paid', "
                         "'partially_refunded') AND paid_at >= ?", (month,)).fetchone()[0]
    payers = conn.execute("SELECT COUNT(DISTINCT user_id) FROM payments WHERE status IN ('paid', "
                          "'partially_refunded')").fetchone()[0]
    return {"payments": [dict(r) for r in rows], "revenue_month_paise": total, "paying_users": payers}


@router.post("/payments/{order_id}/refunded")
def mark_refunded(order_id: str, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Record a full refund made in the Razorpay dashboard (if the webhook didn't arrive): takes back that
    order's unused coins."""
    from . import billing
    row = conn.execute("SELECT user_id, status FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Payment not found")
    if row["status"] not in ("paid", "partially_refunded"):
        raise HTTPException(400, f"This payment is {row['status']}, not paid.")
    billing._refund(conn, order_id, full=True)
    audit(conn, admin_id, "refund_recorded", row["user_id"], order_id)
    return {"ok": True}


class ActAsUser(BaseModel):
    on: bool


@router.post("/act-as-user")
def act_as_user(body: ActAsUser, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Open the user app as my home instead of the Admin panel, to see what users get. Coins are charged either
    way (admins pay like users, account.Context.coin_free). The Admin page stays open; switch back any time."""
    db.update_user(conn, admin_id, act_as_user=1 if body.on else 0)
    audit(conn, admin_id, "act_as_user", admin_id, "on" if body.on else "off")
    coins.ensure_signup(conn, admin_id)
    return {"act_as_user": body.on, "coins": coins.balance(conn, admin_id)}


class GrantCoins(BaseModel):
    coins: int = Field(ge=-100_000, le=100_000)
    note: str = Field(default="", max_length=200)


@router.post("/users/{user_id}/coins")
def grant_coins(user_id: int, body: GrantCoins, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Give (+coins) or deduct (-coins) coins on a user account."""
    if not db.user_by_id(conn, user_id):
        raise HTTPException(404, "User not found")
    if body.coins == 0:
        raise HTTPException(400, "Enter a non-zero number of sparks.")
    note = body.note.strip()
    if body.coins > 0:
        coins.grant(conn, user_id, body.coins, "admin", note=note or coins.LABELS["admin"])
        audit(conn, admin_id, "grant_coins", user_id, f"+{coins.unit(body.coins)} {note}".strip()[:200])
    else:
        try:
            coins.deduct(conn, user_id, -body.coins, note=note or "Adjusted by ApplyAlter")
        except coins.CoinError as e:
            raise HTTPException(400, str(e)) from e
        audit(conn, admin_id, "deduct_coins", user_id, f"{coins.unit(body.coins)} {note}".strip()[:200])
    return {"ok": True, "balance": coins.balance(conn, user_id)}


class BulkUsers(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    action: Literal["grant_coins", "disable", "enable", "verify", "resend_verification", "reset_password", "delete"]
    coins: int = Field(default=0, ge=0, le=100_000)
    note: str = Field(default="", max_length=200)
    confirm: str = Field(default="", max_length=20)


@router.post("/users/bulk")
def bulk_users(body: BulkUsers, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """One admin action for many users at once. Same rules as the one-user endpoints; rows that don't fit
    (admins for disable/delete, your own account, already-confirmed emails, ...) are skipped with a reason
    instead of failing the whole batch. Delete needs confirm="DELETE"."""
    if body.action == "grant_coins" and body.coins <= 0:
        raise HTTPException(400, "Enter how many sparks to give.")
    if body.action == "delete" and body.confirm.strip() != "DELETE":
        raise HTTPException(400, 'Type DELETE to confirm.')

    note = body.note.strip()
    done: list[int] = []
    skipped: list[dict] = []
    for uid in dict.fromkeys(body.ids):  # unique, order kept
        u = db.user_by_id(conn, uid)
        if not u:
            skipped.append({"id": uid, "reason": "User not found"})
            continue
        protected = u["role"] == "admin" or uid == admin_id
        a = body.action
        if a in ("disable", "delete") and protected:
            skipped.append({"id": uid, "reason": "Admins and your own account are skipped"})
            continue
        if a == "disable" and u["disabled"] or a == "enable" and not u["disabled"]:
            skipped.append({"id": uid, "reason": "Already " + ("disabled" if u["disabled"] else "enabled")})
            continue
        if a in ("verify", "resend_verification") and u["email_verified"]:
            skipped.append({"id": uid, "reason": "Email already confirmed"})
            continue
        if a == "reset_password" and u["disabled"]:
            skipped.append({"id": uid, "reason": "Account is disabled"})
            continue

        if a == "grant_coins":
            coins.grant(conn, uid, body.coins, "admin", note=note or coins.LABELS["admin"])
            audit(conn, admin_id, "grant_coins", uid, f"+{coins.unit(body.coins)} {note}".strip()[:200])
        elif a in ("disable", "enable"):
            off = a == "disable"
            fields: dict = {"disabled": int(off)}
            if off:
                fields["session_epoch"] = (u["session_epoch"] or 0) + 1  # log them out everywhere
            db.update_user(conn, uid, **fields)
            audit(conn, admin_id, a, uid)
        elif a == "verify":
            db.update_user(conn, uid, email_verified=1)
            audit(conn, admin_id, "verify_email", uid)
        elif a == "resend_verification":
            account.send_verification(conn, uid)
            audit(conn, admin_id, "resend_verification", uid)
        elif a == "reset_password":
            account.request_password_reset(conn, u["email"])
            audit(conn, admin_id, "send_password_reset", uid)
        elif a == "delete":
            audit(conn, admin_id, "delete_user", uid, u["email"])
            db.delete_user(conn, uid)
        done.append(uid)

    out: dict = {"done": len(done), "skipped": skipped}
    if body.action in ("resend_verification", "reset_password"):
        out["email_configured"] = mailer.auth_configured()
    return out


# ------------------------------------------------------------------ revenue
def _month_bounds(month: str) -> tuple[str, str]:
    """Return [start_iso, next_month_iso) for `YYYY-MM` or the current month."""
    clean = (month or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}", clean):
        y, m = int(clean[:4]), int(clean[5:7])
        if 1 <= m <= 12:
            ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
            return f"{y:04d}-{m:02d}-01", f"{ny:04d}-{nm:02d}-01"
    cur = datetime.now()
    ny, nm = (cur.year + 1, 1) if cur.month == 12 else (cur.year, cur.month + 1)
    return cur.strftime("%Y-%m-01"), f"{ny:04d}-{nm:02d}-01"


@router.get("/revenue")
def revenue(days: int = 30, month: str = "", _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Money in vs. money out for the chosen month + daily trend over `days` (7..90)."""
    days = max(7, min(90, days))
    m_start, m_end = _month_bounds(month)
    now = _now()

    def one(q, *a):
        return conn.execute(q, a).fetchone()[0] or 0

    # Sales = every payment taken this month, refunded later or not; Refunds = money given back this month (the
    # amount actually refunded, in the month it happened). So Sales - Refunds - fees - AI - expenses = Profit, and a
    # refund never rewrites an earlier month. (Before, sales left refunded orders out but the refunds row was
    # shown too, partial refunds counted in full, and refunds landed in the month of purchase.)
    paid_month = one("SELECT SUM(amount_paise) FROM payments WHERE status IN ('paid', 'partially_refunded', "
                     "'refunded') AND paid_at >= ? AND paid_at < ?", m_start, m_end) / 100
    refunded_month = one("SELECT SUM(refunded_paise) FROM payments WHERE refunded_at >= ? AND refunded_at < ?",
                         m_start, m_end) / 100
    fees = round(paid_month * RAZORPAY_FEE, 2)  # charged on every payment taken; Razorpay keeps it on refunds
    ai_usd = one("SELECT SUM(cost_usd) FROM usage WHERE billing = 'platform' "
                 "AND created_at >= ? AND created_at < ?", m_start, m_end)
    ai_inr = round(ai_usd * USD_TO_INR, 2)
    other_inr = one("SELECT SUM(amount_paise) FROM expenses WHERE spent_on >= ? AND spent_on < ?",
                    m_start, m_end) / 100
    by_item = [dict(r) for r in conn.execute(
        "SELECT COALESCE(item, 'month') AS item, COUNT(*) AS sold, SUM(amount_paise) / 100.0 AS revenue "
        "FROM payments WHERE status IN ('paid', 'partially_refunded', 'refunded') AND paid_at >= ? AND paid_at < ? "
        "GROUP BY COALESCE(item, 'month') ORDER BY revenue DESC", (m_start, m_end))]
    packs = coins.config(conn)["packs"]
    for r in by_item:
        pack = packs.get(r["item"])
        r["kind"] = "coins"
        r["name"] = (f"{pack.name} ({coins.unit(pack.coins)})" if pack
                     else "Custom amount" if r["item"] == "custom" else str(r["item"]))
    users_total = one("SELECT COUNT(*) FROM users WHERE role != 'admin'")
    paying_ever = one("SELECT COUNT(DISTINCT user_id) FROM payments WHERE status IN ('paid', 'partially_refunded')")
    renewing = one("SELECT COUNT(*) FROM (SELECT user_id FROM payments WHERE status IN ('paid', "
                   "'partially_refunded') GROUP BY user_id HAVING COUNT(*) >= 2) AS t")
    payers_month = one("SELECT COUNT(DISTINCT user_id) FROM payments WHERE status IN ('paid', 'partially_refunded') "
                       "AND paid_at >= ? AND paid_at < ?", m_start, m_end)
    # same statuses as payers_month, so "new" can never be more than "paying this month"
    new_payers_month = one("SELECT COUNT(*) FROM (SELECT user_id, MIN(paid_at) AS first FROM payments WHERE status "
                           f"IN {PAID_STATUSES} AND user_id IS NOT NULL GROUP BY user_id) AS t "
                           "WHERE first >= ? AND first < ?", m_start, m_end)
    # bought and not used yet: only purchased lots (free signup / daily / admin sparks aren't money owed)
    coins_out = one("SELECT SUM(remaining) FROM coin_lots WHERE source = 'purchase' AND remaining > 0 "
                    "AND expires_at > ?", now)
    coins_spent_month = one("SELECT -SUM(delta) FROM coin_ledger WHERE delta < 0 AND refunded = 0 AND kind NOT IN "
                            "('revoked', 'admin_deduct') AND created_at >= ? AND created_at < ?", m_start, m_end)
    start = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
    rev = dict(conn.execute("SELECT substr(paid_at, 1, 10), SUM(amount_paise) / 100.0 FROM payments WHERE status IN "
                            "('paid', 'partially_refunded') AND paid_at >= ? GROUP BY 1", (start,)).fetchall())
    cost = dict(conn.execute("SELECT substr(created_at, 1, 10), SUM(cost_usd) FROM usage WHERE billing = 'platform' "
                             "AND created_at >= ? GROUP BY 1", (start,)).fetchall())
    signups = dict(conn.execute("SELECT substr(created_at, 1, 10), COUNT(*) FROM users WHERE created_at >= ? "
                                "AND role != 'admin' GROUP BY 1", (start,)).fetchall())
    series = []
    for i in range(days):
        d = (datetime.now() - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d")
        series.append({"day": d, "revenue": round(rev.get(d, 0) or 0, 2),
                       "ai_cost": round((cost.get(d, 0) or 0) * USD_TO_INR, 2), "signups": signups.get(d, 0)})
    return {
        "month": {"sales": round(paid_month, 2), "refunds": round(refunded_month, 2), "razorpay_fees": fees,
                  "ai_cost": ai_inr, "expenses": round(other_inr, 2),
                  "profit": round(paid_month - refunded_month - fees - ai_inr - other_inr, 2), "payers": payers_month,
                  "new_payers": new_payers_month,
                  "arpu": round(paid_month / payers_month, 2) if payers_month else 0},
        "by_item": by_item,
        "coins_outstanding": int(coins_out),
        "coins_spent_month": int(coins_spent_month),
        "users": users_total,
        "paying_ever": paying_ever,
        "conversion_pct": round(100 * paying_ever / users_total, 1) if users_total else 0,
        "renewal_pct": round(100 * renewing / paying_ever, 1) if paying_ever else 0,
        "usd_to_inr": USD_TO_INR,
        "series": series,
        "note": "Sales include GST if your prices do. Other costs (domain, email, marketing...) count once you add "
                "them under Expenses.",
    }


# ------------------------------------------------------------------ expenses
# Costs outside the app (domain, email, marketing, tools...), entered by hand; Revenue subtracts them from profit.
# The category is free text (the admin types it; the page suggests ones used before).


class ExpenseAdd(BaseModel):
    spent_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    category: str = Field(min_length=1, max_length=60)
    note: str = Field(default="", max_length=200)
    amount: float = Field(gt=0, le=10_000_000)  # rupees


@router.get("/expenses")
def expenses_list(month: str | None = None, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """One month's expenses (YYYY-MM, default this month), newest first, with the total and the total per category."""
    month = month or datetime.now().strftime("%Y-%m")
    try:
        datetime.strptime(month, "%Y-%m")
    except ValueError as e:
        raise HTTPException(400, "month must look like 2026-12") from e
    rows = conn.execute(
        "SELECT id, spent_on, category, note, amount_paise, created_at FROM expenses WHERE spent_on LIKE ? "
        "ORDER BY spent_on DESC, id DESC", (f"{month}-%",)).fetchall()
    items = [{"id": r["id"], "spent_on": r["spent_on"], "category": r["category"], "note": r["note"],
              "amount": r["amount_paise"] / 100, "created_at": r["created_at"]} for r in rows]
    by_category: dict[str, float] = {}
    for e in items:
        by_category[e["category"]] = round(by_category.get(e["category"], 0) + e["amount"], 2)
    used = [r[0] for r in conn.execute(
        "SELECT category FROM expenses GROUP BY category ORDER BY COUNT(*) DESC, category LIMIT 30").fetchall()]
    return {"month": month, "expenses": items, "total": round(sum(e["amount"] for e in items), 2),
            "by_category": by_category, "categories": used}


@router.post("/expenses")
def expenses_add(body: ExpenseAdd, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        datetime.strptime(body.spent_on, "%Y-%m-%d")
    except ValueError as e:
        raise HTTPException(400, "Not a real date") from e
    paise = round(body.amount * 100)
    category = " ".join(body.category.split())
    if not category:
        raise HTTPException(422, "Enter a category")
    row = conn.execute(
        "INSERT INTO expenses (spent_on, category, note, amount_paise, created_by, created_at) "
        "VALUES (?,?,?,?,?,?) RETURNING id",
        (body.spent_on, category, body.note.strip(), paise, admin_id, _now()),
    ).fetchone()
    conn.commit()
    audit(conn, admin_id, "expense_add", None, f"{body.spent_on} {category} Rs {paise / 100:g} {body.note.strip()}"[:200])
    return {"id": row["id"], "spent_on": body.spent_on, "category": category, "note": body.note.strip(),
            "amount": paise / 100}


@router.delete("/expenses/{expense_id}")
def expenses_delete(expense_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    row = conn.execute("SELECT spent_on, category, amount_paise FROM expenses WHERE id = ?", (expense_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Expense not found")
    conn.execute("DELETE FROM expenses WHERE id = ?", (expense_id,))
    conn.commit()
    audit(conn, admin_id, "expense_delete", None, f"{row['spent_on']} {row['category']} Rs {row['amount_paise'] / 100:g}")
    return {"ok": True}


# ------------------------------------------------------------------ coin prices
def _coin_config(conn) -> dict:
    cfg = coins.config(conn)
    return {
        "rates": [{"kind": k, "label": coins.LABELS[k], "coins": v, "default": coins.DEFAULT_RATES[k]}
                  for k, v in cfg["rates"].items()],
        "packs": [{"code": p.code, "name": p.name, "price_inr": p.price_inr, "coins": p.coins,
                   "default_price_inr": coins.DEFAULT_PACKS[p.code].price_inr,
                   "default_coins": coins.DEFAULT_PACKS[p.code].coins} for p in cfg["packs"].values()],
        "signup_coins": cfg["signup_coins"], "signup_days": cfg["signup_days"],
        "purchase_days": cfg["purchase_days"],
        **{k: cfg[k] for k in coins.EXTRA_DEFAULTS},
        "defaults": {"signup_coins": coins.DEFAULT_SIGNUP_COINS, "signup_days": coins.DEFAULT_SIGNUP_DAYS,
                     "purchase_days": coins.DEFAULT_PURCHASE_DAYS, **coins.EXTRA_DEFAULTS},
        "economics": coins.economics(conn, factor=claude_bill.factor(conn)),
    }


@router.get("/coins")
def get_coin_config(_: int = Depends(require_admin), conn=Depends(get_conn)):
    """Coin price of every AI action, the packs, free coins, validity, and real AI cost vs. price per action."""
    return _coin_config(conn)


@router.put("/coins")
def put_coin_config(patch: dict, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        coins.save_config(conn, patch)
    except coins.CoinError as e:
        raise HTTPException(400, str(e)) from e
    audit(conn, admin_id, "coins", None, json.dumps(patch)[:500])
    return _coin_config(conn)


# ------------------------------------------------------------------ audit log
@router.get("/audit")
def audit_log(limit: int = 100, _: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute("SELECT * FROM admin_audit ORDER BY id DESC LIMIT ?", (max(1, min(500, limit)),))
    return [dict(r) for r in rows]


# ------------------------------------------------------------------ announcements
ANNOUNCE_KEY = "announcement"


class Announcement(BaseModel):
    text: str = Field(min_length=3, max_length=300)
    link: str = Field(default="", max_length=500)
    days: int = Field(default=7, ge=1, le=60)
    banner: bool = True
    email: bool = False
    subject: str = Field(default="", max_length=150)
    audience: Literal["all", "free", "paid"] = "all"


def _recipients(conn, audience: str) -> list[tuple[int, str, str]]:
    """Verified, active users who keep emails on (Settings -> Daily search -> email), in the audience."""
    extra = {"free": f"AND NOT {_PAID}", "paid": f"AND {_PAID}"}.get(audience, "")
    out = []
    for r in conn.execute(f"""SELECT u.id, u.email, u.name, s.config_json FROM users u JOIN user_settings s ON s.user_id = u.id
                              WHERE u.disabled = 0 AND u.email_verified = 1 {extra}"""):
        try:
            on = json.loads(r["config_json"] or "{}").get("schedule", {}).get("email_digest", True)
        except ValueError:
            on = True
        if on:
            out.append((r["id"], r["email"], r["name"]))
    return out


@router.post("/announce")
def announce(body: Announcement, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """A banner in the app for N days, and/or an email to users (in the background)."""
    import re
    import threading

    link = body.link.strip()
    if link and not re.match(r"^(https?://|/)", link):
        raise HTTPException(400, "The link must start with https:// or /")
    if not (body.banner or body.email):
        raise HTTPException(400, "Choose a banner, an email, or both.")
    if body.banner:
        until = (datetime.now() + timedelta(days=body.days)).isoformat(timespec="seconds")
        db.set_setting(conn, ANNOUNCE_KEY, {"text": body.text.strip(), "link": link, "until": until,
                                            "audience": body.audience, "created_at": _now()})
    to = _recipients(conn, body.audience) if body.email else []
    if to:
        subject = " ".join((body.subject.strip() or body.text.strip()[:80]).split())  # one line: it's a header
        full = link if link.startswith("http") else (mailer.app_url() + link if link else "")

        def send_all():
            clean_text = body.text.strip()
            for uid, email, name in to:
                try:
                    blocks: list[dict] = [
                        {"type": "p", "text": f"Hi {name},"},
                        *mailer.email_templates.blocks_from_text(clean_text, None),
                    ]
                    if full:
                        blocks.append({"type": "button", "label": "Open ApplyAlter →", "url": full, "fallback": False})
                    blocks.append(
                        {"type": "muted", "text": "You get this because emails are enabled in Settings → Daily search."}
                    )
                    template = {"headline": subject, "blocks": blocks}
                    mailer.send_general_email(email, subject, f"Hi {name},\n\n{clean_text}\n\n{full}\n\n"
                                                "You get this because emails are on in Settings -> Daily search.\n",
                                              kind="announcement", unsubscribe_user=uid,
                                              button=("Open ApplyAlter", full) if full else None,
                                              template=template)
                except Exception as e:  # noqa: BLE001
                    errors.record("admin", "announcement email", e)

        threading.Thread(target=send_all, daemon=True, name="announce").start()
    audit(conn, admin_id, "announce", None,
          f"{body.audience} banner={body.banner} email={len(to)}: {body.text.strip()[:200]}")
    return {"ok": True, "banner": body.banner, "emails": len(to), "email_configured": mailer.general_configured()}


@router.delete("/announce")
def clear_announcement(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    db.set_setting(conn, ANNOUNCE_KEY, None)
    audit(conn, admin_id, "announce_removed")
    return {"ok": True}


def current_announcement(conn, plan_code: str) -> dict | None:
    a = db.get_setting(conn, ANNOUNCE_KEY)
    if not a or a.get("until", "") <= _now():
        return None
    aud = a.get("audience", "all")
    if (aud == "free" and plan_code != "free") or (aud == "paid" and plan_code == "free"):
        return None
    return {"text": a["text"], "link": a.get("link") or "", "until": a["until"], "created_at": a.get("created_at")}


# ------------------------------------------------------------------ contact messages (Admin -> Contact)
class ContactMessagePatch(BaseModel):
    status: str | None = Field(default=None, pattern="^(new|replied|archived)$")
    admin_note: str | None = Field(default=None, max_length=1000)


@router.get("/contact-messages")
def get_contact_messages(
    status: str = "",
    limit: int = 100,
    _: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    items, counts = db.list_contact_messages(conn, status=status, limit=limit)
    return {"items": items, "counts": counts}


@router.patch("/contact-messages/{msg_id}")
def patch_contact_message(
    msg_id: int,
    body: ContactMessagePatch,
    admin_id: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    if body.status is None and body.admin_note is None:
        raise HTTPException(400, "Nothing to update")
    updated = db.update_contact_message(conn, msg_id, status=body.status, admin_note=body.admin_note)
    if not updated:
        raise HTTPException(404, "Contact message not found")
    audit(conn, admin_id, "contact_message_update", None, f"msg#{msg_id}: {json.dumps(body.model_dump(exclude_none=True))}"[:300])
    return updated


@router.delete("/contact-messages/{msg_id}")
def remove_contact_message(
    msg_id: int,
    admin_id: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    if not db.delete_contact_message(conn, msg_id):
        raise HTTPException(404, "Contact message not found")
    audit(conn, admin_id, "contact_message_delete", None, f"msg#{msg_id}")
    return {"ok": True}
