"""Platform-wide settings the admin controls: shared API keys, default limits, signup, AI models.

All AI and job-source calls use the platform keys; users cannot add their own. The admin pays.
The AI cost settings (AI_COST_FIELDS) are set here for everyone and override each user's config.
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
    "brand_palette": "",              # website + extension colour variant: riso | slate | forest ("" = the .env default)
    "signup_open": True,
    "default_run_limit": 3,          # AI runs per user per day on the platform key
    "default_kit_limit": 5,          # application kits per user per day on the platform key
    "ai_provider": "claude",
    "scoring_model": "claude-haiku-5-5",
    "writing_model": "claude-haiku-5-5",
    "gemini_scoring_model": "",
    "gemini_writing_model": "",
    "max_jobs_to_score_per_run": 15,  # AI scores per run, for every user
    "min_skill_matches": 2,           # skills a job must share with the user's list before AI looks at it
    "show_min_score": 60,             # jobs scoring below this are hidden from matches and digests
    "max_description_chars": 5000,    # job text sent to the AI is cut to this length
    "require_email_verification": True,  # unverified users can't use platform AI (needs Resend)
    # Mobile number check by SMS code (MSG91) before the app opens. Takes over from the email check once MSG91 is
    # set up (key + template); email is then needed only for the daily search. agent/sms_otp.py
    "require_phone_verification": True,
    "phone_grace_days": 7,            # people who joined before phone checks may skip for this many days
    "msg91_template_id": "",          # MSG91 Flow/template id of the DLT-approved OTP SMS
    "msg91_otp_var": "otp",           # the template's variable that holds the code (##otp## in MSG91)
    # Admins must turn on authenticator-app 2FA before the admin panel opens (live site only: https / production)
    "admin_mfa_required": True,
    "auto_run_enabled": True,         # daily automatic job search for every active user
    "auto_run_hour": 6,               # India time (IST), 0-23
    "auto_run_parallel": 2,           # users searched at the same time in the daily pass (more = more RAM)
    "default_people_limit": 10,       # recruiter searches (new companies) per user per day; cached ones are free
    "jsearch_monthly_limit": 200,     # JSearch requests per calendar month (free plan: 200); 0 = no limit
    "adzuna_daily_limit": 200,        # Adzuna requests per day on the platform key; 0 = no limit
    "dataforseo_daily_limit": 300,    # DataForSEO Google Jobs searches per day (~$0.0036 each); 0 = no limit
    "email_finder_monthly_limit": 50,  # verified emails from Hunter per calendar month (free plan: 50); 0 = no limit
    "billing_enabled": False,         # sell the Pro pass (needs Razorpay keys)
    "interview_prep_enabled": False,  # coming soon by default; admin can flip it live anytime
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
    # Email and site address (Admin -> Email & site). Empty = fall back to backend/.env (older setups).
    "smtp_host": "",
    "smtp_port": 587,                  # 587 = STARTTLS, 465 = SSL
    "smtp_user": "",
    "smtp_from": "",                   # older single sender, used when a channel below has none of its own
    # Two email channels (agent/mailer.py): AUTH = Resend, no-reply; GENERAL = Brevo, replies go to support.
    "auth_from_email": "",             # e.g. no-reply@applyalter.in (verified in Resend)
    "auth_from_name": "",              # empty = ApplyAlter
    "general_from_email": "",          # e.g. hello@applyalter.in (verified in Brevo)
    "general_from_name": "",           # empty = ApplyAlter
    "support_reply_to": "",            # inbox that gets replies to general emails; empty = the general sender
    "auth_daily_limit": 100,           # Resend emails per day (free plan: 100); counted and warned, never held back
    "general_daily_limit": 300,        # Brevo emails per day (free plan: 300); the rest wait in the queue. 0 = none
    "app_url": "",                     # public address of the web app, used in email links
    "inbound_email_domain": "",        # job-alert forwarding: alerts+<token>@this domain
}

LIMITS = {"default_run_limit": (0, 100), "default_kit_limit": (0, 100), "max_jobs_to_score_per_run": (1, 50),
          "min_skill_matches": (0, 20), "show_min_score": (0, 100), "max_description_chars": (500, 20000),
          "auto_run_hour": (5, 22), "auto_run_parallel": (1, 16), "default_people_limit": (0, 200),
          "jsearch_monthly_limit": (0, 1_000_000), "adzuna_daily_limit": (0, 1_000_000),
          "email_finder_monthly_limit": (0, 1_000_000), "dataforseo_daily_limit": (0, 1_000_000),
          "pro_price_inr": (1, 100_000), "pro_days": (1, 365), "pro_run_limit": (0, 100), "pro_kit_limit": (0, 200),
          "pro_people_limit": (0, 500), "refund_days": (0, 30),
          "platform_daily_budget_usd": (0, 100_000), "smtp_port": (1, 65535),
          "auth_daily_limit": (0, 10_000_000), "general_daily_limit": (0, 10_000_000), "phone_grace_days": (1, 60)}
# Admin-only AI cost settings, copied into every user's cfg["ai"] (see apply_ai_settings).
AI_COST_FIELDS = ("max_jobs_to_score_per_run", "min_skill_matches", "show_min_score", "max_description_chars")


def apply_ai_settings(cfg: dict, plat: dict) -> dict:
    """The admin's AI cost settings win over whatever a user's saved config says."""
    ai = cfg.setdefault("ai", {})
    for k in AI_COST_FIELDS:
        ai[k] = int(plat.get(k, DEFAULTS[k]))
    return cfg


BRAND_PALETTES = ("", "riso", "slate", "forest")  # same names as frontend/src/lib/palette.ts

BOOLS = ("signup_open", "require_email_verification", "require_phone_verification", "auto_run_enabled", "billing_enabled", "interview_prep_enabled",
         "admin_mfa_required")

# setting name -> environment variable used as a fallback
# (Prefixed on purpose: a developer's own ANTHROPIC_API_KEY must never silently bill every user.)
KEY_ENV = {
    "anthropic_key": "PLATFORM_ANTHROPIC_API_KEY",
    "gemini_key": "PLATFORM_GEMINI_API_KEY",
    "anthropic_admin_key": "PLATFORM_ANTHROPIC_ADMIN_KEY",  # read-only bill (agent/claude_bill.py), sk-ant-admin...
    "adzuna_app_id": "PLATFORM_ADZUNA_APP_ID",
    "adzuna_app_key": "PLATFORM_ADZUNA_APP_KEY",
    "jooble_key": "PLATFORM_JOOBLE_API_KEY",
    "jsearch_key": "PLATFORM_JSEARCH_API_KEY",
    "careerjet_affid": "PLATFORM_CAREERJET_AFFID",          # Careerjet affiliate ID (free, careerjet.co.in/partners)
    "serper_key": "PLATFORM_SERPER_API_KEY",
    "dataforseo_login": "PLATFORM_DATAFORSEO_LOGIN",          # Google Jobs via DataForSEO (API login + password)
    "dataforseo_password": "PLATFORM_DATAFORSEO_PASSWORD",
    "hunter_key": "PLATFORM_HUNTER_API_KEY",                # verified recruiter emails (agent/contact_email.py)
    "razorpay_key_id": "PLATFORM_RAZORPAY_KEY_ID",          # payments (plans and packs)
    "razorpay_key_secret": "PLATFORM_RAZORPAY_KEY_SECRET",
    "razorpay_webhook_secret": "RAZORPAY_WEBHOOK_SECRET",   # the secret typed when adding the Razorpay webhook
    "smtp_password": "SMTP_PASSWORD",                       # outgoing email
    "resend_api_key": "RESEND_API_KEY",                     # auth emails (confirm, reset) via Resend HTTPS API
    "msg91_auth_key": "MSG91_AUTH_KEY",                     # SMS codes for the mobile number check (agent/sms_otp.py)
    "brevo_api_key": "BREVO_API_KEY",                       # general emails (digests, announcements) via Brevo
    "inbound_email_secret": "INBOUND_EMAIL_SECRET",         # job-alert forwarding webhook
    # "Continue with Google / GitHub / LinkedIn" (agent/oauth.py); a button shows once both of its keys are set
    "google_client_id": "GOOGLE_CLIENT_ID",
    "google_client_secret": "GOOGLE_CLIENT_SECRET",
    "github_client_id": "GITHUB_CLIENT_ID",
    "github_client_secret": "GITHUB_CLIENT_SECRET",
    "linkedin_client_id": "LINKEDIN_CLIENT_ID",
    "linkedin_client_secret": "LINKEDIN_CLIENT_SECRET",
    # Server-only analytics & SEO integrations (never exposed to public frontend)
    "pagespeed_api_key": "PAGESPEED_API_KEY",
    "google_service_account_json": "GOOGLE_SERVICE_ACCOUNT_JSON",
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

    new["brand_palette"] = str(new.get("brand_palette") or "").strip().lower()
    if new["brand_palette"] not in BRAND_PALETTES:
        raise SettingsError(f"'brand_palette' must be one of {[p for p in BRAND_PALETTES if p]}")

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
    for k in ("smtp_host", "smtp_user", "smtp_from", "app_url", "inbound_email_domain"):
        new[k] = str(new.get(k) or "").strip()[:300]
    for k in ("auth_from_email", "general_from_email", "support_reply_to"):
        new[k] = str(new.get(k) or "").strip().lower()[:200]
        if new[k] and not re.fullmatch(r"[^@\s<>\",]+@[^@\s<>\",]+\.[a-z]{2,}", new[k]):
            raise SettingsError(f"'{k}' must be an email address")
    for k in ("auth_from_name", "general_from_name"):
        new[k] = " ".join(str(new.get(k) or "").split())[:80]  # no line breaks: it goes into an email header
        if re.search(r"[<>\"@]", new[k]):
            raise SettingsError(f"'{k}' must be a plain name, like ApplyAlter")
    new["app_url"] = new["app_url"].rstrip("/")
    if new["app_url"] and not re.fullmatch(r"https?://[^\s/]+(:\d+)?(/[^\s]*)?", new["app_url"]):
        raise SettingsError("'app_url' must look like https://yourdomain.com")
    new["inbound_email_domain"] = new["inbound_email_domain"].lower().lstrip("@")
    if new["inbound_email_domain"] and not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", new["inbound_email_domain"]):
        raise SettingsError("'inbound_email_domain' must be a domain like jobs.yourdomain.com")
    new["msg91_template_id"] = str(new.get("msg91_template_id") or "").strip()[:100]
    if new["msg91_template_id"] and not re.fullmatch(r"[A-Za-z0-9_-]+", new["msg91_template_id"]):
        raise SettingsError("'msg91_template_id' must be the template id from MSG91 (letters and digits)")
    new["msg91_otp_var"] = str(new.get("msg91_otp_var") or "otp").strip()[:40]
    if not re.fullmatch(r"[A-Za-z0-9_]+", new["msg91_otp_var"]):
        raise SettingsError("'msg91_otp_var' must be a variable name like otp or var1")
    for k in ("gemini_scoring_model", "gemini_writing_model"):
        new[k] = (new[k] or "").strip()
        if new[k] and not GEMINI_MODEL_RE.match(new[k]):
            raise SettingsError(f"'{k}' is not a valid model name")

    for k in patch:
        db.set_setting(conn, k, new[k])
    from . import mailer
    mailer.reset_cache()
    return new


# ------------------------------------------------------------------ keys
def keys(conn) -> dict[str, str | None]:
    """Decrypted platform keys (saved in the admin panel, else from the environment)."""
    stored = db.all_settings(conn)
    out = {}
    for field, env in KEY_ENV.items():
        out[field] = security.decrypt(stored.get(f"key:{field}")) or (os.getenv(env) or "").strip() or None
    return out


def key(conn, field: str) -> str | None:
    """One decrypted platform key (cheaper than keys() when a request needs just one)."""
    env = KEY_ENV[field]
    return security.decrypt(db.get_setting(conn, f"key:{field}")) or (os.getenv(env) or "").strip() or None


def set_key(conn, field: str, value: str | None) -> None:
    if field not in KEY_FIELDS:
        raise SettingsError(f"Unknown key {field}")
    db.set_setting(conn, f"key:{field}", security.encrypt(value) if value else None)
    from . import mailer, oauth
    mailer.reset_cache()
    oauth.reset_cache()


def key_status(conn) -> dict:
    stored = db.all_settings(conn)
    out = {}
    for field, env in KEY_ENV.items():
        saved = security.decrypt(stored.get(f"key:{field}"))
        from_env = (os.getenv(env) or "").strip()
        value = saved or from_env or None
        out[field] = {
            "set": bool(value),
            "preview": security.mask(value),
            "source": "admin" if saved else ("env" if from_env else None),
        }
    return out
