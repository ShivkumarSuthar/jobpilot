"""Outgoing email over plain SMTP (works with Resend, Brevo, Amazon SES, Gmail, ...).

Configure in backend/.env:
  SMTP_HOST, SMTP_PORT (587 = STARTTLS, 465 = SSL), SMTP_USER, SMTP_PASSWORD, SMTP_FROM
  APP_URL  - public address of the web app, used in email links (default http://localhost:3000)

Without SMTP_HOST, emails are written to the server log instead, so password reset and
verification links still work on a developer machine.
Sending happens on a background thread: requests never wait on the mail server, and response
times don't reveal whether an email address has an account.
"""
from __future__ import annotations

import logging
import os
import smtplib
import ssl
import threading
from email.message import EmailMessage

log = logging.getLogger(__name__)

# Tests and the dev log read this instead of a real inbox.
OUTBOX: list[EmailMessage] = []
KEEP_IN_OUTBOX = 20


def is_configured() -> bool:
    return bool(os.getenv("SMTP_HOST"))


def is_public_deployment() -> bool:
    """Served to the internet (HTTPS address or secure cookies), not a laptop. On a public site a missing
    SMTP setup must not quietly switch email verification off - that would let fake sign-ups use the
    platform's paid AI key."""
    return app_url().startswith("https://") or os.getenv("COOKIE_SECURE", "false").lower() == "true"


def app_url() -> str:
    return (os.getenv("APP_URL") or "http://localhost:3000").rstrip("/")


def _build(to: str, subject: str, text: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "JobPilot <no-reply@localhost>"
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    return msg


def _deliver(msg: EmailMessage) -> None:
    host, port = os.getenv("SMTP_HOST", ""), int(os.getenv("SMTP_PORT") or 587)
    user, password = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
    try:
        if port == 465:
            server = smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=20)
        else:
            server = smtplib.SMTP(host, port, timeout=20)
            server.starttls(context=ssl.create_default_context())
        with server:
            if user:
                server.login(user, password or "")
            server.send_message(msg)
        log.info("Email sent to %s: %s", msg["To"], msg["Subject"])
    except (smtplib.SMTPException, OSError) as e:
        log.error("Email to %s failed (%s): %s", msg["To"], msg["Subject"], e)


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
