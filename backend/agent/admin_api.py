"""Admin API: platform keys and settings, users, usage. Every route requires an admin."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import threading

from . import db, mailer, platform_settings, scheduler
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
                  SUM(kind = 'run') AS runs, SUM(kind = 'kit') AS kits
           FROM usage WHERE billing = 'platform' AND created_at >= date('now', 'localtime', '-29 days')
           GROUP BY day ORDER BY day""",
    ).fetchall()
    return {
        "users": one("SELECT COUNT(*) FROM users"),
        "disabled_users": one("SELECT COUNT(*) FROM users WHERE disabled = 1"),
        "active_today": one("SELECT COUNT(DISTINCT user_id) FROM usage WHERE created_at >= ?", today),
        "runs_today": one("SELECT COUNT(*) FROM usage WHERE kind = 'run' AND created_at >= ?", today),
        "kits_today": one("SELECT COUNT(*) FROM usage WHERE kind = 'kit' AND created_at >= ?", today),
        "platform_cost_today": round(one(
            "SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE billing = 'platform' AND created_at >= ?", today), 4),
        "platform_cost_month": round(one(
            "SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE billing = 'platform' AND created_at >= ?", month), 4),
        "pooled_jobs": one("SELECT COUNT(*) FROM job_pool"),
        "unverified_users": one("SELECT COUNT(*) FROM users WHERE email_verified = 0"),
        "email_configured": mailer.is_configured(),
        "auto_run": scheduler.status(conn),
        "daily": [dict(r) for r in daily],
    }


# ------------------------------------------------------------------ users
@router.get("/users")
def list_users(_: int = Depends(require_admin), conn=Depends(get_conn)):
    today, month = db.today(), db.month_start()
    rows = conn.execute(
        """SELECT u.id, u.email, u.name, u.role, u.disabled, u.run_limit, u.kit_limit, u.created_at,
             u.email_verified, u.last_seen_at,
             (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id) AS jobs,
             (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.kind = 'run' AND g.created_at >= ?) AS runs_today,
             (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.kind = 'kit' AND g.created_at >= ?) AS kits_today,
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


@router.get("/keys")
def get_platform_keys(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return platform_settings.key_status(conn)


@router.put("/keys")
def put_platform_keys(body: PlatformKeys, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Only fields that are sent are changed. Empty string removes a key. AI keys are verified first."""
    from . import api  # late import: tests replace api.verify_api_key

    sent = body.model_dump(exclude_none=True)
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
