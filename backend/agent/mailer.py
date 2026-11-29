"""Outgoing email over plain SMTP (works with Resend, Brevo, Amazon SES, Gmail, ...).

Set up in the admin panel (Admin -> Email & site): SMTP host, port (587 = STARTTLS, 465 = SSL), user, password,
"from" address, and the site's public address (used in email links). Older setups that put SMTP_* and APP_URL
in backend/.env keep working: those are used when the admin panel leaves a field empty.

Without an SMTP host, emails are written to the server log instead, so password reset and verification links
still work on a developer machine.
Sending happens on a background thread: requests never wait on the mail server, and response
times don't reveal whether an email address has an account.
"""
from __future__ import annotations

import logging
import os
import smtplib
import ssl
import threading
import time
from email.message import EmailMessage

log = logging.getLogger(__name__)

# Tests and the dev log read this instead of a real inbox.
OUTBOX: list[EmailMessage] = []
KEEP_IN_OUTBOX = 20


_CACHE: dict = {"key": None, "at": 0.0, "conf": None}
CACHE_SECONDS = 15


def reset_cache() -> None:
    _CACHE.update(key=None, at=0.0, conf=None)


def _conf() -> dict:
    """SMTP and site settings: the admin panel first, then backend/.env. Cached for a few seconds."""
    from . import db
    env = tuple(os.getenv(k) or "" for k in ("SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM",
                                               "APP_URL", "COOKIE_SECURE", "BREVO_API_KEY"))
    key = (str(db.DB_PATH), env)
    if _CACHE["conf"] is not None and _CACHE["key"] == key and time.monotonic() - _CACHE["at"] < CACHE_SECONDS:
        return _CACHE["conf"]
    s, k = {}, {}
    try:
        from . import platform_settings
        conn = db.connect()
        try:
            s, k = platform_settings.settings(conn), platform_settings.keys(conn)
        finally:
            conn.close()
    except Exception as e:  # noqa: BLE001 - email settings must never break a request
        log.warning("Couldn't read email settings: %s", e)
    conf = {
        "host": (s.get("smtp_host") or env[0]).strip(),
        "port": int((s.get("smtp_port") if s.get("smtp_host") else None) or env[1] or 587),
        "user": (s.get("smtp_user") or env[2]).strip(),
        "password": k.get("smtp_password") or env[3],
        "from": (s.get("smtp_from") or env[4]).strip(),
        "app_url": (s.get("app_url") or env[5] or "http://localhost:3000").strip().rstrip("/"),
        "app_url_configured": (s.get("app_url") or env[5]).strip().rstrip("/"),
        "cookie_secure": env[6].lower() == "true",
        "brevo_api_key": (k.get("brevo_api_key") or env[7]).strip(),
    }
    _CACHE.update(key=key, at=time.monotonic(), conf=conf)
    return conf


def is_configured() -> bool:
    c = _conf()
    return bool(c["brevo_api_key"] or c["host"])


def is_public_deployment() -> bool:
    """Served to the internet (HTTPS address or secure cookies), not a laptop. On a public site a missing
    SMTP setup must not quietly switch email verification off - that would let fake sign-ups use the
    platform's paid AI key."""
    c = _conf()
    return c["app_url"].startswith("https://") or c["cookie_secure"]


def app_url() -> str:
    return _conf()["app_url"]


def configured_app_url() -> str:
    """Explicit admin/env site address, or '' on an unconfigured local install."""
    return _conf()["app_url_configured"]


def _build(to: str, subject: str, text: str) -> EmailMessage:
    msg = EmailMessage()
    c = _conf()
    msg["From"] = c["from"] or c["user"] or "ApplyAlter <no-reply@localhost>"
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    return msg


def _deliver_brevo(msg: EmailMessage, api_key: str) -> str | None:
    """Send transactional email via Brevo HTTPS API (works even when outbound SMTP ports are blocked)."""
    import email.utils
    import requests

    sender_name, sender_email = email.utils.parseaddr(msg["From"] or "")
    if not sender_email or "@" not in sender_email:
        err = "Set a valid 'From address' (Email & site settings) for Brevo."
        log.warning("Brevo send aborted: %s", err)
        return err
    sender: dict[str, str] = {"email": sender_email}
    if sender_name:
        sender["name"] = sender_name
    to = [
        {"email": addr, **({"name": name} if name else {})}
        for name, addr in email.utils.getaddresses([msg["To"] or ""])
        if addr
    ]
    if not to:
        return "Recipient email address is missing."
    payload = {
        "sender": sender,
        "to": to,
        "subject": str(msg["Subject"] or ""),
        "textContent": msg.get_content(),
    }
    try:
        res = requests.post(
            "https://api.brevo.com/v3/smtp/email",
            json=payload,
            headers={"api-key": api_key, "accept": "application/json", "content-type": "application/json"},
            timeout=10,
        )
    except requests.RequestException as e:
        log.warning("Brevo API request failed: %s", e)
        return str(e)
    if 200 <= res.status_code < 300:
        return None
    try:
        detail = res.json().get("message") or res.text[:200]
    except ValueError:
        detail = res.text[:200]
    err = f"Brevo API ({res.status_code}): {detail}"
    log.warning("Brevo API rejected email to %s: %s", msg["To"], err)
    return err


def _deliver(msg: EmailMessage) -> str | None:
    """Send now. Returns None, or what went wrong (also logged)."""
    c = _conf()
    if c["brevo_api_key"]:
        return _deliver_brevo(msg, c["brevo_api_key"])
    host, port, user, password = c["host"], c["port"], c["user"], c["password"]
    try:
        if port == 465:
            server = smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=10)
        else:
            server = smtplib.SMTP(host, port, timeout=10)
            server.starttls(context=ssl.create_default_context())
        with server:
            if user:
                server.login(user, password or "")
            server.send_message(msg)
        log.info("Email sent to %s: %s", msg["To"], msg["Subject"])
        return None
    except (smtplib.SMTPException, OSError) as e:
        log.error("Email to %s failed (%s): %s", msg["To"], msg["Subject"], e)
        return f"{type(e).__name__}: {e}"


def send(to: str, subject: str, text: str, wait: bool = False) -> None:
    msg = _build(to, subject, text)
    OUTBOX.append(msg)
    del OUTBOX[:-KEEP_IN_OUTBOX]
    if not is_configured():
        log.warning("SMTP not configured - email NOT sent. To: %s | %s\n%s", to, subject, text)
        return
    if wait:
        _deliver(msg)
    else:
        threading.Thread(target=_deliver, args=(msg,), daemon=True).start()


def send_test(to: str) -> str | None:
    """Send a test email right away (admin panel). Returns None when the mail server accepted it."""
    if not is_configured():
        return "No Brevo API key or SMTP host is set."
    msg = _build(to, "ApplyAlter test email", "Email from ApplyAlter works. Password resets, confirmations and "
                 "daily job emails will reach your users.\n\n" + app_url())
    return _deliver(msg)
