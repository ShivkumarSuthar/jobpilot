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

from . import APP_ENV, db, email_check, mailer, platform_settings, security
from .config import ConfigError, blank_template_search, default_config, fill_defaults, validate_config
from .paths import BASE_DIR
from .resume import ResumeError, extract_text

log = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 8

# The "Last updated" dates on the website's /terms and /privacy pages: what a new account agrees to. Change them
# together with the pages (test_terms_consent checks).
TERMS_VERSION = "30 November 2026"
PRIVACY_VERSION = "1 January 2027"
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
    verification_required: bool = False  # a check (phone, else email) is on and can actually be done
    # passed that check (phone mode: verified number or still in the grace period; else: email confirmed)
    identity_verified: bool = True
    phone_verified: bool = False
    email_required: bool = False         # the daily search needs a confirmed email here (it can be confirmed)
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


def _name_from_email(email: str) -> str:
    local = re.sub(r"[._-]+", " ", email.split("@", 1)[0]).strip()
    return local.title()[:100] if local else "Candidate"


def record_terms(conn, uid: int, source: str) -> None:
    """Keep the proof that this person agreed to the Terms and Privacy Policy, and to which version."""
    conn.execute("INSERT INTO terms_consents (user_id, source, terms_version, privacy_version, created_at) "
                 "VALUES (?, ?, ?, ?, ?)",
                 (uid, source, TERMS_VERSION, PRIVACY_VERSION, datetime.now().isoformat(timespec="seconds")))
    conn.commit()


def login_step(conn, email: str, *, email_sure: bool | None = None) -> str:
    """The one form for everybody asks for the email first: what comes next? "password" (has an account), "google" (made
    with Google, never set a password) or "new" (choose a password). Sign-up always told whether an address is taken, so
    this gives away nothing more; the route limits how many can be asked. A disabled account is told at the log-in."""
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise AccountError("Enter a valid email address.")
    row = conn.execute("SELECT password_hash FROM users WHERE email = ?", (email,)).fetchone()
    if row:
        return "google" if str(row["password_hash"] or "").startswith("!") else "password"
    # Everything that would refuse the sign-up is said here, before they think of a password.
    if wrong := email_check.problem(email, sure=email_sure, will_send=mailer.auth_configured()):
        raise AccountError(wrong)
    if email not in admin_emails() and not platform_settings.settings(conn)["signup_open"]:
        raise AccountError("New signups are closed. Ask the admin for access.")
    return "new"


def signup(conn, email: str, name: str, password: str, *, email_sure: bool | None = None) -> int:
    email = email.strip().lower()
    if not EMAIL_RE.match(email):
        raise AccountError("Enter a valid email address.")
    clean_name = (name or "").strip() or _name_from_email(email)
    if len(password) < MIN_PASSWORD:
        raise AccountError(f"Password must be at least {MIN_PASSWORD} characters.")
    if db.user_by_email(conn, email):
        raise AccountError("An account with this email already exists. Log in instead.")
    if wrong := email_check.problem(email, sure=email_sure, will_send=mailer.auth_configured()):
        raise AccountError(wrong)

    first_user = db.count_users(conn) == 0
    # Admin is never automatic (not even for the first account): only the owner's addresses in ADMIN_EMAILS,
    # people an admin promotes on the Admin page, or `npm run admin -- add <email>` on the server.
    owner_address = email in admin_emails()
    # The address alone proves nothing: whoever signs up first could claim it. Admin right away only when the
    # address can't be confirmed by email anyway (see _trust_admin_address); otherwise after the link is opened.
    make_admin = owner_address and _trust_admin_address(conn)
    if not owner_address and not platform_settings.settings(conn)["signup_open"]:
        raise AccountError("New signups are closed. Ask the admin for access.")
    verified_by_default = make_admin or (_skip_local_verification() and not mailer.auth_configured())
    uid = db.create_user(conn, email, clean_name, security.hash_password(password), default_config(clean_name),
                         role="admin" if make_admin else "user", email_verified=verified_by_default)
    if first_user:
        _import_legacy_single_user_data(conn, uid)
    if verified_by_default:
        _joined_before_phone_checks(conn, uid)
    if not verified_by_default:
        from . import email_otp

        try:
            email_otp.send(conn, uid, bypass_cooldown=True)
        except email_otp.EmailOtpError:
            pass  # signup still succeeds; the inline OTP card lets the user tap Resend
    return uid


# ------------------------------------------------------------------ first steps before the app opens
VERIFY_FIRST_MSG = "Confirm your email first: enter the 6-digit verification code we sent to your email."
VERIFY_PHONE_MSG = "Verify your mobile number first: open ApplyAlter and enter the code we send you by SMS."
PHONE_ROLLOUT_KEY = "phone_rollout"  # {"deadline": iso, "started_at": iso}: when joined-before users must verify


def gate_message(step: str) -> str:
    return VERIFY_PHONE_MSG if step == "verify_phone" else VERIFY_FIRST_MSG


def phone_mode(conn) -> bool:
    """The check before the app opens is the mobile number (SMS code), not the email link: the admin setting is
    on and SMS codes can be sent (MSG91 set up). Until then the email check below stays, as before.
    Locally it is skipped like email, unless SMS dev mode is on (SMS_OTP_DEV or Admin -> Site) to try the flow."""
    from . import sms_otp  # late import: sms_otp imports platform_settings, mailer

    if not platform_settings.settings(conn)["require_phone_verification"] or not sms_otp.configured(conn):
        return False
    return not _skip_local_verification() or sms_otp.dev_mode(conn)


def phone_rollout(conn) -> dict | None:
    return db.get_setting(conn, PHONE_ROLLOUT_KEY) or None


def phone_skip_until(conn, user) -> str | None:
    """Joined before phone checks: may skip the number until the rollout deadline. Returns "" while the admin
    hasn't started the rollout (no deadline yet: skippable), the deadline while it runs, None when not skippable."""
    if not user["phone_legacy"] or user["phone_verified"]:
        return None
    r = phone_rollout(conn)
    if not r:
        return ""
    return r["deadline"] if r["deadline"] > datetime.now().isoformat(timespec="seconds") else None


def gate(conn, user) -> str | None:
    """What a user must do before using the app: 'verify_phone', 'verify_email', or None = nothing.
    Admins are never stopped.
    Phone mode (MSG91 set up): a verified mobile number; people who joined before may skip it until the deadline
    (phone_skip_until). The number keeps bots from collecting welcome Sparks and spending the platform's AI key.
    Otherwise email: required when it can be sent (the account channel, Resend, is set up), and always on a public
    site, where a missing email setup must not let unconfirmed sign-ups in. Set it up before opening signups."""
    if user["role"] == "admin":
        return None
    plat = platform_settings.settings(conn)
    if (plat["require_email_verification"] and not user["email_verified"]
            and (mailer.auth_configured() or mailer.is_public_deployment())):
        return "verify_email"
    if phone_mode(conn):
        if user["phone_verified"] or phone_skip_until(conn, user) is not None:
            return None
        return "verify_phone"
    if _skip_local_verification():
        return None
    return None


def phone_prompt(conn, user) -> dict | None:
    """For a user the gate lets through without a number: ask (skippable), with the deadline if there is one."""
    if user["role"] == "admin" or user["phone_verified"] or not phone_mode(conn):
        return None
    until = phone_skip_until(conn, user)
    return None if until is None else {"deadline": until or None}


def email_required(conn) -> bool:
    """Can an email be confirmed here, so that the daily search may ask for it? (Locally, nobody could.)"""
    return not _skip_local_verification() and (mailer.auth_configured() or mailer.is_public_deployment())


def daily_needs_email(conn, user) -> bool:
    """The daily search (and its emails) waits for a confirmed email address."""
    return not user["email_verified"] and email_required(conn)


def completion(conn, user, setup: dict) -> dict:
    """Profile completion for the progress bar: {"percent", "items": [{key, label, done}]}. 100% needs a confirmed
    email (and a verified mobile number once SMS codes are on)."""
    items = []
    if phone_mode(conn) or user["phone_verified"]:
        items.append(("phone", "Verify your mobile number", bool(user["phone_verified"])))
    if email_required(conn) or user["email_verified"]:
        items.append(("email", "Confirm your email", bool(user["email_verified"])))
    items += [("resume", "Add your resume", bool(setup.get("resume"))),
              ("target_role", "Choose the jobs you want", bool(setup.get("target_role"))),
              ("apply_profile", "Fill your apply profile", bool(setup.get("apply_profile")))]
    done = sum(1 for _, _, d in items if d)
    return {"percent": round(100 * done / len(items)) if items else 100,
            "items": [{"key": k, "label": label, "done": d} for k, label, d in items]}


def choose_free_plan(conn, user_id: int) -> None:
    db.update_user(conn, user_id, plan_chosen=1)


def _trust_admin_address(conn) -> bool:
    """May an ADMIN_EMAILS address become admin without opening a confirmation link?
    - Email can be sent: no, it must be confirmed like any other address.
    - A local install (not served over HTTPS): yes, the server owner's setting is trusted.
    - A public site without email set up: only while there is no admin yet, so the owner can get in once,
      and nobody can claim a second owner address later."""
    if mailer.auth_configured():
        return False
    if not mailer.is_public_deployment():
        return True
    return conn.execute("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").fetchone() is None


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
    verified = user["email_verified"] or _trust_admin_address(conn) or _skip_local_verification()
    if user["role"] != "admin" and verified and user["email"] in admin_emails():
        conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user["id"],))
        conn.commit()
    return user["id"]


def oauth_login(conn, email: str, name: str) -> tuple[int, bool]:
    """Log in (or sign up) with an email a provider (Google) verified. (user id, is new).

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
            # Someone may have signed up with this address before its owner (who now proves it through the
            # provider): drop that password and log out every session, so only the real owner keeps access.
            db.update_user(conn, user["id"], email_verified=1, password_hash="!" + secrets.token_hex(16),
                           session_epoch=(user["session_epoch"] or 0) + 1)
            send_welcome(conn, user["id"])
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
    _joined_before_phone_checks(conn, uid)
    send_welcome(conn, uid)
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
    db.delete_user(conn, user_id)  # the rest cascades (foreign keys); payments stay, unlinked
    conn.commit()


def export_data(conn, user_id: int) -> dict:
    """Everything stored about this user, as JSON."""
    def rows(q):
        return [dict(r) for r in conn.execute(q, (user_id,))]

    user = dict(db.user_by_id(conn, user_id))
    for k in ("password_hash", "session_epoch", "totp_secret"):
        user.pop(k, None)
    s = dict(db.settings(conn, user_id, include_file=True) or {})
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
        "email_consents": rows("SELECT yes, source, wording, created_at FROM email_consents WHERE user_id = ? ORDER BY id"),
        "terms_consents": rows("SELECT source, terms_version, privacy_version, created_at FROM terms_consents "
                               "WHERE user_id = ? ORDER BY id"),
        "auto_emails": rows("SELECT r.subject, a.sent_at, a.reason, a.note, a.replied_at FROM auto_email_sends a "
                            "JOIN auto_email_rules r ON r.id = a.rule_id WHERE a.user_id = ? ORDER BY a.id"),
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
        "linkedin_people": rows("SELECT job_id, url, name, headline, tag, status, asked, with_note, sent_at, status_at, "
                                "checked_at FROM outreach WHERE user_id = ? ORDER BY id"),
        "feedback": rows("SELECT rating, body, public_ok, display_name, role_label, status, created_at FROM feedback "
                         "WHERE user_id = ? AND rating IS NOT NULL ORDER BY id"),
        # how they used the product (agent/activity.py): the privacy page lists it, so the export holds it too
        "activity_visits": rows("SELECT client, started_at, last_at, active_seconds, views, actions FROM user_sessions "
                                "WHERE user_id = ? ORDER BY id"),
        "activity_events": rows("SELECT client, event, page, detail, created_at FROM user_events WHERE user_id = ? "
                                "ORDER BY id"),
    }


def context(conn, user_id: int) -> UserContext:
    s = db.settings(conn, user_id)
    u = db.user_by_id(conn, user_id)
    plat = platform_settings.settings(conn)
    pm = phone_mode(conn)
    email_check = (bool(plat["require_email_verification"]) and not _skip_local_verification()
                   and (mailer.auth_configured() or mailer.is_public_deployment()))
    if not u or u["role"] == "admin":
        identity = True
    elif pm:
        identity = bool(u["phone_verified"]) or phone_skip_until(conn, u) is not None
    else:
        identity = bool(u["email_verified"])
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
        verification_required=pm or email_check,
        identity_verified=identity,
        phone_verified=bool(u["phone_verified"]) if u else False,
        email_required=email_required(conn),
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
    if not user["email_verified"]:
        send_welcome(conn, uid)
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
            {"type": "otp", "text": code},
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
    if not user["email_verified"]:
        send_welcome(conn, user_id)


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
                    f"Hi {user['name']}, press the button to confirm this is your email address. We send your "
                    f"daily job list here. The link works for {VERIFY_HOURS} hours."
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


def send_welcome(conn, user_id: int) -> None:
    """The welcome email, once per account: call it only when the address has just been proven (an address never
    goes back to unconfirmed). Never raises: a mail problem must not break confirming or logging in."""
    from . import coins  # here, so accounts don't need the coins module to load
    try:
        if not mailer.general_configured():
            return
        user = db.user_by_id(conn, user_id)
        cfg = coins.config(conn)
        app = mailer.app_url()
        intro = "Your account is ready. Add your resume, tell us the role you want, and we'll look for new jobs every day."
        cta = ("Add my resume", f"{app}/score")
        steps = [
            ("Add your resume", "Upload a PDF or Word file. We read your skills from it.", "", ""),
            ("Choose the role you want", "Set your job title and cities, so the search fits you.",
             "Set my role", f"{app}/settings"),
            ("Get new jobs every day", "We check job boards and company career pages daily, and email you the ones that "
                                       "match your skills. You decide where to apply.", "", ""),
        ]
        sparks = None
        if cfg["signup_coins"] > 0:
            locked = gate(conn, user) == "verify_phone"
            sparks = {"count": cfg["signup_coins"],
                      "text": ("Verify your mobile number in the app to get them. " if locked else "")
                              + "Sparks pay for AI work on a job you like:",
                      "costs": [(label, cfg["rates"][k]) for k, label in (
                          ("score", "AI match score"), ("cover_letter", "Cover letter"),
                          ("resume", "Resume tailored to the job"))]}
        off = f"You can change or turn off the daily search in Settings: {app}/settings"
        lines = [f"Hi {user['name']}, welcome to ApplyAlter.", "Don't get applied, get shortlisted.", intro,
                 "\n".join(f"{n}. {title}: {body}" for n, (title, body, _, _) in enumerate(steps, 1))]
        if sparks:
            lines.append(f"{sparks['count']} free sparks. {sparks['text']}\n"
                         + "\n".join(f"- {what}: {n}" for what, n in sparks["costs"]))
        lines += [f"{cta[0]}: {cta[1]}", off]
        mailer.send_general_email(
            user["email"], "Welcome to ApplyAlter: start with your resume", "\n\n".join(lines) + "\n",
            kind="welcome", button=cta,
            template={"layout": "welcome", "name": user["name"], "intro": intro, "cta": cta, "steps": steps,
                      "sparks": sparks, "preview": "Two quick steps, then new matching jobs every day."})
    except Exception:  # noqa: BLE001
        log.exception("Welcome email failed for user %s", user_id)


def _joined_before_phone_checks(conn, uid: int) -> None:
    """Confirmed the email while SMS codes weren't on yet: counts as joined before phone checks (grace period)."""
    if not phone_mode(conn):
        db.update_user(conn, uid, phone_legacy=1)


def verify_email(conn, token: str) -> int:
    uid = db.use_auth_token(conn, security.hash_one_time_token(token), "verify")
    if uid is None:
        raise AccountError("This verification link is invalid or has expired. Send a new one from the app.")
    before = db.user_by_id(conn, uid)
    db.update_user(conn, uid, email_verified=1)
    _joined_before_phone_checks(conn, uid)
    if before and not before["email_verified"]:  # a second link opened later sends nothing
        send_welcome(conn, uid)
    user = db.user_by_id(conn, uid)
    if user and user["role"] != "admin" and user["email"] in admin_emails():
        conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (uid,))  # the owner proved the address
        conn.commit()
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
    """Generate and store a pending encrypted TOTP secret. Returns (base32_secret, otpauth_uri).
    Refused while 2FA is on: otherwise a stolen session could switch 2FA off just by starting a new setup."""
    user = db.user_auth_by_id(conn, user_id)
    if not user:
        raise AccountError("User not found.")
    if user["totp_enabled"]:
        raise AccountError("Two-factor authentication is already on. Turn it off first to move it to a new app.")
    secret = security.new_totp_secret()
    db.update_user(conn, user_id, totp_secret=security.encrypt(secret), totp_enabled=0,
                   totp_last_step=None, mfa_recovery=None)
    return secret, security.totp_uri(secret, user["email"])


def _recovery_hashes(user) -> list[str]:
    try:
        hashes = json.loads(user["mfa_recovery"] or "[]")
    except (TypeError, ValueError):
        return []
    return [h for h in hashes if isinstance(h, str)] if isinstance(hashes, list) else []


def recovery_codes_left(conn, user_id: int) -> int:
    user = db.user_auth_by_id(conn, user_id)
    return len(_recovery_hashes(user)) if user and user["totp_enabled"] else 0


def _use_totp(conn, user, code: str) -> bool:
    """A valid authenticator code that was not used before. The step is saved with a conditional UPDATE,
    so two requests racing with the same code can't both pass."""
    step = security.match_totp_step(security.decrypt(user["totp_secret"]), code)
    if step is None:
        return False
    cur = conn.execute(
        "UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)",
        (step, user["id"], step),
    )
    conn.commit()
    return bool(cur.rowcount)


def _use_recovery_code(conn, user, code: str) -> bool:
    """Spend one recovery code. The list is replaced only if nobody changed it meanwhile."""
    if len(security.normalize_recovery_code(code)) != 8:
        return False
    hashes = _recovery_hashes(user)
    wanted = security.hash_recovery_code(code)
    if not any(secrets.compare_digest(h, wanted) for h in hashes):
        return False
    cur = conn.execute("UPDATE users SET mfa_recovery = ? WHERE id = ? AND mfa_recovery = ?",
                       (json.dumps([h for h in hashes if h != wanted]), user["id"], user["mfa_recovery"]))
    conn.commit()
    return bool(cur.rowcount)


def check_second_factor(conn, user_id: int, code: str, *, allow_recovery: bool = True) -> str | None:
    """'totp' or 'recovery' when the code is accepted (and now used up), else None."""
    user = db.user_auth_by_id(conn, user_id)
    if not user or not user["totp_enabled"] or not user["totp_secret"] or not code:
        return None
    if _use_totp(conn, user, code):
        return "totp"
    if allow_recovery and _use_recovery_code(conn, user, code):
        return "recovery"
    return None


def _new_recovery_codes(conn, user_id: int) -> list[str]:
    codes = security.new_recovery_codes()
    db.update_user(conn, user_id, mfa_recovery=json.dumps([security.hash_recovery_code(c) for c in codes]))
    return codes


def enable_mfa(conn, user_id: int, code: str) -> list[str]:
    """Turn 2FA on after a first valid code. Returns 10 one-time recovery codes, shown to the user once."""
    user = db.user_auth_by_id(conn, user_id)
    if not user or not user["totp_secret"]:
        raise AccountError("Start 2FA setup first before verifying a code.")
    if user["totp_enabled"]:
        raise AccountError("Two-factor authentication is already on.")
    if not _use_totp(conn, user, code):
        raise AccountError("Invalid 6-digit authenticator code.")
    db.update_user(conn, user_id, totp_enabled=1)
    return _new_recovery_codes(conn, user_id)


def regenerate_recovery_codes(conn, user_id: int, code: str) -> list[str]:
    """Fresh recovery codes (the old ones stop working). Needs a current authenticator code."""
    user = db.user_auth_by_id(conn, user_id)
    if not user or not user["totp_enabled"]:
        raise AccountError("Two-factor authentication is not enabled.")
    if not _use_totp(conn, user, code):
        raise AccountError("Invalid 6-digit authenticator code.")
    return _new_recovery_codes(conn, user_id)


def disable_mfa(conn, user_id: int, password: str, code: str) -> None:
    user = db.user_auth_by_id(conn, user_id)
    if not user or not user["totp_enabled"]:
        raise AccountError("Two-factor authentication is not enabled.")
    # OAuth-only accounts have an unusable "!" password hash until a password is set.
    if not str(user["password_hash"] or "").startswith("!") and not security.verify_password(password, user["password_hash"]):
        raise AccountError("Wrong password.")
    if not check_second_factor(conn, user_id, code):
        raise AccountError("Invalid authenticator or recovery code.")
    db.update_user(conn, user_id, totp_enabled=0, totp_secret=None, totp_last_step=None, mfa_recovery=None)


def send_mfa_lockout_notice(conn, user_id: int) -> None:
    """10 wrong 2-step codes in a day: whoever tries has the password. Tell the owner to change it."""
    user = db.user_by_id(conn, user_id)
    if not user or not user["email"]:
        return
    mailer.send_auth_email(user["email"], "Someone is trying to log in to your ApplyAlter account", f"""Hi {user['name']},

Someone entered your password correctly but got the 2-step login code wrong 10 times today, so code logins are
stopped until tomorrow.

If this was not you, change your password now: your password is known to someone else.""",
                           kind="mfa_lockout", button=("Change your password", f"{mailer.app_url()}/forgot-password"))


def uses_mfa(auth) -> bool:
    """Asks for the authenticator code at login. 2-step login is for admin accounts only (decided 2026-12-24: for
    job seekers it was friction with no real benefit); a user's old setup is cleared by db._migrate, and one left
    on an account that stopped being admin is simply not asked for."""
    return bool(auth and auth["role"] == "admin" and auth["totp_enabled"] and auth["totp_secret"])


def admin_mfa_enforced(conn) -> bool:
    """Admins must use 2FA: on by default (Admin -> settings), and only on the live site (https or production),
    so a local install and the tests work without an authenticator app."""
    if not platform_settings.settings(conn).get("admin_mfa_required", True):
        return False
    return APP_ENV == "production" or mailer.is_public_deployment()


def admin_needs_mfa(conn, user) -> bool:
    """An admin who must set up 2FA before the admin panel and admin APIs open."""
    return bool(user and user["role"] == "admin" and not user["totp_enabled"] and admin_mfa_enforced(conn))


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
