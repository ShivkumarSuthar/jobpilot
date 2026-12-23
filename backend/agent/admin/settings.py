"""Admin System Settings & Keys: platform settings, secret keys, Claude bill, and email status/test."""
from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import claude_bill, cms_seo, db, mailer, platform_settings
from ..deps import get_conn, require_admin
from ..llm import LLMError, USD_TO_INR
from ..platform_settings import SettingsError
from .common import audit

router = APIRouter()


@router.get("/settings")
def get_settings(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return platform_settings.settings(conn)


@router.put("/settings")
def put_settings(patch: dict, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if (
        patch.get("billing_enabled")
        and not platform_settings.settings(conn)["billing_enabled"]
        and not platform_settings.keys(conn).get("razorpay_webhook_secret")
    ):
        raise HTTPException(
            400,
            "Add the Razorpay webhook secret first (System -> Settings -> Payments, and the "
            "same secret on the webhook in your Razorpay dashboard): without it, a user who "
            "closes the tab after paying gets nothing.",
        )
    before = platform_settings.settings(conn)
    try:
        saved = platform_settings.save_settings(conn, patch)
    except SettingsError as e:
        raise HTTPException(400, str(e)) from e
    changed = {k: saved[k] for k in patch if k in saved and before.get(k) != saved[k]}
    if "sms_test_code" in changed:
        changed["sms_test_code"] = "(changed)"
    if changed:
        audit(conn, admin_id, "settings", None, json.dumps(changed)[:500])
    if "brand_palette" in changed or any(k.startswith("contact_") or k.startswith("operator_") for k in changed):
        cms_seo.reset_cache()
    return saved


class PlatformKeys(BaseModel):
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
    days = max(7, min(days, 90))
    key = platform_settings.keys(conn).get("anthropic_admin_key")
    return {**claude_bill.refresh(conn, key, days=days, force=refresh), "usd_to_inr": USD_TO_INR}


@router.get("/keys")
def get_platform_keys(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return platform_settings.key_status(conn)


@router.put("/keys")
def put_platform_keys(body: PlatformKeys, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    from .. import api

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
        audit(conn, admin_id, "key_set" if value else "key_removed", None, field)
    return platform_settings.key_status(conn)


class EmailTest(BaseModel):
    channel: Literal["auth", "general"] = "auth"


@router.get("/email/status")
def email_status(_: int = Depends(require_admin)):
    return mailer.status()


@router.post("/email/test")
def test_email(body: EmailTest | None = None, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    channel = body.channel if body else "auth"
    me = db.user_by_id(conn, admin_id)
    err = mailer.send_test(me["email"], channel)
    audit(conn, admin_id, "email_test", None, f"{channel}: " + ("ok" if not err else err[:200]))
    if err:
        raise HTTPException(400, f"The {channel} email didn't go out: {err}")
    return {"ok": True, "to": me["email"], "channel": channel, **mailer.status()[channel]}
