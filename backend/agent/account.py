"""User accounts and per-user settings (config, resume, encrypted API keys)."""
from __future__ import annotations

import base64
import os

import json
import logging
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

from . import APP_ENV, db, mailer, platform_settings, security
from .config import ConfigError, blank_template_search, default_config, fill_defaults, validate_config
from .paths import BASE_DIR
from .resume import ResumeError, extract_text

log = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 8
RESET_HOURS = 1
VERIFY_HOURS = 48


class AccountError(ValueError):
    pass


@dataclass
class UserContext:
    """Everything the agent needs to run for one user."""
    user_id: int
    cfg: dict
    resume: str | None
    role: str = "user"
    platform: dict | None = None        # admin settings (limits, models, signup)
    platform_keys: dict | None = None   # decrypted platform API keys
    email_verified: bool = True
    verification_required: bool = False  # platform setting on AND email can actually be sent
    platform_spent_today: float = 0.0    # platform-billed AI cost today, all users (for the daily budget)
    act_as_user: bool = False            # an admin using the app as a normal user (Admin switch)

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def coin_free(self) -> bool:
        """AI actions cost this account no coins. Nobody, admins included: the admin gets welcome coins, pays per AI
        action and sees the balance like any user, so the coin numbers are real (Admin -> Users gives more coins).
        "Use as a normal user" now only chooses which home the admin opens (Admin panel or the user app)."""
        return False


def _skip_local_verification() -> bool:
    """Skip email confirmation gates during local development (keep production and tests strict)."""
    return APP_ENV != "production" and not mailer.is_public_deployment() and not db.TEST_SCOPE


def signup(conn, email: str, name: str, password: str) -> int:
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise AccountError("Enter a valid email address.")
    if not name.strip():
        raise AccountError("Enter your name.")
    if len(password) < MIN_PASSWORD:
        raise AccountError(f"Password must be at least {MIN_PASSWORD} characters.")
    if db.user_by_email(conn, email):
        raise AccountError("An account with this email already exists. Log in instead.")

    first_user = db.count_users(conn) == 0
    # Admin is never automatic (not even for the first account): only the owner's addresses in ADMIN_EMAILS,
    # people an admin promotes on the Admin page, or `npm run admin -- add <email>` on the server.
    make_admin = email in admin_emails()
    if not make_admin and not platform_settings.settings(conn)["signup_open"]:
        raise AccountError("New signups are closed. Ask the admin for access.")
    verified_by_default = make_admin or _skip_local_verification()
    uid = db.create_user(conn, email, name, security.hash_password(password), default_config(name.strip()),
                         role="admin" if make_admin else "user", email_verified=verified_by_default)
    if first_user:
        _import_legacy_single_user_data(conn, uid)
    if not verified_by_default:
        send_verification(conn, uid)
    return uid


# ------------------------------------------------------------------ first steps before the app opens
# Turned off by the test suite (tests/conftest.py) except in tests marked `plan_gate`.
VERIFY_FIRST_MSG = "Confirm your email first: open the link we sent you (check spam too), then come back."


def gate(conn, user) -> str | None:
    """What a user must do before using the app: 'verify_email', or None = nothing (coins replaced plans, so
    there is no plan to choose).
    Admins are never stopped. Email is only required when it can actually be sent (the account channel, Resend,
    is set up)."""
    if user["role"] == "admin" or _skip_local_verification():
        return None
    plat = platform_settings.settings(conn)
    if plat["require_email_verification"] and not user["email_verified"] and mailer.auth_configured():
        return "verify_email"
    return None


def choose_free_plan(conn, user_id: int) -> None:
    db.update_user(conn, user_id, plan_chosen=1)


def admin_emails() -> set[str]:
    """The owner's admin addresses from the server settings: ADMIN_EMAILS (comma separated) or ADMIN_EMAIL."""
    raw = ",".join(v for v in (os.getenv("ADMIN_EMAILS"), os.getenv("ADMIN_EMAIL")) if v)
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def login(conn, email: str, password: str) -> int:
    user = db.user_by_email(conn, email)
    # Same message for unknown email and wrong password, so emails can't be probed.
    if not user or not security.verify_password(password, user["password_hash"]):
        raise AccountError("Incorrect email or password.")
    if user["disabled"]:
        raise AccountError("This account is disabled. Contact the admin.")
    # An address added to ADMIN_EMAILS after signup becomes admin at its next login, once the email is verified
    # (so nobody can claim it by signing up with the owner's address first). Without email set up (a local
    # install), verifying is impossible and the server owner's setting is trusted.
    verified = user["email_verified"] or not mailer.auth_configured() or _skip_local_verification()
    if user["role"] != "admin" and verified and user["email"] in admin_emails():
        conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user["id"],))
        conn.commit()
    return user["id"]


def oauth_login(conn, email: str, name: str) -> tuple[int, bool]:
    """Log in (or sign up) with an email a provider (Google, GitHub, LinkedIn) verified. (user id, is new).

    The provider proved the person owns the address, so the account counts as email-verified. A new account
    gets an unusable password; "Forgot password" sets a real one later if they want to log in with email."""
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise AccountError("The provider didn't give a valid email address.")
    user = db.user_by_email(conn, email)
    if user:
        if user["disabled"]:
            raise AccountError("This account is disabled. Contact the admin.")
        if not user["email_verified"]:
            db.update_user(conn, user["id"], email_verified=1)
        if user["role"] != "admin" and email in admin_emails():
            conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user["id"],))
            conn.commit()
        return user["id"], False
    make_admin = email in admin_emails()
    if not make_admin and not platform_settings.settings(conn)["signup_open"]:
        raise AccountError("New signups are closed. Ask the admin for access.")
    first_user = db.count_users(conn) == 0
    name = (name or "").strip()[:100] or email.split("@")[0]
    # "!" + random: bcrypt can never match it, so password login is impossible until a reset sets one.
    uid = db.create_user(conn, email, name, "!" + secrets.token_hex(16), default_config(name),
                         role="admin" if make_admin else "user", email_verified=True)
    if first_user:
        _import_legacy_single_user_data(conn, uid)
    return uid, True


def delete_account(conn, user_id: int, password: str) -> None:
    """Delete the user and everything stored for them (jobs, documents, resume, keys, usage, reports).
    Shared, non-personal data stays: the job pool and saved recruiter search results."""
    user = conn.execute("SELECT role, password_hash FROM users WHERE id = ?", (user_id,)).fetchone()
    if not user or not security.verify_password(password, user["password_hash"]):
        raise AccountError("Wrong password.")
    if user["role"] == "admin" and db.count_admins(conn) <= 1 and db.count_users(conn) > 1:
        raise AccountError("You are the only admin. Make another user an admin first (Admin page), "
                           "then delete your account.")
    # Not linked by foreign key, so cleaned here: the user's own problem reports (with what they wrote) go, other
    # error records stay for fixing the bug but no longer point at them, and admin actions keep no email.
    conn.execute("DELETE FROM app_errors WHERE source = 'report' AND last_user = ?", (user_id,))
    conn.execute("UPDATE app_errors SET last_user = NULL WHERE last_user = ?", (user_id,))
    conn.execute("UPDATE admin_audit SET target_email = NULL WHERE target_user = ?", (user_id,))
    conn.execute("DELETE FROM users WHERE id = ?", (user_id,))  # the rest cascades (foreign keys)
    conn.commit()


def export_data(conn, user_id: int) -> dict:
    """Everything stored about this user, as JSON."""
    def rows(q):
        return [dict(r) for r in conn.execute(q, (user_id,))]

    user = dict(db.user_by_id(conn, user_id))
    for k in ("password_hash", "session_epoch", "totp_secret"):
        user.pop(k, None)
    s = dict(db.settings(conn, user_id) or {})
    for k in ("anthropic_key", "gemini_key", "adzuna_app_id", "adzuna_app_key"):  # unused columns
        s.pop(k, None)
    return {
        "exported_at": datetime.now().isoformat(timespec="seconds"),
        "account": user,
        "settings": s,
        "jobs": rows("SELECT * FROM jobs WHERE user_id = ? ORDER BY id"),
        "usage": rows("SELECT kind, billing, provider, model, calls, input_tokens, output_tokens, cost_usd, created_at "
                      "FROM usage WHERE user_id = ? ORDER BY id"),
        "job_reports": rows("SELECT job_key, reason, created_at FROM job_reports WHERE user_id = ?"),
        "portal_updates": rows("SELECT portal, refreshed_at, via FROM portal_refresh_log WHERE user_id = ?"),
        "talent_page": rows("SELECT slug, published, listed, data, views, updated_at FROM talent_pages WHERE user_id = ?"),
        "resume_scores": rows("SELECT at, total, parts, role, years, sample FROM resume_scores WHERE user_id = ? ORDER BY id"),
        "payments": rows("SELECT order_id, payment_id, amount_paise, days, status, created_at, paid_at FROM payments "
                         "WHERE user_id = ? ORDER BY id"),
        "alert_emails": rows("SELECT received_at, subject, found, added FROM alert_inbox WHERE user_id = ? ORDER BY id"),
        "apply_profile": rows("SELECT data, updated_at FROM apply_profiles WHERE user_id = ?"),
        "applications": rows("SELECT job_id, resume_kind, resume_json, file_name, page_url, site, fields_filled, "
                             "resume_attached, cover_letter, cover_letter_attached, from_memory, by_ai, filled_at, "
                             "submitted_at FROM applications WHERE user_id = ? ORDER BY id"),
        "saved_answers": rows("SELECT question, answer, kind, company, uses, created_at, updated_at FROM saved_answers "
                              "WHERE user_id = ? ORDER BY id"),
        "skill_bank": rows("SELECT label, kind, has, source, place, level, detail, created_at, updated_at FROM skill_bank "
                           "WHERE user_id = ? ORDER BY id"),
        "job_submissions": rows("SELECT title, company, location, url, status, reason, created_at, reviewed_at "
                                "FROM job_submissions WHERE user_id = ? ORDER BY id"),
    }


def context(conn, user_id: int) -> UserContext:
    s = db.settings(conn, user_id)
    u = db.user_by_id(conn, user_id)
    plat = platform_settings.settings(conn)
    return UserContext(
        user_id=user_id,
        cfg=platform_settings.apply_ai_settings(blank_template_search(fill_defaults(json.loads(s["config_json"]))), plat),
        resume=s["resume_text"],
        role=u["role"] if u else "user",
        platform=plat,
        platform_keys=platform_settings.keys(conn),
        email_verified=bool(u["email_verified"]) if u else False,
        # Locally without auth email (Resend) nobody could ever verify, so it's skipped there. On a public site it stays on
        # even without it: unverified accounts then simply don't get the platform's AI.
        verification_required=bool(plat["require_email_verification"])
        and not _skip_local_verification()
        and (mailer.auth_configured() or mailer.is_public_deployment()),
        platform_spent_today=db.platform_cost_since(conn, db.today()),
        act_as_user=bool(u["act_as_user"]) if u else False,
    )


# ------------------------------------------------------------------ password reset + email verification
def _issue_token(conn, user_id: int, purpose: str, hours: int) -> str:
    raw, hashed = security.new_one_time_token()
    expires = (datetime.now() + timedelta(hours=hours)).isoformat(timespec="seconds")
    db.save_auth_token(conn, hashed, user_id, purpose, expires)
    return raw


def request_password_reset(conn, email: str) -> None:
    """Emails a reset link if the account exists. Says nothing either way (no account probing)."""
    user = db.user_by_email(conn, email)
    if not user or user["disabled"]:
        return
    token = _issue_token(conn, user["id"], "reset", RESET_HOURS)
    link = f"{mailer.app_url()}/reset-password?token={token}"
    template = {
        "headline": "Reset your password",
        "blocks": [
            {
                "type": "p",
                "text": (
                    f"Hi {user['name']}, someone (hopefully you) asked to reset your ApplyAlter password. "
                    f"This link works once and expires in {RESET_HOURS} hour."
                ),
            },
            {"type": "button", "label": "Choose a new password", "url": link, "fallback": True},
            {
                "type": "muted",
                "text": "Didn't ask for this? You can safely ignore this email; your password stays the same.",
            },
        ],
    }
    mailer.send_auth_email(user["email"], "Reset your ApplyAlter password", f"""Hi {user['name']},

Someone (hopefully you) asked to reset your ApplyAlter password. Open this link to choose a new one:

{link}

The link works once and expires in {RESET_HOURS} hour. If you didn't ask for this, ignore this email;
your password stays the same.
""", kind="reset", button=("Choose a new password", link), template=template)


def reset_password(conn, token: str, new_password: str) -> int:
    if len(new_password) < MIN_PASSWORD:
        raise AccountError(f"Password must be at least {MIN_PASSWORD} characters.")
    uid = db.use_auth_token(conn, security.hash_one_time_token(token), "reset")
    if uid is None:
        raise AccountError("This reset link is invalid or has expired. Ask for a new one.")
    user = db.user_by_id(conn, uid)
    # New password + new session epoch: every device logged in with the old password is logged out.
    # Opening the emailed link also proves the address, so it counts as verified.
    db.update_user(conn, uid, password_hash=security.hash_password(new_password),
                   session_epoch=user["session_epoch"] + 1, email_verified=1)
    return uid


def rename(conn, user_id: int, name: str) -> None:
    name = " ".join(name.split())
    if not name:
        raise AccountError("Enter your name.")
    db.update_user(conn, user_id, name=name[:100])


def change_password(conn, user_id: int, current: str, new: str) -> None:
    """Needs the current password. Other devices are logged out (new session epoch)."""
    user = conn.execute("SELECT password_hash, session_epoch FROM users WHERE id = ?", (user_id,)).fetchone()
    if not user or not security.verify_password(current, user["password_hash"]):
        raise AccountError("Your current password is wrong.")
    if len(new) < MIN_PASSWORD:
        raise AccountError(f"The new password must be at least {MIN_PASSWORD} characters.")
    if current == new:
        raise AccountError("Choose a password different from the current one.")
    db.update_user(conn, user_id, password_hash=security.hash_password(new), session_epoch=user["session_epoch"] + 1)


PASSWORD_CODE_MINUTES = 10


def _password_code_hash(user_id: int, code: str) -> str:
    # The user id is part of the hash: a 6-digit code alone would collide between users in auth_tokens.
    return security.hash_one_time_token(f"pwcode:{user_id}:{code.strip()}")


def send_password_code(conn, user_id: int) -> str:
    """Email a 6-digit code that lets a signed-in user set a new password without the current one (forgot it, or
    signed up with Google and never had one). Returns the address it went to. A new code replaces the old one."""
    user = db.user_by_id(conn, user_id)
    if not user or user["disabled"]:
        raise AccountError("This account can't change its password.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    hashed = _password_code_hash(user_id, code)
    # the same digits may have been sent to this user before: that used row would block the new one
    conn.execute("DELETE FROM auth_tokens WHERE token_hash = ?", (hashed,))
    expires = (datetime.now() + timedelta(minutes=PASSWORD_CODE_MINUTES)).isoformat(timespec="seconds")
    db.save_auth_token(conn, hashed, user_id, "pwcode", expires)
    template = {
        "headline": "Your code to change your password",
        "blocks": [
            {"type": "p", "text": f"Hi {user['name']}, enter this code in ApplyAlter to set a new password:"},
            {"type": "code", "text": code},
            {
                "type": "muted",
                "text": f"It works once and expires in {PASSWORD_CODE_MINUTES} minutes. Didn't ask for this? "
                        "Ignore this email; your password stays the same.",
            },
        ],
    }
    mailer.send_auth_email(user["email"], f"{code} is your ApplyAlter code", f"""Hi {user['name']},

Your code to change your ApplyAlter password: {code}

It works once and expires in {PASSWORD_CODE_MINUTES} minutes. If you didn't ask for this, ignore this email;
your password stays the same.
""", kind="password_code", template=template)
    return user["email"]


def change_password_with_code(conn, user_id: int, code: str, new: str) -> None:
    """Set a new password with the emailed code instead of the current password. Other devices are logged out."""
    if len(new) < MIN_PASSWORD:
        raise AccountError(f"The new password must be at least {MIN_PASSWORD} characters.")
    if not re.fullmatch(r"\d{6}", code.strip()):
        raise AccountError("The code is wrong or has expired. Ask for a new one.")
    uid = db.use_auth_token(conn, _password_code_hash(user_id, code), "pwcode")
    if uid != user_id:
        raise AccountError("The code is wrong or has expired. Ask for a new one.")
    user = db.user_by_id(conn, user_id)
    # the code arrived by email, so the address is proven too
    db.update_user(conn, user_id, password_hash=security.hash_password(new),
                   session_epoch=user["session_epoch"] + 1, email_verified=1)


def send_verification(conn, user_id: int) -> None:
    user = db.user_by_id(conn, user_id)
    if not user or user["email_verified"]:
        return
    token = _issue_token(conn, user_id, "verify", VERIFY_HOURS)
    link = f"{mailer.app_url()}/verify-email?token={token}"
    template = {
        "headline": "Confirm your email",
        "blocks": [
            {
                "type": "p",
                "text": (
                    f"Hi {user['name']}, click below to verify your ApplyAlter email address and start "
                    f"scanning jobs. This link expires in {VERIFY_HOURS} hours."
                ),
            },
            {"type": "button", "label": "Confirm my email", "url": link, "fallback": True},
        ],
    }
    mailer.send_auth_email(user["email"], "Confirm your email for ApplyAlter", f"""Hi {user['name']},

Welcome to ApplyAlter! Please confirm your email address:

{link}

The link expires in {VERIFY_HOURS} hours.
""", kind="verify", button=("Confirm my email", link), template=template)


def verify_email(conn, token: str) -> int:
    uid = db.use_auth_token(conn, security.hash_one_time_token(token), "verify")
    if uid is None:
        raise AccountError("This verification link is invalid or has expired. Send a new one from the app.")
    db.update_user(conn, uid, email_verified=1)
    return uid


def save_config(conn, user_id: int, cfg: dict) -> dict:
    cfg = validate_config(cfg)
    db.update_settings(conn, user_id, config_json=json.dumps(cfg))
    return cfg


def save_resume(
    conn,
    user_id: int,
    filename: str,
    text: str,
    file_bytes: bytes | None = None,
    file_mime: str | None = None,
) -> None:
    file_b64 = base64.b64encode(file_bytes).decode("ascii") if file_bytes else None
    db.update_settings(
        conn,
        user_id,
        resume_text=text,
        resume_name=filename,
        resume_json=None,
        resume_file_b64=file_b64,
        resume_file_mime=file_mime if file_b64 else None,
    )


def setup_mfa(conn, user_id: int) -> tuple[str, str]:
    """Generate and store a pending encrypted TOTP secret. Returns (base32_secret, otpauth_uri)."""
    user = db.user_by_id(conn, user_id)
    if not user:
        raise AccountError("User not found.")
    secret = security.new_totp_secret()
    db.update_user(conn, user_id, totp_secret=security.encrypt(secret), totp_enabled=0)
    return secret, security.totp_uri(secret, user["email"])


def enable_mfa(conn, user_id: int, code: str) -> None:
    user = db.user_auth_by_id(conn, user_id)
    if not user or not user["totp_secret"]:
        raise AccountError("Start 2FA setup first before verifying a code.")
    secret = security.decrypt(user["totp_secret"])
    if not security.verify_totp(secret, code):
        raise AccountError("Invalid 6-digit authenticator code.")
    db.update_user(conn, user_id, totp_enabled=1)


def disable_mfa(conn, user_id: int, password: str, code: str) -> None:
    user = db.user_auth_by_id(conn, user_id)
    if not user or not user["totp_enabled"]:
        raise AccountError("Two-factor authentication is not enabled.")
    # OAuth-only accounts have an unusable "!" password hash until a password is set.
    if not str(user["password_hash"] or "").startswith("!") and not security.verify_password(password, user["password_hash"]):
        raise AccountError("Wrong password.")
    secret = security.decrypt(user["totp_secret"])
    if not security.verify_totp(secret, code):
        raise AccountError("Invalid 6-digit authenticator code.")
    db.update_user(conn, user_id, totp_enabled=0, totp_secret=None)


def save_resume_builder(conn, user_id: int, resume_json: str, template: str, text: str,
                        filename: str = "Builder Resume") -> None:
    db.update_settings(
        conn,
        user_id,
        resume_json=resume_json,
        resume_template=template,
        resume_text=text,
        resume_name=filename,
        resume_file_b64=None,
        resume_file_mime=None,
    )


def _import_legacy_single_user_data(conn, user_id: int) -> None:
    """The first account inherits settings/resume from the old single-user setup, if present."""
    import yaml

    legacy_cfg = BASE_DIR / "config.yaml"
    if legacy_cfg.exists():
        try:
            cfg = yaml.safe_load(legacy_cfg.read_text(encoding="utf-8")) or {}
            # Keep search/source/AI preferences, but the profile belongs to whoever signs up.
            fresh = json.loads(db.settings(conn, user_id)["config_json"])
            cfg["profile"] = fresh["profile"]
            for k, v in fresh["ai"].items():  # settings added after the old file was written
                cfg.setdefault("ai", {}).setdefault(k, v)
            save_config(conn, user_id, cfg)
            log.info("Imported legacy config.yaml into the first account")
        except (ConfigError, yaml.YAMLError) as e:
            log.warning("Could not import legacy config.yaml: %s", e)
    for ext in (".pdf", ".md", ".txt"):
        p = BASE_DIR / f"resume{ext}"
        if p.exists():
            try:
                save_resume(conn, user_id, p.name, extract_text(p.name, p.read_bytes()))
                log.info("Imported legacy %s into the first account", p.name)
                break
            except ResumeError as e:
                log.warning("Could not import legacy %s: %s", p.name, e)
