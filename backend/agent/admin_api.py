"""Admin API: platform keys and settings, users, usage. Every route requires an admin."""
from __future__ import annotations

import os
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import threading

from . import curated, db, errors, mailer, platform_settings, scheduler
from .deps import get_conn, require_admin
from .llm import LLMError
from .platform_settings import SettingsError

router = APIRouter(prefix="/api/admin", tags=["admin"])


# ------------------------------------------------------------------ overview
@router.get("/overview")
def overview(_: int = Depends(require_admin), conn=Depends(get_conn)):
    today, month = db.today(), db.month_start()

    def one(q, *args):
        return conn.execute(q, args).fetchone()[0]

    daily = conn.execute(
        """SELECT substr(created_at, 1, 10) AS day, ROUND(SUM(cost_usd), 4) AS cost_usd,
                  SUM(kind = 'run') AS runs, SUM(kind NOT IN ('run', 'people')) AS kits
           FROM usage WHERE billing = 'platform' AND created_at >= date('now', 'localtime', '-29 days')
           GROUP BY day ORDER BY day""",
    ).fetchall()
    return {
        "users": one("SELECT COUNT(*) FROM users"),
        "disabled_users": one("SELECT COUNT(*) FROM users WHERE disabled = 1"),
        "active_today": one("SELECT COUNT(DISTINCT user_id) FROM usage WHERE created_at >= ?", today),
        "runs_today": one("SELECT COUNT(*) FROM usage WHERE kind = 'run' AND created_at >= ?", today),
        # Runs that actually used AI (billing 'none' = the run fetched and filtered for free).
        "ai_runs_today": one(
            "SELECT COUNT(*) FROM usage WHERE kind = 'run' AND billing != 'none' AND created_at >= ?", today),
        # Every AI document: application kits, tailored resumes, cover letters, mails.
        "kits_today": one("SELECT COUNT(*) FROM usage WHERE kind NOT IN ('run', 'people') AND created_at >= ?", today),
        "platform_cost_today": round(one(
            "SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE billing = 'platform' AND created_at >= ?", today), 4),
        "platform_cost_month": round(one(
            "SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE billing = 'platform' AND created_at >= ?", month), 4),
        "pooled_jobs": one("SELECT COUNT(*) FROM job_pool"),
        "unverified_users": one("SELECT COUNT(*) FROM users WHERE email_verified = 0"),
        "email_configured": mailer.is_configured(),
        "auto_run": scheduler.status(conn),
        "daily": [dict(r) for r in daily],
        "setup_warnings": setup_warnings(conn),
    }


def setup_warnings(conn) -> list[str]:
    """Things that make a public, paid site unsafe or unapprovable. Shown at the top of the Admin page."""
    s = platform_settings.settings(conn)
    keys = platform_settings.keys(conn)
    public = mailer.is_public_deployment()
    out = []
    has_platform_ai = bool(keys.get("anthropic_key") or keys.get("gemini_key"))
    if public and not mailer.is_configured():
        out.append("Email (SMTP) is not set up. New users can't verify their email, so they get no included AI, "
                   "and nobody can reset a password. Set SMTP_* in backend/.env.")
    if public and not s["require_email_verification"] and has_platform_ai:
        out.append("Email verification is off: anyone can sign up many accounts and spend your platform AI key.")
    if has_platform_ai and not int(s.get("platform_daily_budget_usd") or 0):
        out.append("No daily AI budget for the whole site. Set one under Platform settings, and a spend limit "
                   "in your AI provider's console.")
    if s["billing_enabled"]:
        if not os.getenv("RAZORPAY_WEBHOOK_SECRET"):
            out.append("Payments are on but RAZORPAY_WEBHOOK_SECRET is not set: a user who closes the tab right "
                       "after paying won't get Pro.")
        missing = [label for key, label in (("operator_name", "business name"), ("contact_email", "contact email"),
                                             ("operator_address", "address"), ("operator_phone", "phone"))
                   if not str(s.get(key) or "").strip()]
        if missing:
            out.append("Payments are on but the Contact page is missing your " + ", ".join(missing)
                       + ". Razorpay requires these details.")
    return out


# ------------------------------------------------------------------ users
@router.get("/users")
def list_users(_: int = Depends(require_admin), conn=Depends(get_conn)):
    today, month = db.today(), db.month_start()
    rows = conn.execute(
        """SELECT u.id, u.email, u.name, u.role, u.disabled, u.run_limit, u.kit_limit, u.created_at,
             u.email_verified, u.last_seen_at,
             (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id) AS jobs,
             (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.kind = 'run' AND g.created_at >= ?) AS runs_today,
             (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.kind NOT IN ('run', 'people') AND g.created_at >= ?) AS kits_today,
             (SELECT COALESCE(SUM(cost_usd), 0) FROM usage g
                WHERE g.user_id = u.id AND g.billing = 'platform' AND g.created_at >= ?) AS platform_cost_month,
             (SELECT MAX(created_at) FROM usage g WHERE g.user_id = u.id) AS last_active,
             (s.anthropic_key IS NOT NULL OR s.gemini_key IS NOT NULL) AS has_own_ai_key
           FROM users u LEFT JOIN user_settings s ON s.user_id = u.id ORDER BY u.id""",
        (today, today, month),
    ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["disabled"] = bool(d["disabled"])
        d["has_own_ai_key"] = bool(d["has_own_ai_key"])
        d["email_verified"] = bool(d["email_verified"])
        d["platform_cost_month"] = round(d["platform_cost_month"], 4)
        out.append(d)
    return out


class UserPatch(BaseModel):
    role: Literal["admin", "user"] | None = None
    disabled: bool | None = None
    run_limit: int | None = Field(default=None, ge=0, le=100)
    kit_limit: int | None = Field(default=None, ge=0, le=100)
    reset_run_limit: bool = False   # back to the platform default
    reset_kit_limit: bool = False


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
    if body.run_limit is not None or body.reset_run_limit:
        fields["run_limit"] = None if body.reset_run_limit else body.run_limit
    if body.kit_limit is not None or body.reset_kit_limit:
        fields["kit_limit"] = None if body.reset_kit_limit else body.kit_limit
    db.update_user(conn, user_id, **fields)
    return next(u for u in list_users(admin_id, conn) if u["id"] == user_id)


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
def put_settings(patch: dict, _: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        return platform_settings.save_settings(conn, patch)
    except SettingsError as e:
        raise HTTPException(400, str(e)) from e


class PlatformKeys(BaseModel):
    anthropic_key: str | None = Field(default=None, max_length=300)
    gemini_key: str | None = Field(default=None, max_length=300)
    adzuna_app_id: str | None = Field(default=None, max_length=100)
    adzuna_app_key: str | None = Field(default=None, max_length=100)
    jooble_key: str | None = Field(default=None, max_length=200)
    jsearch_key: str | None = Field(default=None, max_length=200)
    serper_key: str | None = Field(default=None, max_length=200)
    razorpay_key_id: str | None = Field(default=None, max_length=100)
    razorpay_key_secret: str | None = Field(default=None, max_length=200)


@router.get("/keys")
def get_platform_keys(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return platform_settings.key_status(conn)


@router.put("/keys")
def put_platform_keys(body: PlatformKeys, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Only fields that are sent are changed. Empty string removes a key. AI keys are verified first."""
    from . import api  # late import: tests replace api.verify_api_key

    sent = body.model_dump(exclude_none=True)
    if "razorpay_key_id" in sent and sent["razorpay_key_id"].strip() and not sent["razorpay_key_id"].strip().startswith("rzp_"):
        raise HTTPException(400, "A Razorpay Key ID starts with rzp_live_ or rzp_test_.")
    if "adzuna_app_id" in sent or "adzuna_app_key" in sent:
        if bool(sent.get("adzuna_app_id", "").strip()) != bool(sent.get("adzuna_app_key", "").strip()):
            raise HTTPException(400, "Enter both the Adzuna App ID and App Key.")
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
    return platform_settings.key_status(conn)


# ------------------------------------------------------------------ fake-hiring reports
@router.get("/reports")
def reports(_: int = Depends(require_admin), conn=Depends(get_conn)):
    """Jobs users flagged as fake hiring, most reported first (latest 200)."""
    rows = conn.execute(
        """SELECT r.job_key,
                  SUM(r.reason = 'scam') AS scam, SUM(r.reason = 'not_hiring') AS not_hiring,
                  SUM(r.reason = 'closed') AS closed, MAX(r.created_at) AS last_at,
                  (SELECT title FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS title,
                  (SELECT company FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS company,
                  (SELECT url FROM jobs j WHERE j.job_key = r.job_key LIMIT 1) AS url
           FROM job_reports r GROUP BY r.job_key
           ORDER BY COUNT(*) DESC, last_at DESC LIMIT 200""",
    ).fetchall()
    return [dict(r) for r in rows]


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
                                    ("adzuna", "adzuna_daily_limit", "day", today)):
        limit = int(s.get(key) or 0)
        quotas.append({"source": src, "period": period, "limit": limit, "used": db.source_calls(conn, src, since),
                       "setting": key})
    return {"sources": [{k: (r[k] or 0) if k not in ("source", "last_jobs_day") else r[k] for k in r.keys()}
                        for r in rows], "quotas": quotas}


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


@router.delete("/jobs/{post_id}")
def remove_posted_job(post_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    if not conn.execute("SELECT 1 FROM curated_jobs WHERE id = ?", (post_id,)).fetchone():
        raise HTTPException(404, "Post not found")
    return {"removed_from_lists": curated.remove(conn, post_id)}


# ------------------------------------------------------------------ errors
@router.get("/errors")
def list_errors(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return errors.recent(conn)


@router.delete("/errors/{fingerprint}")
def resolve_error(fingerprint: str, _: int = Depends(require_admin), conn=Depends(get_conn)):
    if not errors.resolve(conn, fingerprint):
        raise HTTPException(404, "Not found")
    return {"ok": True}


# ------------------------------------------------------------------ payments (Pro pass)
@router.get("/payments")
def list_payments(_: int = Depends(require_admin), conn=Depends(get_conn)):
    from datetime import datetime
    month = datetime.now().strftime("%Y-%m-01")
    rows = conn.execute(
        """SELECT p.order_id, p.payment_id, p.amount_paise, p.days, p.status, p.created_at, p.paid_at, u.email
           FROM payments p JOIN users u ON u.id = p.user_id WHERE p.status = 'paid'
           ORDER BY p.paid_at DESC LIMIT 100""").fetchall()
    total = conn.execute("SELECT COALESCE(SUM(amount_paise), 0) FROM payments WHERE status = 'paid' AND paid_at >= ?",
                         (month,)).fetchone()[0]
    active = conn.execute("SELECT COUNT(*) FROM users WHERE pro_until > ?",
                          (datetime.now().isoformat(timespec="seconds"),)).fetchone()[0]
    return {"payments": [dict(r) for r in rows], "revenue_month_paise": total, "active_pro": active}


class GrantPro(BaseModel):
    days: int = Field(ge=1, le=365)


@router.post("/users/{user_id}/pro")
def grant_pro(user_id: int, body: GrantPro, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Give Pro without payment (beta testers, support goodwill)."""
    from . import billing
    if not db.user_by_id(conn, user_id):
        raise HTTPException(404, "User not found")
    return {"pro_until": billing.extend_pro(conn, user_id, body.days).isoformat(timespec="seconds")}
