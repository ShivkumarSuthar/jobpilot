"""Email verification via a 6-digit one-time code (OTP), typed inline on the signup card (no link tab-switching).

Mirrors agent/sms_otp.py:
  - Only an HMAC-SHA256 hash of the code is stored (table email_otps).
  - Expires in 10 minutes, max 5 wrong tries per code, 30s resend cooldown, 6/hr & 15/day per account.
  - Works live via Resend (mailer.send_auth_email). When email isn't configured on a local/non-public dev server,
    the code is written to the server log and OUTBOX so the inline OTP flow can be tested without a key.
"""
from __future__ import annotations

import hmac
import logging
import re
import secrets
from datetime import datetime, timedelta

from . import APP_ENV, db, email_check, mailer, security

log = logging.getLogger(__name__)

CODE_MINUTES = 10
RESEND_SECONDS = 30
MAX_PER_HOUR = 6
MAX_PER_DAY = 15
MAX_TRIES = 5
KEEP_MINUTES = 3  # a code with less time left than this is replaced when the popup opens

OUTBOX: list[tuple[str, str, str]] = []  # (email, code, sent_at) in local dev mode only
KEEP_IN_OUTBOX = 20


class EmailOtpError(ValueError):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def dev_allowed() -> bool:
    return APP_ENV != "production" and not mailer.is_public_deployment()


def _hash(user_id: int, email: str, code: str) -> str:
    return security.keyed_hash("email-otp", f"{user_id}|{email.strip().lower()}|{code}")


def _ago(**kw) -> str:
    return (datetime.now() - timedelta(**kw)).isoformat(timespec="seconds")


def _check_limit(conn, user_id: int) -> None:
    count = lambda since: conn.execute(  # noqa: E731
        "SELECT COUNT(*) FROM email_otps WHERE user_id = ? AND created_at >= ?", (user_id, since)).fetchone()[0]
    if count(_ago(hours=1)) >= MAX_PER_HOUR or count(_ago(days=1)) >= MAX_PER_DAY:
        raise EmailOtpError("Too many codes requested. Please try again in an hour.", 429)


def _no_new_code(conn, user_id: int, email: str) -> bool:
    """The popup needs no new email: the last code still works, or it bounced (a second one would come back too, and the
    popup then asks for the right address)."""
    state = status(conn, user_id)["state"]
    if state in ("failed", "bounced"):
        return state == "bounced"
    otp = conn.execute("SELECT expires_at, attempts FROM email_otps WHERE user_id = ? AND email = ? AND used = 0 "
                       "ORDER BY id DESC LIMIT 1", (user_id, email)).fetchone()
    if not otp or otp["attempts"] >= MAX_TRIES:
        return False
    return datetime.fromisoformat(otp["expires_at"]) >= datetime.now() + timedelta(minutes=KEEP_MINUTES)


def send(conn, user_id: int, *, bypass_cooldown: bool = False, keep: bool = False) -> dict:
    """Create and send a fresh 6-digit verification code to the account's email address.
    keep: the verify popup just opened. A code that still works stays, so opening it twice isn't two emails."""
    user = db.user_by_id(conn, user_id)
    if not user:
        raise EmailOtpError("Account not found.", 404)
    if user["email_verified"]:
        return {"ok": True, "already_verified": True, "email": user["email"], "resend_in": 0}

    email = (user["email"] or "").strip().lower()
    if keep and _no_new_code(conn, user_id, email):
        return {"ok": True, "email": email, "resend_in": 0, "kept": True}
    if not bypass_cooldown:
        last = conn.execute(
            "SELECT created_at FROM email_otps WHERE user_id = ? ORDER BY id DESC LIMIT 1",
            (user_id,),
        ).fetchone()
        if last:
            wait = RESEND_SECONDS - int((datetime.now() - datetime.fromisoformat(last["created_at"])).total_seconds())
            if wait > 0:
                raise EmailOtpError(f"Please wait {wait} seconds before asking for a new code.", 429)

    _check_limit(conn, user_id)

    code = f"{secrets.randbelow(10**6):06d}"
    now = datetime.now()
    conn.execute("UPDATE email_otps SET used = 1 WHERE user_id = ? AND used = 0", (user_id,))
    cur = conn.execute(
        "INSERT INTO email_otps (user_id, email, code_hash, created_at, expires_at) VALUES (?,?,?,?,?) RETURNING id",
        (
            user_id,
            email,
            _hash(user_id, email, code),
            now.isoformat(timespec="seconds"),
            (now + timedelta(minutes=CODE_MINUTES)).isoformat(timespec="seconds"),
        ),
    )
    conn.execute("DELETE FROM email_otps WHERE created_at < ?", (_ago(days=2),))
    otp_id = cur.fetchone()[0]
    conn.commit()

    if not mailer.auth_can_send():  # sending happens in the background, so a missing sender must be caught here
        if dev_allowed():
            log.warning("EMAIL_OTP_DEV: code for %s is %s (not sent)", email, code)
            OUTBOX.append((email, code, now.isoformat(timespec="seconds")))
            del OUTBOX[:-KEEP_IN_OUTBOX]
            return {
                "ok": True,
                "email": email,
                "resend_in": RESEND_SECONDS,
                "expires_in": CODE_MINUTES * 60,
                "channel": "dev",
            }
        conn.execute("UPDATE email_otps SET used = 1 WHERE id = ?", (otp_id,))
        conn.commit()
        mailer.tell_admins("Email isn't set up on this server (key or sender missing).")
        raise EmailOtpError("Email isn't set up on this server yet. Please try again later.", 503)

    template = {
        "headline": "Verify your email",
        "blocks": [
            {
                "type": "p",
                "text": f"Hi {user['name'] or 'there'}, enter this 6-digit code in ApplyAlter to verify your email and unlock your free welcome Sparks:",
            },
            {"type": "otp", "text": code},
            {
                "type": "muted",
                "text": f"This code works once and expires in {CODE_MINUTES} minutes. Didn't create an account? Ignore this email.",
            },
        ],
    }
    try:
        mailer.send_auth_email(
            email,
            f"{code} is your ApplyAlter verification code",
            f"Hi {user['name'] or 'there'},\n\nYour ApplyAlter verification code: {code}\n\n"
            f"It works once and expires in {CODE_MINUTES} minutes. If you didn't sign up, ignore this email.",
            kind="verify_otp",
            template=template,
        )
    except Exception as e:
        conn.execute("UPDATE email_otps SET used = 1 WHERE id = ?", (otp_id,))
        conn.commit()
        log.warning("email.otp_send_failed user=%s err=%s", user_id, type(e).__name__)
        raise EmailOtpError("Could not send the verification email. Please try again in a moment.", 502) from e

    log.info("email.otp_sent user=%s", user_id)
    return {
        "ok": True,
        "email": email,
        "resend_in": RESEND_SECONDS,
        "expires_in": CODE_MINUTES * 60,
        "channel": "email",
    }


def change_email(conn, user_id: int, new_email: str, *, sure: bool | None = None) -> dict:
    """Correct the address of an account that hasn't confirmed one yet, and send the code there. The same account
    stays (no second one is left behind); links and codes sent to the wrong address stop working."""
    from . import account

    user = db.user_by_id(conn, user_id)
    if not user:
        raise EmailOtpError("Account not found.", 404)
    if user["email_verified"]:
        raise EmailOtpError("Your email is already confirmed.")
    new, old = new_email.strip().lower(), (user["email"] or "").strip().lower()
    if not account.EMAIL_RE.match(new):
        raise EmailOtpError("Enter a valid email address.")
    if new != old:
        taken = db.user_by_email(conn, new)
        if taken and taken["id"] != user_id:
            raise EmailOtpError("An account with this email already exists. Log in instead.")
        if wrong := email_check.problem(new, sure=sure, will_send=mailer.auth_configured()):
            raise EmailOtpError(wrong)
        _check_limit(conn, user_id)  # before the change: no new address without a code on its way
        fields = {"email": new}
        if user["name"] == account._name_from_email(old):  # we made the name from the wrong address
            fields["name"] = account._name_from_email(new)
        try:
            db.update_user(conn, user_id, **fields)
        except Exception as e:  # the same address was taken a moment ago (unique in the database)
            conn.rollback()
            if not db.user_by_email(conn, new):
                raise
            raise EmailOtpError("An account with this email already exists. Log in instead.") from e
        conn.execute("DELETE FROM auth_tokens WHERE user_id = ?", (user_id,))
        conn.execute("UPDATE email_otps SET used = 1 WHERE user_id = ? AND used = 0", (user_id,))
        conn.commit()
    return send(conn, user_id, bypass_cooldown=new != old)


def status(conn, user_id: int) -> dict:
    """What became of the newest code: waiting / sent / delivered / failed (our side) / bounced (their address) /
    verified. The code screen asks this, because sending happens in the background and a bounce comes later."""
    user = db.user_by_id(conn, user_id)
    if not user:
        raise EmailOtpError("Account not found.", 404)
    if user["email_verified"]:
        return {"state": "verified"}
    email = (user["email"] or "").strip().lower()
    otp = conn.execute("SELECT created_at, used FROM email_otps WHERE user_id = ? AND email = ? ORDER BY id DESC LIMIT 1",
                       (user_id, email)).fetchone()
    if not otp:
        return {"state": "failed"}
    mail = conn.execute("SELECT status, delivery FROM email_queue WHERE kind = 'verify_otp' AND to_email = ? "
                        "AND created_at >= ? ORDER BY id DESC LIMIT 1", (email, otp["created_at"])).fetchone()
    if not mail:  # still on its way out, or refused before sending (send() then marks the code used)
        return {"state": "failed" if otp["used"] else "waiting"}
    if mail["status"] == "failed" or mail["delivery"] == "failed":
        return {"state": "failed"}
    if mail["delivery"] == "bounced":
        return {"state": "bounced"}
    return {"state": "delivered" if mail["delivery"] in ("delivered", "complained") else "sent"}


def verify(conn, user_id: int, raw_code: str) -> bool:
    """Verify the user's latest 6-digit email OTP. Marks email_verified=1 and unlocks welcome Sparks via _me."""
    from . import account

    user = db.user_by_id(conn, user_id)
    if not user:
        raise EmailOtpError("Account not found.", 404)
    if user["email_verified"]:
        return True

    code = re.sub(r"\D", "", raw_code or "")
    if len(code) != 6:
        raise EmailOtpError("Enter the 6-digit code from your email.")

    email = (user["email"] or "").strip().lower()
    row = conn.execute(
        "SELECT id, code_hash, expires_at, attempts FROM email_otps "
        "WHERE user_id = ? AND email = ? AND used = 0 ORDER BY id DESC LIMIT 1",
        (user_id, email),
    ).fetchone()
    if not row:
        raise EmailOtpError("No active code found. Tap 'Resend code' to get a new one.")
    if datetime.fromisoformat(row["expires_at"]) < datetime.now():
        conn.execute("UPDATE email_otps SET used = 1 WHERE id = ?", (row["id"],))
        conn.commit()
        raise EmailOtpError("This code has expired. Tap 'Resend code' to get a new one.")
    if row["attempts"] >= MAX_TRIES:
        conn.execute("UPDATE email_otps SET used = 1 WHERE id = ?", (row["id"],))
        conn.commit()
        raise EmailOtpError("Too many wrong attempts. Tap 'Resend code' to get a new one.", 429)

    if not hmac.compare_digest(row["code_hash"], _hash(user_id, email, code)):
        attempts = row["attempts"] + 1
        conn.execute(
            "UPDATE email_otps SET attempts = ?, used = ? WHERE id = ?",
            (attempts, 1 if attempts >= MAX_TRIES else 0, row["id"]),
        )
        conn.commit()
        left = MAX_TRIES - attempts
        if left <= 0:
            raise EmailOtpError("Too many wrong attempts. Tap 'Resend code' to get a new one.", 429)
        raise EmailOtpError(f"Incorrect code. {left} {'try' if left == 1 else 'tries'} left.")

    conn.execute("UPDATE email_otps SET used = 1 WHERE id = ?", (row["id"],))
    db.update_user(conn, user_id, email_verified=1)
    account._joined_before_phone_checks(conn, user_id)
    account.send_welcome(conn, user_id)
    updated = db.user_by_id(conn, user_id)
    if updated and updated["role"] != "admin" and updated["email"] in account.admin_emails():
        conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user_id,))
        conn.commit()
    return True
