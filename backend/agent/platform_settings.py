"""Platform-wide settings the admin controls: shared API keys, default limits, signup, AI models.

The platform keys let users run the agent without bringing their own keys; the admin pays.
A user who adds their own key uses it instead (no platform limits apply to them).
Keys can also come from the server environment (backend/.env); a key saved in the admin
panel takes precedence.
"""
from __future__ import annotations

import os
import re

from . import db, security
from .config import ALLOWED_MODELS, GEMINI_MODEL_RE, PROVIDERS


class SettingsError(ValueError):
    pass


DEFAULTS: dict = {
    "signup_open": True,
    "default_run_limit": 3,          # AI runs per user per day on the platform key
    "default_kit_limit": 5,          # application kits per user per day on the platform key
    "ai_provider": "claude",
    "scoring_model": "claude-haiku-5-5",
    "writing_model": "claude-sonnet-5-5",
    "gemini_scoring_model": "",
    "gemini_writing_model": "",
    "max_jobs_to_score_per_run": 15,  # hard cap for platform-billed runs
    "require_email_verification": True,  # unverified users can't use platform AI (needs SMTP)
    "auto_run_enabled": True,         # daily automatic job search for every active user
    "auto_run_hour": 7,               # server local time, 0-23
    "auto_run_parallel": 4,           # users searched at the same time in the daily pass
    "default_people_limit": 10,       # recruiter searches (new companies) per user per day; cached ones are free
    "jsearch_monthly_limit": 200,     # JSearch requests per calendar month (free plan: 200); 0 = no limit
    "adzuna_daily_limit": 200,        # Adzuna requests per day on the platform key; 0 = no limit
    "billing_enabled": False,         # sell the Pro pass (needs Razorpay keys)
    "pro_price_inr": 199,             # price of one Pro pass, in rupees
    "pro_days": 30,                   # how long one pass lasts
    "pro_run_limit": 10,              # Pro daily limits (instead of the default_* ones)
    "pro_kit_limit": 30,
    "pro_people_limit": 40,
    # Safety net for the platform's AI key: once today's platform AI cost (all users) reaches this, users
    # without their own key get no AI until tomorrow. 0 = no cap. Only priced models count (Claude);
    # Gemini's free tier has no price here, so set a spend limit in Google's console too.
    "platform_daily_budget_usd": 5,
    "refund_days": 7,                 # shown in the Terms: full refund if asked within this many days
    "operator_name": "",              # who runs this site: shown on the Privacy and Terms pages
    "contact_email": "",
    # Shown on the public Contact page. Razorpay (and Indian consumer rules) require a way to reach the seller.
    "operator_address": "",
    "operator_phone": "",              # where users send privacy / deletion requests
}

LIMITS = {"default_run_limit": (0, 100), "default_kit_limit": (0, 100), "max_jobs_to_score_per_run": (1, 50),
          "auto_run_hour": (0, 23), "auto_run_parallel": (1, 16), "default_people_limit": (0, 200),
          "jsearch_monthly_limit": (0, 1_000_000), "adzuna_daily_limit": (0, 1_000_000),
          "pro_price_inr": (1, 100_000), "pro_days": (1, 365), "pro_run_limit": (0, 100), "pro_kit_limit": (0, 200),
          "pro_people_limit": (0, 500), "refund_days": (0, 30),
          "platform_daily_budget_usd": (0, 100_000)}
BOOLS = ("signup_open", "require_email_verification", "auto_run_enabled", "billing_enabled")

# setting name -> environment variable used as a fallback
# (Prefixed on purpose: a developer's own ANTHROPIC_API_KEY must never silently bill every user.)
KEY_ENV = {
    "anthropic_key": "PLATFORM_ANTHROPIC_API_KEY",
    "gemini_key": "PLATFORM_GEMINI_API_KEY",
    "adzuna_app_id": "PLATFORM_ADZUNA_APP_ID",
    "adzuna_app_key": "PLATFORM_ADZUNA_APP_KEY",
    "jooble_key": "PLATFORM_JOOBLE_API_KEY",
    "jsearch_key": "PLATFORM_JSEARCH_API_KEY",
    "serper_key": "PLATFORM_SERPER_API_KEY",
    "razorpay_key_id": "PLATFORM_RAZORPAY_KEY_ID",          # payments (Pro pass)
    "razorpay_key_secret": "PLATFORM_RAZORPAY_KEY_SECRET",  # recruiter search (Google results via serper.dev)
}
KEY_FIELDS = tuple(KEY_ENV)


def settings(conn) -> dict:
    stored = db.all_settings(conn)
    return {k: stored.get(k, v) for k, v in DEFAULTS.items()}


def save_settings(conn, patch: dict) -> dict:
    current = settings(conn)
    unknown = set(patch) - set(DEFAULTS)
    if unknown:
        raise SettingsError(f"Unknown settings: {sorted(unknown)}")
    new = {**current, **patch}

    for k in BOOLS:
        new[k] = bool(new[k])
    for k, (lo, hi) in LIMITS.items():
        try:
            new[k] = int(new[k])
        except (TypeError, ValueError) as e:
            raise SettingsError(f"'{k}' must be a number") from e
        if not lo <= new[k] <= hi:
            raise SettingsError(f"'{k}' must be between {lo} and {hi}")
    if new["ai_provider"] not in PROVIDERS:
        raise SettingsError(f"'ai_provider' must be one of {list(PROVIDERS)}")
    for k in ("scoring_model", "writing_model"):
        if new[k] not in ALLOWED_MODELS:
            raise SettingsError(f"'{k}' must be one of {sorted(ALLOWED_MODELS)}")
    new["operator_name"] = str(new.get("operator_name") or "").strip()[:120]
    new["contact_email"] = str(new.get("contact_email") or "").strip()[:200]
    if new["contact_email"] and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", new["contact_email"]):
        raise SettingsError("'contact_email' must be an email address")
    new["operator_address"] = str(new.get("operator_address") or "").strip()[:400]
    new["operator_phone"] = str(new.get("operator_phone") or "").strip()[:40]
    if new["operator_phone"] and not re.fullmatch(r"\+?[\d\s()-]{7,20}", new["operator_phone"]):
        raise SettingsError("'operator_phone' must be a phone number")
    for k in ("gemini_scoring_model", "gemini_writing_model"):
        new[k] = (new[k] or "").strip()
        if new[k] and not GEMINI_MODEL_RE.match(new[k]):
            raise SettingsError(f"'{k}' is not a valid model name")

    for k in patch:
        db.set_setting(conn, k, new[k])
    return new


# ------------------------------------------------------------------ keys
def keys(conn) -> dict[str, str | None]:
    """Decrypted platform keys (saved in the admin panel, else from the environment)."""
    out = {}
    for field, env in KEY_ENV.items():
        out[field] = security.decrypt(db.get_setting(conn, f"key:{field}")) or (os.getenv(env) or "").strip() or None
    return out


def set_key(conn, field: str, value: str | None) -> None:
    if field not in KEY_FIELDS:
        raise SettingsError(f"Unknown key {field}")
    db.set_setting(conn, f"key:{field}", security.encrypt(value) if value else None)


def key_status(conn) -> dict:
    out = {}
    for field, env in KEY_ENV.items():
        saved = security.decrypt(db.get_setting(conn, f"key:{field}"))
        from_env = (os.getenv(env) or "").strip()
        value = saved or from_env or None
        out[field] = {
            "set": bool(value),
            "preview": security.mask(value),
            "source": "admin" if saved else ("env" if from_env else None),
        }
    return out
