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
    # Mobile number check (MSG91 SMS or WhatsApp OTP) before the app opens. Takes over from the email check once MSG91
    # is set up (key + template); email is then needed only for the daily search. agent/sms_otp.py
    "require_phone_verification": True,
    "phone_grace_days": 7,            # people who joined before phone checks may skip for this many days
    "phone_otp_channel": "sms",       # "sms" (DLT Flow) or "whatsapp" (MSG91 WhatsApp Business OTP)
    "msg91_template_id": "",          # MSG91 Flow/template id of the DLT-approved OTP SMS
    "msg91_otp_var": "otp",           # the template's variable that holds the code (##otp## in MSG91)
    "msg91_wa_integrated_number": "", # MSG91 WhatsApp integrated sender number with country code (e.g. 919876543210)
    "msg91_wa_template_name": "",     # Approved WhatsApp template name in MSG91 / Meta
    "msg91_wa_namespace": "",         # Template namespace shown in MSG91 WhatsApp dashboard (optional)
    "msg91_wa_lang": "en",            # WhatsApp template language code (e.g. en, en_US)
    "msg91_wa_copy_button": True,     # Include button_1 OTP param required by Meta Authentication Copy Code templates
    # Testing without paying for SMS/WhatsApp (agent/sms_otp.py). Dev mode = no send at all, codes shown in Admin -> Site and
    # the server log; works only off the public site (a live site would let anyone in without a real number).
    # Test numbers = these numbers never get an OTP message and take the fixed code; real numbers still get a real OTP.
    "sms_otp_dev": False,
    "sms_test_numbers": [],           # up to SMS_TEST_MAX numbers, stored as +91XXXXXXXXXX
    "sms_test_code": "",              # 6 digits, needed once there is a test number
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
    "apply_ready_enabled": False,     # Auto apply (agent/apply_ready) for users; admins can always use it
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
    "contact_whatsapp": "",            # optional WhatsApp / secondary support phone shown on /contact
    "contact_hours": "Mon-Sat, 10 AM - 7 PM IST",
    "contact_response_time": "We answer within 2 working days.",
    "contact_intro": "Questions about your account, sparks and payments, refunds, the Chrome extension, privacy or deleting your data: write to us. We read every message.",
    "contact_form_enabled": True,
    "contact_form_title": "Send us a message",
    "contact_topics": [],              # empty = DEFAULT_CONTACT_TOPICS; custom list of {"id": str, "label": str}
    "team_members": [],                # list of {"id", "name", "role", "bio", "linkedin_url", "x_url", "email"}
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
    # The question beside the sign-up checkbox and in the app (agent/auto_emails.py); each answer keeps these words.
    "tips_consent_text": "Email me reminders to finish my setup and tips for my job search. I can stop any time.",
    "app_url": "",                     # public address of the web app, used in email links
    "inbound_email_domain": "",        # job-alert forwarding: alerts+<token>@this domain
    # Auto-fix (agent/autofix.py, Admin -> Ops): a NEW error opens a GitHub issue; the repo's
    # .github/workflows/autofix.yml has an AI write a fix as a pull request. Merging stays with the admin.
    "autofix_enabled": False,
    "autofix_repo": "",                # owner/name of the (private) GitHub repo
    "autofix_agent": "claude",         # AI tried first; the workflow falls back to the others
    "autofix_daily_limit": 5,          # issues opened per day at most (0 = none)
}

LIMITS = {"default_run_limit": (0, 100), "default_kit_limit": (0, 100), "max_jobs_to_score_per_run": (1, 50),
          "min_skill_matches": (0, 20), "show_min_score": (0, 100), "max_description_chars": (500, 20000),
          "auto_run_hour": (5, 22), "auto_run_parallel": (1, 16), "default_people_limit": (0, 200),
          "jsearch_monthly_limit": (0, 1_000_000), "adzuna_daily_limit": (0, 1_000_000),
          "email_finder_monthly_limit": (0, 1_000_000), "dataforseo_daily_limit": (0, 1_000_000),
          "pro_price_inr": (1, 100_000), "pro_days": (1, 365), "pro_run_limit": (0, 100), "pro_kit_limit": (0, 200),
          "pro_people_limit": (0, 500), "refund_days": (0, 30),
          "platform_daily_budget_usd": (0, 100_000), "smtp_port": (1, 65535),
          "auth_daily_limit": (0, 10_000_000), "general_daily_limit": (0, 10_000_000), "phone_grace_days": (1, 60),
          "autofix_daily_limit": (0, 50)}
# Admin-only AI cost settings, copied into every user's cfg["ai"] (see apply_ai_settings).
AI_COST_FIELDS = ("max_jobs_to_score_per_run", "min_skill_matches", "show_min_score", "max_description_chars")


def apply_ai_settings(cfg: dict, plat: dict) -> dict:
    """The admin's AI cost settings win over whatever a user's saved config says."""
    ai = cfg.setdefault("ai", {})
    for k in AI_COST_FIELDS:
        ai[k] = int(plat.get(k, DEFAULTS[k]))
    return cfg


BRAND_PALETTES = ("", "riso", "slate", "forest")  # same names as frontend/src/lib/palette.ts

BOOLS = ("signup_open", "require_email_verification", "require_phone_verification", "msg91_wa_copy_button",
         "auto_run_enabled", "billing_enabled", "interview_prep_enabled", "apply_ready_enabled",
         "admin_mfa_required", "contact_form_enabled", "sms_otp_dev", "autofix_enabled")
AUTOFIX_AGENTS = ("claude", "gemini", "codex")  # same names as the agent:<name> labels in autofix.yml
SMS_TEST_MAX = 10  # test numbers skip the SMS, so keep the list short: each one is a way in without a real phone
_WEAK_CODES = {"123456", "654321", "123123", "121212"}

DEFAULT_CONTACT_TOPICS: list[dict[str, str]] = [
    {"id": "account", "label": "Account or login"},
    {"id": "coins", "label": "Sparks and payments"},
    {"id": "refund", "label": "Refund"},
    {"id": "extension", "label": "Chrome extension"},
    {"id": "privacy", "label": "Privacy or my data"},
    {"id": "careers", "label": "Careers / role application"},
    {"id": "other", "label": "Something else"},
]


def contact_topics_for(st: dict) -> list[dict[str, str]]:
    """Return configured contact form topics, falling back to DEFAULT_CONTACT_TOPICS when empty."""
    raw = st.get("contact_topics")
    if isinstance(raw, list) and raw:
        out: list[dict[str, str]] = []
        seen: set[str] = set()
        for item in raw:
            if isinstance(item, dict):
                tid = re.sub(r"[^a-z0-9_-]", "", str(item.get("id") or "").strip().lower())[:32]
                lbl = " ".join(str(item.get("label") or "").split())[:60]
                if tid and lbl and tid not in seen:
                    seen.add(tid)
                    out.append({"id": tid, "label": lbl})
        if out:
            return out
    return [dict(t) for t in DEFAULT_CONTACT_TOPICS]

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
    "careerjet_affid": "PLATFORM_CAREERJET_AFFID",          # Careerjet partner key (free, careerjet.co.in/partners)
    "serper_key": "PLATFORM_SERPER_API_KEY",
    "dataforseo_login": "PLATFORM_DATAFORSEO_LOGIN",          # Google Jobs via DataForSEO (API login + password)
    "dataforseo_password": "PLATFORM_DATAFORSEO_PASSWORD",
    "hunter_key": "PLATFORM_HUNTER_API_KEY",                # verified recruiter emails (agent/contact_email.py)
    "razorpay_key_id": "PLATFORM_RAZORPAY_KEY_ID",          # payments (plans and packs)
    "razorpay_key_secret": "PLATFORM_RAZORPAY_KEY_SECRET",
    "razorpay_webhook_secret": "RAZORPAY_WEBHOOK_SECRET",   # the secret typed when adding the Razorpay webhook
    "smtp_password": "SMTP_PASSWORD",                       # outgoing email
    "resend_api_key": "RESEND_API_KEY",                     # auth emails (confirm, reset) via Resend HTTPS API
    "resend_webhook_secret": "RESEND_WEBHOOK_SECRET",       # Resend tells us an email bounced (mailer.resend_event)
    "msg91_auth_key": "MSG91_AUTH_KEY",                     # SMS codes for the mobile number check (agent/sms_otp.py)
    "brevo_api_key": "BREVO_API_KEY",                       # general emails (digests, announcements) via Brevo
    "inbound_email_secret": "INBOUND_EMAIL_SECRET",         # job-alert forwarding webhook
    # "Continue with Google / GitHub / LinkedIn" (agent/oauth.py); a button shows once both of its keys are set
    "google_client_id": "GOOGLE_CLIENT_ID",
    "google_client_secret": "GOOGLE_CLIENT_SECRET",
    # Server-only analytics & SEO integrations (never exposed to public frontend)
    "pagespeed_api_key": "PAGESPEED_API_KEY",
    "google_service_account_json": "GOOGLE_SERVICE_ACCOUNT_JSON",
    "github_autofix_token": "GITHUB_AUTOFIX_TOKEN",         # opens auto-fix issues (agent/autofix.py)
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
    new["contact_whatsapp"] = str(new.get("contact_whatsapp") or "").strip()[:40]
    if new["contact_whatsapp"] and not re.fullmatch(r"\+?[\d\s()-]{7,20}", new["contact_whatsapp"]):
        raise SettingsError("'contact_whatsapp' must be a phone number")
    new["contact_hours"] = " ".join(str(new.get("contact_hours") or "").split())[:120]
    new["contact_response_time"] = " ".join(str(new.get("contact_response_time") or "").split())[:160]
    new["contact_intro"] = str(new.get("contact_intro") or "").strip()[:600]
    new["contact_form_title"] = " ".join(str(new.get("contact_form_title") or "").split())[:120]
    raw_topics = new.get("contact_topics")
    if not isinstance(raw_topics, list):
        raise SettingsError("'contact_topics' must be a list")
    cleaned_topics: list[dict[str, str]] = []
    seen_topic_ids: set[str] = set()
    for item in raw_topics[:20]:
        if not isinstance(item, dict):
            raise SettingsError("Each contact topic must be {id, label}")
        tid = re.sub(r"[^a-z0-9_-]", "", str(item.get("id") or "").strip().lower())[:32]
        lbl = " ".join(str(item.get("label") or "").split())[:60]
        if not tid or not lbl:
            raise SettingsError("Each contact topic needs an id and label")
        if tid in seen_topic_ids:
            continue
        seen_topic_ids.add(tid)
        cleaned_topics.append({"id": tid, "label": lbl})
    new["contact_topics"] = cleaned_topics
    raw_team = new.get("team_members")
    if not isinstance(raw_team, list):
        raise SettingsError("'team_members' must be a list")
    cleaned_team: list[dict[str, str]] = []
    seen_member_ids: set[str] = set()
    for idx, item in enumerate(raw_team[:20]):
        if not isinstance(item, dict):
            raise SettingsError("Each team member must be an object")
        m_name = " ".join(str(item.get("name") or "").split())[:80]
        m_role = " ".join(str(item.get("role") or "").split())[:80]
        if not m_name or not m_role:
            raise SettingsError("Each team member needs both a name and a role")
        m_id = re.sub(r"[^a-z0-9_-]", "", str(item.get("id") or m_name).strip().lower())[:40] or f"member-{idx + 1}"
        while m_id in seen_member_ids:
            m_id = f"{m_id[:34]}-{idx + 1}"
        seen_member_ids.add(m_id)
        m_bio = str(item.get("bio") or "").strip()[:400]
        m_li = str(item.get("linkedin_url") or "").strip()[:300]
        m_x = str(item.get("x_url") or "").strip()[:300]
        m_email = str(item.get("email") or "").strip().lower()[:200]
        for label_url, val in (("LinkedIn URL", m_li), ("X URL", m_x)):
            if val and not re.match(r"^https?://[^\s/]+", val):
                raise SettingsError(f"{label_url} for {m_name} must start with https:// or http://")
        if m_email and not re.fullmatch(r"[^@\s<>\",]+@[^@\s<>\",]+\.[a-z]{2,}", m_email):
            raise SettingsError(f"Email for {m_name} must be a valid email address")
        cleaned_team.append({
            "id": m_id,
            "name": m_name,
            "role": m_role,
            "bio": m_bio,
            "linkedin_url": m_li,
            "x_url": m_x,
            "email": m_email,
        })
    new["team_members"] = cleaned_team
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
    new["tips_consent_text"] = " ".join(str(new.get("tips_consent_text") or "").split())[:200]
    if len(new["tips_consent_text"]) < 10:
        raise SettingsError("'tips_consent_text' must say what the emails are (at least 10 characters)")
    new["app_url"] = new["app_url"].rstrip("/")
    if new["app_url"] and not re.fullmatch(r"https?://[^\s/]+(:\d+)?(/[^\s]*)?", new["app_url"]):
        raise SettingsError("'app_url' must look like https://yourdomain.com")
    new["inbound_email_domain"] = new["inbound_email_domain"].lower().lstrip("@")
    if new["inbound_email_domain"] and not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", new["inbound_email_domain"]):
        raise SettingsError("'inbound_email_domain' must be a domain like jobs.yourdomain.com")
    new["phone_otp_channel"] = str(new.get("phone_otp_channel") or "sms").strip().lower()
    if new["phone_otp_channel"] not in ("sms", "whatsapp"):
        raise SettingsError("'phone_otp_channel' must be 'sms' or 'whatsapp'")
    new["msg91_template_id"] = str(new.get("msg91_template_id") or "").strip()[:100]
    if new["msg91_template_id"] and not re.fullmatch(r"[A-Za-z0-9_-]+", new["msg91_template_id"]):
        raise SettingsError("'msg91_template_id' must be the template id from MSG91 (letters and digits)")
    new["msg91_otp_var"] = str(new.get("msg91_otp_var") or "otp").strip()[:40]
    if not re.fullmatch(r"[A-Za-z0-9_]+", new["msg91_otp_var"]):
        raise SettingsError("'msg91_otp_var' must be a variable name like otp or var1")
    wa_num = re.sub(r"\D", "", str(new.get("msg91_wa_integrated_number") or ""))
    if wa_num and not (8 <= len(wa_num) <= 15):
        raise SettingsError("'msg91_wa_integrated_number' must be the WhatsApp sender number with country code (e.g. 919876543210)")
    new["msg91_wa_integrated_number"] = wa_num
    new["msg91_wa_template_name"] = str(new.get("msg91_wa_template_name") or "").strip()[:120]
    if new["msg91_wa_template_name"] and not re.fullmatch(r"[A-Za-z0-9_.-]+", new["msg91_wa_template_name"]):
        raise SettingsError("'msg91_wa_template_name' must be the exact WhatsApp template name (letters, digits, _ or -)")
    new["msg91_wa_namespace"] = str(new.get("msg91_wa_namespace") or "").strip()[:120]
    if new["msg91_wa_namespace"] and not re.fullmatch(r"[A-Za-z0-9_-]+", new["msg91_wa_namespace"]):
        raise SettingsError("'msg91_wa_namespace' must be the template namespace from MSG91 (letters, digits, _ or -)")
    new["msg91_wa_lang"] = str(new.get("msg91_wa_lang") or "en").strip()[:20] or "en"
    if not re.fullmatch(r"[A-Za-z0-9_-]+", new["msg91_wa_lang"]):
        raise SettingsError("'msg91_wa_lang' must be a language code like en or en_US")
    new["sms_test_numbers"], new["sms_test_code"] = _clean_sms_tests(new.get("sms_test_numbers"),
                                                                     new.get("sms_test_code"))
    new["autofix_repo"] = str(new.get("autofix_repo") or "").strip().removeprefix("https://github.com/").strip("/")
    if new["autofix_repo"] and not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", new["autofix_repo"]):
        raise SettingsError("'autofix_repo' must be owner/name, like applyalter/app")
    if new["autofix_agent"] not in AUTOFIX_AGENTS:
        raise SettingsError(f"'autofix_agent' must be one of {list(AUTOFIX_AGENTS)}")
    for k in ("gemini_scoring_model", "gemini_writing_model"):
        new[k] = (new[k] or "").strip()
        if new[k] and not GEMINI_MODEL_RE.match(new[k]):
            raise SettingsError(f"'{k}' is not a valid model name")

    for k in patch:
        db.set_setting(conn, k, new[k])
    from . import mailer, routes_public
    mailer.reset_cache()
    routes_public.reset_legal_cache()
    return new


def _clean_sms_tests(raw_numbers, raw_code) -> tuple[list[str], str]:
    """Test numbers as +91XXXXXXXXXX (a list, or one text with commas/new lines), and their fixed code. The code
    must be hard to guess: on the live site anyone who knows a test number and its code gets past the check."""
    from . import sms_otp  # late import: sms_otp imports this module

    if isinstance(raw_numbers, str):
        raw_numbers = re.split(r"[,\n;]+", raw_numbers)
    if not isinstance(raw_numbers, list):
        raise SettingsError("'sms_test_numbers' must be a list of mobile numbers")
    numbers: list[str] = []
    for item in raw_numbers:
        text = str(item or "").strip()
        if not text:
            continue
        try:
            phone = sms_otp.normalize(text)
        except sms_otp.OtpError as e:
            raise SettingsError(f"Test number '{text[:20]}' is not a 10-digit Indian mobile number") from e
        if phone not in numbers:
            numbers.append(phone)
    if len(numbers) > SMS_TEST_MAX:
        raise SettingsError(f"Keep at most {SMS_TEST_MAX} test numbers")
    code = re.sub(r"\s", "", str(raw_code or ""))
    if numbers or code:
        if not re.fullmatch(r"\d{6}", code):
            raise SettingsError("The test code must be exactly 6 digits")
        if len(set(code)) == 1 or code in _WEAK_CODES:
            raise SettingsError("Pick a test code that is harder to guess than " + code)
    return numbers, code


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
