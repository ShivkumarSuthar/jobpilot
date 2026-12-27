"""Outgoing email, on two separate channels that never stand in for each other.

  AUTH     sign-up confirmation, password reset, and the automated alerts the system sends to admins.
           Goes through Resend (HTTPS API) from the no-reply sender, e.g. ApplyAlter <no-reply@applyalter.in>.
           Nobody reads replies to this address, so these emails carry no Reply-To. Sent at once (a reset link
           can't wait for tomorrow), and recorded without the body: the body holds a one-time link.
  GENERAL  the welcome email, daily job emails, coin-expiry reminders, admin announcements, contact-form messages.
           Goes through Brevo (HTTPS API) from the general sender, e.g. ApplyAlter <hello@applyalter.in>,
           with Reply-To set to the support inbox (which must exist on its own: sending from an address
           doesn't create a mailbox for it). These go through a queue in the database (table email_queue) that
           sends at most the admin's daily limit per provider day; the rest wait for the next day, unless they
           expire first (a daily job email is useless tomorrow).

  A channel without its provider key falls back to plain SMTP when an SMTP host is set (older setups), never to
  the other channel's provider: an auth email is never sent through Brevo because Resend failed, or the other way
  round. Nothing is sent twice: Resend gets an idempotency key, so its one retry after a network error or a
  5xx/429 can't deliver a second copy; a queued email is retried later only after an error that means it was
  not accepted, and an email whose send was cut off by a restart is marked failed rather than sent again.

  Every email is sent as plain text plus a matching HTML version (render_html). General emails to users who can
  switch them off carry a one-click unsubscribe link (List-Unsubscribe headers, RFC 8058).

Set up in the admin panel (Admin -> Email & site): the Resend and Brevo API keys, each channel's sender and daily
limit, the support Reply-To and the site's public address (used in email links). backend/.env is the fallback
(RESEND_API_KEY, RESEND_FROM_EMAIL, RESEND_FROM_NAME, BREVO_API_KEY, BREVO_FROM_EMAIL, BREVO_FROM_NAME,
SUPPORT_REPLY_TO, SMTP_*, APP_URL).

Without any provider (a developer machine), emails are written to the server log instead, so password reset and
verification links still work there; on a public site the body is never logged.
Sending happens on a background thread: requests never wait on the mail server, and response
times don't reveal whether an email address has an account.
"""
from __future__ import annotations

import base64
import copy
import email.utils
import hashlib
import hmac
import html
import json
import logging
import os
import re
import smtplib
import ssl
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

log = logging.getLogger(__name__)

AUTH = "auth"
GENERAL = "general"
CHANNELS = (AUTH, GENERAL)
PROVIDER = {AUTH: "resend", GENERAL: "brevo"}  # each channel's own API provider
PROVIDER_LABEL = {"resend": "Resend", "brevo": "Brevo", "smtp": "SMTP"}

RESEND_URL = "https://api.resend.com/emails"
BREVO_URL = "https://api.brevo.com/v3/smtp/email"
TIMEOUT = 10

# The queue (general emails). Lower priority goes first when the day's limit is short; a kind without an
# expiry waits as long as it takes.
PRIORITY = {"contact": 0, "welcome": 0, "coin_reminder": 1, "digest": 2, "test": 0, "announcement": 5, "auto": 4}
EXPIRES_HOURS = {"digest": 20, "coin_reminder": 48, "announcement": 7 * 24, "contact": 14 * 24,
                 "welcome": 72, "auto": 48}
MAX_ATTEMPTS = 3
RETRY_MINUTES = 5            # x attempts: 5, 10 minutes
STUCK_MINUTES = 15           # 'sending' this long = the server stopped mid-send
KEEP_DAYS = 30               # finished rows are deleted after this
BATCH = 200                  # most emails one flush sends when there is no daily limit
RECENT_FAILURES = 10

# Tests and the dev log read this instead of a real inbox. Each message has .channel and .kind; .html is the
# HTML version (sent alongside the plain text).
OUTBOX: list[EmailMessage] = []
KEEP_IN_OUTBOX = 20


_CACHE: dict = {"key": None, "at": 0.0, "conf": None}
CACHE_SECONDS = 15

_ENV = ("SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "APP_URL", "COOKIE_SECURE",
        "BREVO_API_KEY", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "RESEND_FROM_NAME", "BREVO_FROM_EMAIL",
        "BREVO_FROM_NAME", "SUPPORT_REPLY_TO")


def reset_cache() -> None:
    _CACHE.update(key=None, at=0.0, conf=None)


def _conf(conn=None) -> dict:
    """Email and site settings: the admin panel first, then backend/.env. Cached for a few seconds."""
    from . import db
    env = {k: (os.getenv(k) or "").strip() for k in _ENV}
    key = (db.scope(), tuple(env.values()))
    if _CACHE["conf"] is not None and _CACHE["key"] == key and time.monotonic() - _CACHE["at"] < CACHE_SECONDS:
        return _CACHE["conf"]
    s, k = {}, {}
    try:
        from . import platform_settings
        own_conn = conn is None
        c = db.connect() if own_conn else conn
        try:
            s, k = platform_settings.settings(c), platform_settings.keys(c)
        finally:
            if own_conn:
                c.close()
    except Exception as e:  # noqa: BLE001 - email settings must never break a request
        log.warning("Couldn't read email settings: %s", e)

    def pick(setting: str, env_name: str) -> str:
        return (str(s.get(setting) or "") or env[env_name]).strip()

    conf = {
        "host": pick("smtp_host", "SMTP_HOST"),
        "port": int((s.get("smtp_port") if s.get("smtp_host") else None) or env["SMTP_PORT"] or 587),
        "user": pick("smtp_user", "SMTP_USER"),
        "password": k.get("smtp_password") or env["SMTP_PASSWORD"],
        "from": pick("smtp_from", "SMTP_FROM"),  # older single sender, used when a channel has none of its own
        "app_url": (s.get("app_url") or env["APP_URL"] or "http://localhost:3000").strip().rstrip("/"),
        "app_url_configured": (s.get("app_url") or env["APP_URL"]).strip().rstrip("/"),
        "palette": str(s.get("brand_palette") or ""),  # the site's colours, for the HTML version
        "cookie_secure": env["COOKIE_SECURE"].lower() == "true",
        "resend_api_key": (k.get("resend_api_key") or env["RESEND_API_KEY"]).strip(),
        "brevo_api_key": (k.get("brevo_api_key") or env["BREVO_API_KEY"]).strip(),
        AUTH: {"email": pick("auth_from_email", "RESEND_FROM_EMAIL"),
               "name": pick("auth_from_name", "RESEND_FROM_NAME") or "ApplyAlter",
               "limit": int(s.get("auth_daily_limit", 100) or 0)},
        GENERAL: {"email": pick("general_from_email", "BREVO_FROM_EMAIL"),
                  "name": pick("general_from_name", "BREVO_FROM_NAME") or "ApplyAlter",
                  "limit": int(s.get("general_daily_limit", 300) or 0)},
        "reply_to": pick("support_reply_to", "SUPPORT_REPLY_TO"),
        "contact_email": str(s.get("contact_email") or "").strip(),
    }
    _CACHE.update(key=key, at=time.monotonic(), conf=conf)
    return conf


def transport(channel: str) -> str | None:
    """How a channel sends: its own provider ('resend' / 'brevo'), 'smtp' (older setups), or None (not set up)."""
    c = _conf()
    if c[f"{PROVIDER[channel]}_api_key"]:
        return PROVIDER[channel]
    return "smtp" if c["host"] else None


def auth_configured() -> bool:
    """Confirmation and password-reset emails can be sent. Email verification is only enforced when this is true."""
    return transport(AUTH) is not None


def auth_can_send() -> bool:
    """auth_configured, and Resend has a sender address too: a key without one fails every email (_deliver_resend)."""
    return auth_configured() and (transport(AUTH) != "resend" or "@" in _sender(AUTH)[1])


def general_configured() -> bool:
    """Daily job emails, coin reminders, announcements and contact messages can be sent."""
    return transport(GENERAL) is not None


def is_public_deployment() -> bool:
    """Served to the internet (HTTPS address or secure cookies), not a laptop. On a public site a missing
    email setup must not quietly switch email verification off - that would let fake sign-ups use the
    platform's paid AI key."""
    c = _conf()
    return c["app_url"].startswith("https://") or c["cookie_secure"]


def app_url() -> str:
    return _conf()["app_url"]


def configured_app_url() -> str:
    """Explicit admin/env site address, or '' on an unconfigured local install."""
    return _conf()["app_url_configured"]


def support_inbox() -> str:
    """Where replies and contact-form messages go: the Reply-To inbox, else the public contact email, else the
    general sender."""
    c = _conf()
    return c["reply_to"] or c["contact_email"] or _sender(GENERAL)[1]


# ------------------------------------------------------------------ building a message
def _sender(channel: str) -> tuple[str, str]:
    """(name, address) a channel sends from: its own sender, else the older single SMTP 'From'."""
    c = _conf()
    own = c[channel]
    if own["email"]:
        return own["name"], own["email"]
    name, addr = email.utils.parseaddr(c["from"] or c["user"] or "")
    return (name or own["name"]), addr


def _mask(addr: str) -> str:
    """k***@example.com: enough to follow a delivery in the log or the admin panel without the whole address."""
    local, _, domain = (addr or "").partition("@")
    return f"{local[:1]}***@{domain}" if domain else "***"


def _no_breaks(*values: str) -> None:
    for value in values:  # header injection guard: these go into email headers
        if value and ("\n" in value or "\r" in value):
            raise ValueError("Email headers can't contain line breaks")


from . import email_templates


def render_html(subject: str, text: str, *, button: tuple[str, str] | None = None,
                footer: list[str] | None = None, kind: str = "", template: dict | None = None) -> str:
    """The HTML version of an email, in the website's look and its current brand colours."""
    return email_templates.render_email_html(
        subject, text, button=button, footer=footer, kind=kind, template=template,
        app_url=app_url(), palette=_conf()["palette"]
    )


def _footer(channel: str, unsubscribe_page: str | None) -> list[str]:
    url, muted = app_url(), email_templates.colors(_conf()["palette"])["muted"]
    if channel == AUTH:
        return ["This is an automated email from ApplyAlter. Replies to this address aren't read.",
                f'Need help? <a href="{html.escape(url)}/contact" style="color:{muted};">Contact us</a>.']
    out = ["Reply to this email to reach the ApplyAlter team."]
    if unsubscribe_page:
        out.append(f'Don\'t want these emails? <a href="{html.escape(unsubscribe_page, quote=True)}" '
                   f'style="color:{muted};">Unsubscribe</a> or change them in '
                   f'<a href="{html.escape(url)}/settings" style="color:{muted};">Settings</a>.')
    return out


def unsubscribe_links(user_id: int, tips: bool = False) -> tuple[str, str]:
    """(page a person opens, URL a mail app posts to for one-click unsubscribe), both signed for this user.
    `tips`: stop only the reminders and tips (auto emails), not the daily jobs."""
    from . import security
    q = f"u={user_id}&t={security.unsubscribe_token(user_id)}" + ("&k=tips" if tips else "")
    return f"{app_url()}/unsubscribe?{q}", f"{app_url()}/api/email/unsubscribe?{q}"


def _build(channel: str, kind: str, to: str, subject: str, text: str, *, button: tuple[str, str] | None = None,
           reply_to: str | None = None, unsubscribe_user: int | None = None,
           template: dict | None = None) -> EmailMessage:
    if channel not in CHANNELS:
        raise ValueError(f"Unknown email channel {channel!r}")
    _no_breaks(to, subject, reply_to or "")
    page = one_click = None
    if unsubscribe_user is not None:
        page, one_click = unsubscribe_links(unsubscribe_user, tips=kind in ("auto", "admin_direct"))
        text = text.rstrip() + f"\n\nUnsubscribe from these emails: {page}\n"
    msg = EmailMessage()
    name, addr = _sender(channel)
    msg["From"] = email.utils.formataddr((name, addr or "no-reply@localhost"))
    msg["To"] = to
    msg["Subject"] = subject
    if channel == GENERAL:
        reply = reply_to or _conf()["reply_to"] or addr
        if reply:
            msg["Reply-To"] = reply
    if one_click:
        msg["List-Unsubscribe"] = f"<{one_click}>"
        msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    msg.set_content(text)
    msg.channel, msg.kind = channel, kind  # type: ignore[attr-defined]
    msg.html = render_html(  # type: ignore[attr-defined]
        subject, text, button=button, footer=_footer(channel, page), kind=kind, template=template
    )
    return msg


def _recipients(msg: EmailMessage) -> list[tuple[str, str]]:
    return [(name, addr) for name, addr in email.utils.getaddresses([msg["To"] or ""]) if addr]


def _extra_headers(msg: EmailMessage) -> dict[str, str]:
    return {h: str(msg[h]) for h in ("List-Unsubscribe", "List-Unsubscribe-Post") if msg[h]}


# ------------------------------------------------------------------ providers
# Each returns (error or None, provider message id, transient): transient = the provider didn't take the email
# and trying again later is safe and may work (network error, 5xx, 429).
def _deliver_resend(msg: EmailMessage, api_key: str) -> tuple[str | None, str | None, bool]:
    """Send through Resend's HTTPS API. One retry, with the same idempotency key, after a network error, a 5xx
    or a 429: Resend drops the copy if the first attempt did get through."""
    import requests

    _, sender = email.utils.parseaddr(msg["From"] or "")
    if not sender or "@" not in sender or sender.endswith("@localhost"):
        return "Set the no-reply sender address (Admin -> Email & site) for Resend.", None, False
    to = [addr for _, addr in _recipients(msg)]
    if not to:
        return "Recipient email address is missing.", None, False
    payload: dict = {"from": msg["From"], "to": to, "subject": str(msg["Subject"] or ""), "text": msg.get_content()}
    if getattr(msg, "html", None):
        payload["html"] = msg.html  # type: ignore[attr-defined]
    if msg["Reply-To"]:
        payload["reply_to"] = [msg["Reply-To"]]
    if extra := _extra_headers(msg):
        payload["headers"] = extra
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json",
               "Idempotency-Key": uuid.uuid4().hex}
    err, transient = None, False
    for attempt in (1, 2):
        if attempt == 2:
            time.sleep(1)
        try:
            res = requests.post(RESEND_URL, json=payload, headers=headers, timeout=TIMEOUT)
        except requests.RequestException as e:
            err, transient = f"Resend API request failed: {type(e).__name__}", True
            continue
        if 200 <= res.status_code < 300:
            try:
                return None, (res.json() or {}).get("id"), False
            except ValueError:
                return None, None, False
        try:
            detail = (res.json() or {}).get("message") or res.text[:200]
        except ValueError:
            detail = res.text[:200]
        err = f"Resend API ({res.status_code}): {detail}"
        transient = res.status_code == 429 or res.status_code >= 500
        if not transient:
            break  # a bad key, sender or address won't get better by retrying
    return err, None, transient


def _deliver_brevo(msg: EmailMessage, api_key: str) -> tuple[str | None, str | None, bool]:
    """Send through Brevo's transactional HTTPS API (works even when outbound SMTP ports are blocked).
    No retry here: Brevo has no idempotency key, so only errors where Brevo clearly didn't take the email
    (5xx, 429, no connection) are marked transient, for the queue to try again later."""
    import requests

    sender_name, sender_email = email.utils.parseaddr(msg["From"] or "")
    if not sender_email or "@" not in sender_email or sender_email.endswith("@localhost"):
        return "Set the general sender address (Admin -> Email & site) for Brevo.", None, False
    sender: dict[str, str] = {"email": sender_email}
    if sender_name:
        sender["name"] = sender_name
    to = [{"email": addr, **({"name": name} if name else {})} for name, addr in _recipients(msg)]
    if not to:
        return "Recipient email address is missing.", None, False
    payload: dict = {"sender": sender, "to": to, "subject": str(msg["Subject"] or ""), "textContent": msg.get_content()}
    if getattr(msg, "html", None):
        payload["htmlContent"] = msg.html  # type: ignore[attr-defined]
    if msg["Reply-To"]:
        payload["replyTo"] = {"email": email.utils.parseaddr(msg["Reply-To"])[1]}
    if extra := _extra_headers(msg):
        payload["headers"] = extra
    try:
        res = requests.post(BREVO_URL, json=payload, timeout=TIMEOUT,
                            headers={"api-key": api_key, "accept": "application/json",
                                     "content-type": "application/json"})
    except (requests.ConnectionError, requests.ConnectTimeout) as e:
        return f"Brevo API request failed: {type(e).__name__}", None, True
    except requests.RequestException as e:  # e.g. a read timeout: Brevo may have taken it, so no retry
        return f"Brevo API request failed: {type(e).__name__}", None, False
    if 200 <= res.status_code < 300:
        try:
            return None, (res.json() or {}).get("messageId"), False
        except ValueError:
            return None, None, False
    try:
        detail = (res.json() or {}).get("message") or res.text[:200]
    except ValueError:
        detail = res.text[:200]
    return f"Brevo API ({res.status_code}): {detail}", None, res.status_code == 429 or res.status_code >= 500


def _deliver_smtp(msg: EmailMessage) -> tuple[str | None, str | None, bool]:
    c = _conf()
    host, port, user, password = c["host"], c["port"], c["user"], c["password"]
    out = copy.deepcopy(msg)
    if getattr(msg, "html", None):
        out.add_alternative(msg.html, subtype="html")  # type: ignore[attr-defined]
    try:
        if port == 465:
            server = smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=TIMEOUT)
        else:
            server = smtplib.SMTP(host, port, timeout=TIMEOUT)
            server.starttls(context=ssl.create_default_context())
        with server:
            if user:
                server.login(user, password or "")
            server.send_message(out)
        return None, None, False
    except (smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError, ConnectionError) as e:
        return f"{type(e).__name__}: {e}", None, True
    except (smtplib.SMTPException, OSError) as e:
        return f"{type(e).__name__}: {e}", None, False


def _deliver(msg: EmailMessage) -> str | None:
    """Send now, through the message's own channel only. Returns None, or what went wrong (also logged).
    Sets msg.transport, msg.provider_id and msg.transient for the caller's record."""
    channel = getattr(msg, "channel", None)
    if channel not in CHANNELS:
        log.error("email.rejected reason=no-channel subject=%r", msg["Subject"])
        return "Email has no channel."
    how = transport(channel)
    c = _conf()
    if how == "resend":
        err, msg_id, transient = _deliver_resend(msg, c["resend_api_key"])
    elif how == "brevo":
        err, msg_id, transient = _deliver_brevo(msg, c["brevo_api_key"])
    elif how == "smtp":
        err, msg_id, transient = _deliver_smtp(msg)
    else:
        err, msg_id, transient = f"No email provider is set up for {channel} emails.", None, False
    msg.transport, msg.provider_id, msg.transient = how, msg_id, transient  # type: ignore[attr-defined]
    to = ",".join(_mask(a) for _, a in _recipients(msg))
    kind = getattr(msg, "kind", "-")
    if err:
        log.error("email.failed channel=%s kind=%s provider=%s to=%s subject=%r error=%s",
                  channel, kind, how, to, msg["Subject"], err)
    else:
        log.info("email.sent channel=%s kind=%s provider=%s to=%s subject=%r id=%s",
                 channel, kind, how, to, msg["Subject"], msg_id or "-")
    return err


# ------------------------------------------------------------------ the record and the queue
def _now() -> datetime:
    return datetime.now()


def _iso(d: datetime) -> str:
    return d.isoformat(timespec="seconds")


def provider_day_start(now: datetime | None = None) -> datetime:
    """Start of the providers' day (Resend and Brevo count daily limits from midnight UTC), in server time."""
    utc = (now.astimezone(timezone.utc) if now else datetime.now(timezone.utc))
    midnight = utc.replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight.astimezone().replace(tzinfo=None)


def _record(msg: EmailMessage, status: str, err: str | None) -> None:
    """One row per auth email (and test email): what went out, never the body."""
    from . import db
    try:
        conn = db.connect()
        try:
            now = _iso(_now())
            conn.execute("""INSERT INTO email_queue (channel, kind, to_email, subject, status, attempts, transport,
                                provider_id, last_error, created_at, send_after, sent_at)
                            VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)""",
                         (msg.channel, getattr(msg, "kind", "-"), str(msg["To"]), str(msg["Subject"]),  # type: ignore[attr-defined]
                          status, getattr(msg, "transport", None), getattr(msg, "provider_id", None),
                          (err or "")[:500] or None, now, now, now if status == "sent" else None))
            conn.commit()
        finally:
            conn.close()
    except Exception as e:  # noqa: BLE001 - the record must never stop an email
        log.warning("Couldn't record an email: %s", e)


def _send_now(msg: EmailMessage) -> str | None:
    err = _deliver(msg)
    _record(msg, "failed" if err else "sent", err)
    if getattr(msg, "kind", "") != "test":  # the admin is looking at a test email's answer already
        tell_admins(err)
    return err


FAILING_KEY = "email:auth"


def tell_admins(err: str | None) -> None:
    """Account emails (codes, resets) aren't going out: one notice in the admins' bell, gone at the next email that
    does go. The bell and not an email, which would leave through the same broken door."""
    from . import db, notify
    try:
        conn = db.connect()
        try:
            if err:
                notify.push_admins(conn, "admin_email", FAILING_KEY, "Account emails are not going out",
                                   f"Sign-up codes and password resets fail right now. Last answer: {err}"[:400],
                                   "/admin/emails")
            else:
                notify.drop_everywhere(conn, FAILING_KEY)
        finally:
            conn.close()
    except Exception as e:  # noqa: BLE001 - telling the admin must never stop an email
        log.warning("Couldn't update the email notice: %s", e)


# ------------------------------------------------------------------ what happened after Resend took it
class WebhookError(ValueError):
    pass


SIGNATURE_MINUTES = 5
_DELIVERY = {"email.delivered": "delivered", "email.delivery_delayed": "delayed", "email.bounced": "bounced",
             "email.suppressed": "bounced", "email.complained": "complained", "email.failed": "failed"}


def _check_signature(body: bytes, headers, secret: str) -> None:
    """Resend signs with Svix: HMAC-SHA256 of "id.timestamp.body", keyed with the base64 part of whsec_..."""
    msg_id, stamp = headers.get("svix-id") or "", headers.get("svix-timestamp") or ""
    try:
        age = abs(time.time() - int(stamp))
        key = base64.b64decode(secret.strip().removeprefix("whsec_"))
    except ValueError as e:
        raise WebhookError("Bad signature.") from e
    if not key or age > SIGNATURE_MINUTES * 60:
        raise WebhookError("Bad signature.")
    want = base64.b64encode(hmac.new(key, f"{msg_id}.{stamp}.".encode() + body, hashlib.sha256).digest())
    given = [p[3:].encode() for p in (headers.get("svix-signature") or "").split() if p.startswith("v1,")]
    if not any(hmac.compare_digest(want, g) for g in given):
        raise WebhookError("Bad signature.")


def resend_event(conn, body: bytes, headers, secret: str) -> bool:
    """A Resend webhook: keep what happened to one of our emails. True when it was one of ours."""
    if not secret:
        raise WebhookError("The Resend webhook isn't set up here.")
    _check_signature(body, headers, secret)
    try:
        event = json.loads(body)
        data = event.get("data") or {}
        what, email_id = _DELIVERY.get(event.get("type")), str(data.get("email_id") or "")
        bounce = str((data.get("bounce") or {}).get("type") or "").lower()
        reason = str((data.get("failed") or {}).get("reason") or "")
    except (ValueError, AttributeError) as e:
        raise WebhookError("Unreadable event.") from e
    if not what or not email_id:
        return False
    if what == "bounced" and bounce in ("transient", "temporary"):
        what = "delayed"  # a full mailbox or a busy server: the address itself is fine
    # Events come in any order: "delivered" or "delayed" never replaces a final bad answer.
    weak = " AND COALESCE(delivery, '') NOT IN ('bounced', 'complained', 'failed')" if what in ("delivered", "delayed") else ""
    if what == "delayed":
        weak += " AND COALESCE(delivery, '') != 'delivered'"
    done = False
    for attempt in range(2):
        if attempt:
            time.sleep(1)  # the event can beat our own record of the email (_record) by a moment
        found = conn.execute("SELECT id FROM email_queue WHERE transport = 'resend' AND provider_id = ?",
                             (email_id,)).fetchone()
        if found:
            conn.execute(f"UPDATE email_queue SET delivery = ? WHERE id = ?{weak}", (what, found["id"]))
            conn.commit()
            done = True
            break
        conn.commit()
    if done and what == "failed":  # our side: quota, domain, key
        tell_admins(f"Resend: {reason or 'failed'}")
    return done


def _enqueue(msg: EmailMessage) -> int | None:
    from . import db
    kind = getattr(msg, "kind", "-")
    now = _now()
    hours = EXPIRES_HOURS.get(kind)
    reply_to = msg["Reply-To"]
    one_click = msg["List-Unsubscribe"]
    conn = db.connect()
    try:
        cur = conn.execute(
            """INSERT INTO email_queue (channel, kind, to_email, subject, body_text, body_html, reply_to, unsubscribe,
                   priority, created_at, send_after, expires_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (msg.channel, kind, str(msg["To"]), str(msg["Subject"]), msg.get_content(),  # type: ignore[attr-defined]
             getattr(msg, "html", None), str(reply_to) if reply_to else None,
             str(one_click)[1:-1] if one_click else None, PRIORITY.get(kind, 5), _iso(now), _iso(now),
             _iso(now + timedelta(hours=hours)) if hours else None))
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def _from_row(row) -> EmailMessage:
    msg = EmailMessage()
    name, addr = _sender(row["channel"])
    msg["From"] = email.utils.formataddr((name, addr or "no-reply@localhost"))
    msg["To"] = row["to_email"]
    msg["Subject"] = row["subject"]
    if row["reply_to"]:
        msg["Reply-To"] = row["reply_to"]
    if row["unsubscribe"]:
        msg["List-Unsubscribe"] = f"<{row['unsubscribe']}>"
        msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    msg.set_content(row["body_text"])
    msg.channel, msg.kind, msg.html = row["channel"], row["kind"], row["body_html"]  # type: ignore[attr-defined]
    return msg


def sent_today(conn, channel: str, now: datetime | None = None) -> int:
    """Emails a channel's provider took (or is taking) since the provider's day began."""
    return conn.execute("""SELECT COUNT(*) FROM email_queue WHERE channel = ? AND status IN ('sent', 'sending')
                           AND COALESCE(sent_at, claimed_at) >= ?""",
                        (channel, _iso(provider_day_start(now)))).fetchone()[0]


_flush_lock = threading.Lock()
_flush_again = threading.Event()


def flush_queue(now: datetime | None = None) -> int:
    """Send queued general emails, oldest and most urgent first, up to what is left of today's limit. Safe to call
    from anywhere at any time (a call while one runs makes that one go round again). Returns emails sent."""
    if not _flush_lock.acquire(blocking=False):
        _flush_again.set()
        return 0
    sent = 0
    try:
        while True:
            _flush_again.clear()
            sent += _flush_once(now)
            if not _flush_again.is_set():
                return sent
    finally:
        _flush_lock.release()


def _flush_once(now: datetime | None) -> int:
    from . import db
    now = now or _now()
    conn = db.connect()
    try:
        conn.execute("""UPDATE email_queue SET status = 'expired', body_text = '', body_html = NULL,
                            last_error = 'Not sent before it went out of date (daily limit reached)'
                        WHERE status = 'queued' AND expires_at IS NOT NULL AND expires_at < ?""", (_iso(now),))
        conn.execute("""UPDATE email_queue SET status = 'failed', body_text = '', body_html = NULL,
                            last_error = 'The server stopped while sending it (it may have gone out); not sent again, to avoid a duplicate'
                        WHERE status = 'sending' AND claimed_at < ?""",
                     (_iso(now - timedelta(minutes=STUCK_MINUTES)),))
        conn.execute("DELETE FROM email_queue WHERE created_at < ? AND status IN ('sent', 'failed', 'expired')",
                     (_iso(now - timedelta(days=KEEP_DAYS)),))
        conn.commit()
        if transport(GENERAL) is None:
            return 0  # they wait (and expire) until Brevo is set up; never sent through Resend
        limit = _conf()[GENERAL]["limit"]
        room = min(BATCH, limit - sent_today(conn, GENERAL, now)) if limit else BATCH
        if room <= 0:
            return 0
        rows = conn.execute("""SELECT * FROM email_queue WHERE channel = 'general' AND status = 'queued'
                               AND send_after <= ? ORDER BY priority, id LIMIT ?""", (_iso(now), room)).fetchall()
        sent = 0
        for row in rows:
            claimed = conn.execute("""UPDATE email_queue SET status = 'sending', claimed_at = ?, attempts = attempts + 1
                                      WHERE id = ? AND status = 'queued'""", (_iso(_now()), row["id"]))
            conn.commit()
            if claimed.rowcount != 1:
                continue  # another process took it
            msg = _from_row(row)
            if hasattr(conn, "park"):
                conn.park()  # release the DB connection while sending over SMTP/HTTP
            err = _deliver(msg)
            attempts = row["attempts"] + 1
            if not err:
                sent += 1
            # The connection was parked during the send, so saving the outcome needs a fresh one: a busy pool must
            # not leave a sent email as 'sending' (later marked failed). A few tries, then the log says what happened.
            for attempt in range(3):
                try:
                    if not err:
                        conn.execute("""UPDATE email_queue SET status = 'sent', sent_at = ?, transport = ?, provider_id = ?,
                                            last_error = NULL, body_text = '', body_html = NULL WHERE id = ?""",
                                     (_iso(_now()), getattr(msg, "transport", None), getattr(msg, "provider_id", None),
                                      row["id"]))
                    elif getattr(msg, "transient", False) and attempts < MAX_ATTEMPTS:
                        conn.execute("""UPDATE email_queue SET status = 'queued', send_after = ?, transport = ?,
                                            last_error = ? WHERE id = ?""",
                                     (_iso(_now() + timedelta(minutes=RETRY_MINUTES * attempts)),
                                      getattr(msg, "transport", None), err[:500], row["id"]))
                    else:
                        conn.execute("""UPDATE email_queue SET status = 'failed', transport = ?, last_error = ?,
                                            body_text = '', body_html = NULL WHERE id = ?""",
                                     (getattr(msg, "transport", None), err[:500], row["id"]))
                    conn.commit()
                    break
                except Exception:  # noqa: BLE001 - PoolTimeout or a dropped connection
                    try:
                        conn.rollback()
                    except Exception:  # noqa: BLE001 - nothing to roll back on a connection we never got
                        pass
                    if attempt == 2:
                        log.warning("email.outcome-not-saved id=%s sent=%s", row["id"], not err, exc_info=True)
                    else:
                        time.sleep(2)
        return sent
    finally:
        conn.close()


def _flush_soon() -> None:
    if _flush_lock.locked():
        return

    def run():
        try:
            flush_queue()
        except Exception:  # noqa: BLE001 - the scheduler tries again within a minute
            log.exception("Email queue flush failed")
    threading.Thread(target=run, daemon=True, name="email-queue").start()


# ------------------------------------------------------------------ public API
def _not_configured(msg: EmailMessage) -> None:
    to, subject = str(msg["To"]), str(msg["Subject"])
    if is_public_deployment():  # the body may hold one-time links: never in a production log
        log.warning("email.not-sent channel=%s kind=%s reason=not-configured to=%s subject=%r",
                    msg.channel, getattr(msg, "kind", "-"), _mask(to), subject)  # type: ignore[attr-defined]
    else:
        log.warning("Email not set up - %s email NOT sent. To: %s | %s\n%s",
                    msg.channel, to, subject, msg.get_content())  # type: ignore[attr-defined]


def _keep(msg: EmailMessage) -> None:
    OUTBOX.append(msg)
    del OUTBOX[:-KEEP_IN_OUTBOX]


def send_auth_email(to: str, subject: str, text: str, *, kind: str, button: tuple[str, str] | None = None,
                    template: dict | None = None, wait: bool = False) -> None:
    """Confirmation, password reset and system alerts: Resend, from the no-reply sender, no Reply-To. Sent at once;
    only a record (no body) is kept."""
    msg = _build(AUTH, kind, to, subject, text, button=button, template=template)
    _keep(msg)
    if transport(AUTH) is None:
        _not_configured(msg)
        return
    if wait:
        _send_now(msg)
    else:
        threading.Thread(target=_send_now, args=(msg,), daemon=True, name="email-auth").start()


def send_general_email(to: str, subject: str, text: str, *, kind: str, button: tuple[str, str] | None = None,
                       reply_to: str | None = None, unsubscribe_user: int | None = None,
                       template: dict | None = None, wait: bool = False) -> None:
    """Job emails, reminders, announcements, contact messages: Brevo, from the general sender, Reply-To the support
    inbox (or `reply_to`). Queued, then sent within the daily limit. `unsubscribe_user` adds that user's one-click
    unsubscribe link. `wait` sends the queue before returning (tests, scripts)."""
    msg = _build(GENERAL, kind, to, subject, text, button=button, reply_to=reply_to,
                 unsubscribe_user=unsubscribe_user, template=template)
    _keep(msg)
    if transport(GENERAL) is None:
        _not_configured(msg)
        return
    _enqueue(msg)
    if wait:
        flush_queue()
    else:
        _flush_soon()


def send_test(to: str, channel: str) -> str | None:
    """Send a test email on one channel right away (admin panel). Returns None when the provider accepted it.
    It counts towards the day's figures like any other email."""
    if channel not in CHANNELS:
        return f"Unknown email channel {channel!r}."
    tr = transport(channel)
    if tr is None:
        key = "Resend" if channel == AUTH else "Brevo"
        return f"No {key} API key (or SMTP host) is set for {channel} emails."
    what = ("Account confirmations and password resets" if channel == AUTH
            else "Daily job emails, spark reminders, announcements and contact messages")
    admin_url = f"{app_url()}/admin"
    provider_name = PROVIDER_LABEL.get(tr, tr.upper())
    ch_label = "Auth (no-reply)" if channel == AUTH else "General (support replies)"
    template = {
        "headline": "Email channel is working",
        "blocks": [
            {
                "type": "highlight",
                "tone": "success",
                "title": f"Connected via {provider_name}",
                "text": f"Channel: {ch_label}",
            },
            {"type": "p", "text": f"Test email delivered successfully. {what} are ready to reach your users."},
            {"type": "button", "label": "Back to Admin", "url": admin_url, "fallback": False},
        ],
    }
    msg = _build(channel, "test", to, f"ApplyAlter test email ({channel})",
                 f"Email from ApplyAlter works on this channel. {what} will reach your users.\n\n" + app_url(),
                 button=("Back to Admin", admin_url), template=template)
    return _send_now(msg)


# ------------------------------------------------------------------ admin figures
def status(conn=None) -> dict:
    """Each channel's provider, sender, daily limit and today's figures, and the latest failures (no secrets,
    addresses masked). Reuses `conn` when provided so callers don't check out a nested pool connection."""
    from . import db
    c = _conf(conn=conn)
    out: dict = {}
    since = _iso(provider_day_start())
    own_conn = conn is None
    if own_conn:
        try:
            conn = db.connect()
        except Exception as e:  # noqa: BLE001
            log.warning("Couldn't read email figures: %s", e)
            conn = None
    try:
        for ch in CHANNELS:
            name, addr = _sender(ch)
            row = {"transport": transport(ch), "from": email.utils.formataddr((name, addr)) if addr else "",
                   "limit": c[ch]["limit"], "sent_today": 0, "failed_today": 0, "expired_today": 0, "queued": 0}
            if conn is not None:
                counts = {r[0]: r[1] for r in conn.execute(
                    """SELECT status, COUNT(*) FROM email_queue WHERE channel = ?
                       AND (status = 'queued' OR COALESCE(sent_at, claimed_at, created_at) >= ?) GROUP BY status""",
                    (ch, since)).fetchall()}
                row.update(sent_today=counts.get("sent", 0) + counts.get("sending", 0),
                           failed_today=counts.get("failed", 0), expired_today=counts.get("expired", 0),
                           queued=counts.get("queued", 0))
            out[ch] = row
        out[GENERAL]["reply_to"] = c["reply_to"] or out[GENERAL]["from"]
        out["day_started_at"] = since
        out["recent_failures"] = [] if conn is None else [
            {"at": r["created_at"], "channel": r["channel"], "kind": r["kind"], "to": _mask(r["to_email"]),
             "error": r["last_error"] or "", "status": r["status"]}
            for r in conn.execute("""SELECT created_at, channel, kind, to_email, last_error, status FROM email_queue
                                     WHERE status IN ('failed', 'expired') ORDER BY id DESC LIMIT ?""",
                                  (RECENT_FAILURES,))]
    finally:
        if own_conn and conn is not None:
            conn.close()
    return out
