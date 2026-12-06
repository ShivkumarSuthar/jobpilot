"""Send the recruiter mail from the user's own Gmail, with the resume PDF attached.

The user connects Gmail once (Google OAuth, scope gmail.send only: ApplyAlter can send mail as them, but can't read
their inbox). The mail goes out from their own address and lands in their Sent folder, so replies come straight
to them. It uses the same Google client as "Continue with Google"; the admin adds one more redirect URL in Google
Cloud:
    <site address>/api/mail/google/callback
and enables the Gmail API for that project. Until Google verifies the app for the gmail.send scope, only the test
users listed on its consent screen can connect.

The refresh token is stored encrypted (security.encrypt). Each send is kept in mail_sends: the job page shows
"Sent to ... on ...", and a daily cap stops a connected account from being used to spam.
"""
from __future__ import annotations

import base64
import re
import secrets
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from urllib.parse import urlencode

import jwt
import requests

from . import oauth, security

AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
REVOKE = "https://oauth2.googleapis.com/revoke"
USERINFO = "https://openidconnect.googleapis.com/v1/userinfo"
SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
SCOPE = "openid email https://www.googleapis.com/auth/gmail.send"
STATE_COOKIE = "mail_state"
STATE_MINUTES = 10
TIMEOUT = 20
DAILY_LIMIT = 25  # mails a user can send in a day: plenty for applying, too few for spamming
MAX_TO = 3       # recruiter + hiring manager + one more, no mailing lists

EMAIL = re.compile(r"^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")


class MailError(Exception):
    """Shown to the user."""


class NotConnected(MailError):
    """Gmail isn't connected, or the connection was revoked: connect again."""


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def available(conn) -> bool:
    return all(oauth.credentials(conn, "google"))


def redirect_uri(site: str) -> str:
    return f"{site.rstrip('/')}/api/mail/google/callback"


# ------------------------------------------------------------------ connect
def _state_key() -> bytes:
    return security._derive("mail-state")


def make_state(user_id: int, next_path: str) -> tuple[str, str]:
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    state = jwt.encode({"u": user_id, "n": nonce, "next": next_path, "iat": now,
                        "exp": now + timedelta(minutes=STATE_MINUTES)}, _state_key(), algorithm="HS256")
    return state, nonce


def read_state(state: str, cookie_nonce: str | None, user_id: int) -> str:
    try:
        data = jwt.decode(state or "", _state_key(), algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise MailError("The connect link expired. Please try again.") from e
    if data.get("u") != user_id or not cookie_nonce or not secrets.compare_digest(str(data.get("n")), cookie_nonce):
        raise MailError("This connect didn't start in this browser. Please try again.")
    return oauth.safe_next(data.get("next"))


def authorize_url(conn, site: str, state: str, login_hint: str = "") -> str:
    client_id, _ = oauth.credentials(conn, "google")
    params = {"client_id": client_id, "redirect_uri": redirect_uri(site), "response_type": "code", "scope": SCOPE,
              "state": state, "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true"}
    if login_hint:
        params["login_hint"] = login_hint
    return f"{AUTHORIZE}?{urlencode(params)}"


def _token_request(conn, data: dict) -> dict:
    client_id, secret = oauth.credentials(conn, "google")
    try:
        r = requests.post(TOKEN, timeout=TIMEOUT, data={"client_id": client_id, "client_secret": secret, **data})
        return {"_status": r.status_code, **r.json()}
    except (requests.RequestException, ValueError) as e:
        raise MailError("Google didn't answer. Please try again in a minute.") from e


def connect(conn, user_id: int, code: str, site: str) -> str:
    """Exchange the code, keep the refresh token. Returns the connected Gmail address."""
    data = _token_request(conn, {"code": code, "grant_type": "authorization_code", "redirect_uri": redirect_uri(site)})
    access, refresh = data.get("access_token"), data.get("refresh_token")
    if not access or not refresh:
        from . import errors
        errors.record("mail", "gmail connect failed", kind="MailError",
                      message=f"{data.get('_status')}: {data.get('error')}: {data.get('error_description') or ''}")
        raise MailError("Gmail didn't connect. Please try again.")
    if "gmail.send" not in (data.get("scope") or ""):
        raise MailError("Tick \"Send email on your behalf\" on Google's screen, so ApplyAlter can send your mail.")
    try:
        r = requests.get(USERINFO, timeout=TIMEOUT, headers={"Authorization": f"Bearer {access}"})
        info = r.json()
    except (requests.RequestException, ValueError) as e:
        raise MailError("Gmail didn't connect. Please try again.") from e
    email = (info.get("email") or "").strip().lower()
    if not email or info.get("email_verified") not in (True, "true"):
        raise MailError("Google didn't share a verified email for this account.")
    conn.execute(
        "INSERT INTO mail_accounts (user_id, provider, email, refresh_token, connected_at) VALUES (?, 'gmail', ?, ?, ?) "
        "ON CONFLICT(user_id) DO UPDATE SET provider = excluded.provider, email = excluded.email, "
        "refresh_token = excluded.refresh_token, connected_at = excluded.connected_at",
        (user_id, email, security.encrypt(refresh), _now()))
    conn.commit()
    return email


def account(conn, user_id: int) -> dict | None:
    row = conn.execute("SELECT provider, email, connected_at FROM mail_accounts WHERE user_id = ?", (user_id,)).fetchone()
    return {"provider": row["provider"], "email": row["email"], "connected_at": row["connected_at"]} if row else None


def disconnect(conn, user_id: int) -> None:
    row = conn.execute("SELECT refresh_token FROM mail_accounts WHERE user_id = ?", (user_id,)).fetchone()
    conn.execute("DELETE FROM mail_accounts WHERE user_id = ?", (user_id,))
    conn.commit()
    token = security.decrypt(row["refresh_token"]) if row else None
    if token:
        try:  # best effort: the access is removed on Google's side too
            requests.post(REVOKE, timeout=TIMEOUT, data={"token": token})
        except requests.RequestException:
            pass


def _access_token(conn, user_id: int) -> tuple[str, str]:
    row = conn.execute("SELECT email, refresh_token FROM mail_accounts WHERE user_id = ?", (user_id,)).fetchone()
    refresh = security.decrypt(row["refresh_token"]) if row else None
    if not refresh:
        raise NotConnected("Connect your Gmail first.")
    data = _token_request(conn, {"refresh_token": refresh, "grant_type": "refresh_token"})
    if data.get("error") == "invalid_grant":  # the user removed the access, or changed their password
        conn.execute("DELETE FROM mail_accounts WHERE user_id = ?", (user_id,))
        conn.commit()
        raise NotConnected("Gmail access was removed. Connect Gmail again to send.")
    if not data.get("access_token"):
        raise MailError("Gmail didn't answer. Please try again in a minute.")
    return data["access_token"], row["email"]


# ------------------------------------------------------------------ send
def clean_recipients(raw) -> list[str]:
    parts = raw if isinstance(raw, list) else re.split(r"[,;\s]+", str(raw or ""))
    out: list[str] = []
    for p in parts:
        p = str(p).strip().strip("<>").lower()
        if not p:
            continue
        if not EMAIL.match(p) or len(p) > 200:
            raise MailError(f"\"{p[:60]}\" isn't an email address.")
        if p not in out:
            out.append(p)
    if not out:
        raise MailError("Add the recruiter's email address.")
    if len(out) > MAX_TO:
        raise MailError(f"Send to {MAX_TO} people at most.")
    return out


def sent_today(conn, user_id: int) -> int:
    day = datetime.now().strftime("%Y-%m-%d")
    row = conn.execute("SELECT COUNT(*) FROM mail_sends WHERE user_id = ? AND sent_at >= ?", (user_id, day)).fetchone()
    return int(row[0] or 0)


def build_message(sender: str, sender_name: str, to: list[str], subject: str, body: str,
                  attachments: list[tuple[str, bytes]], reply_to_id: str | None = None) -> EmailMessage:
    """reply_to_id: the Message-ID of the mail this one answers (a follow-up), so mail apps thread them."""
    subject = re.sub(r"[\r\n]+", " ", subject or "").strip()
    if not subject or not (body or "").strip():
        raise MailError("Write a subject and a message first.")
    msg = EmailMessage()
    msg["From"] = formataddr((sender_name, sender)) if sender_name else sender
    msg["To"] = ", ".join(to)
    msg["Subject"] = subject[:300]
    # Our own Message-ID (Gmail's send API doesn't return one): follow-ups reply to it.
    msg["Message-ID"] = make_msgid(domain=sender.rsplit("@", 1)[-1] if "@" in sender else None)
    if reply_to_id:
        msg["In-Reply-To"] = reply_to_id
        msg["References"] = reply_to_id
    msg.set_content(body.strip() + "\n")
    for name, data in attachments:
        msg.add_attachment(data, maintype="application", subtype="pdf", filename=name)
    return msg


def send(conn, user_id: int, job_id: int, to: list[str], subject: str, body: str, sender_name: str,
         attachments: list[tuple[str, bytes]], thread: dict | None = None) -> dict:
    """thread: an earlier mail from thread_of(): this one goes into the same Gmail thread (a follow-up)."""
    if sent_today(conn, user_id) >= DAILY_LIMIT:
        raise MailError(f"You've sent {DAILY_LIMIT} mails today. Send more tomorrow.")
    token, sender = _access_token(conn, user_id)
    msg = build_message(sender, sender_name, to, subject, body, attachments,
                        reply_to_id=(thread or {}).get("rfc_message_id"))
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
    payload = {"raw": raw}
    if thread and thread.get("thread_id"):
        payload["threadId"] = thread["thread_id"]
    try:
        r = requests.post(SEND, timeout=TIMEOUT, json=payload,
                          headers={"Authorization": f"Bearer {token}"})
        data = r.json()
    except (requests.RequestException, ValueError) as e:
        raise MailError("Gmail didn't answer. Your mail wasn't sent; please try again.") from e
    if r.status_code in (401, 403):
        reason = ((data.get("error") or {}).get("message") or "") if isinstance(data, dict) else ""
        from . import errors
        errors.record("mail", "gmail send refused", kind="MailError", message=f"{r.status_code}: {reason}")
        raise NotConnected("Gmail refused to send. Connect Gmail again and allow sending.")
    if r.status_code >= 400 or not data.get("id"):
        from . import errors
        errors.record("mail", "gmail send failed", kind="MailError", message=f"{r.status_code}: {str(data)[:300]}")
        raise MailError("Gmail couldn't send this mail. Please try again.")
    now = _now()
    conn.execute("INSERT INTO mail_sends (user_id, job_id, from_addr, to_addr, subject, attachments, message_id, "
                 "thread_id, rfc_message_id, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                 (user_id, job_id, sender, ", ".join(to), msg["Subject"], ", ".join(n for n, _ in attachments),
                  data["id"], data.get("threadId"), msg["Message-ID"], now))
    conn.commit()
    return {"from": sender, "to": to, "sent_at": now, "attachments": [n for n, _ in attachments]}


def last_sent(conn, user_id: int, job_id: int) -> dict | None:
    row = conn.execute("SELECT from_addr, to_addr, subject, attachments, sent_at FROM mail_sends "
                       "WHERE user_id = ? AND job_id = ? ORDER BY sent_at DESC LIMIT 1", (user_id, job_id)).fetchone()
    if not row:
        return None
    return {"from": row["from_addr"], "to": [x for x in row["to_addr"].split(", ") if x], "subject": row["subject"],
            "attachments": [x for x in (row["attachments"] or "").split(", ") if x], "sent_at": row["sent_at"]}


def thread_of(conn, user_id: int, job_id: int) -> dict | None:
    """The first Gmail mail sent for this job (follow-ups answer it in the same thread), or None."""
    row = conn.execute("SELECT to_addr, subject, thread_id, rfc_message_id FROM mail_sends "
                       "WHERE user_id = ? AND job_id = ? AND thread_id IS NOT NULL ORDER BY sent_at LIMIT 1",
                       (user_id, job_id)).fetchone()
    if not row:
        return None
    return {"to": [x for x in row["to_addr"].split(", ") if x], "subject": row["subject"],
            "thread_id": row["thread_id"], "rfc_message_id": row["rfc_message_id"]}


def reply_subject(subject: str) -> str:
    s = (subject or "").strip()
    return s if s.lower().startswith("re:") else f"Re: {s}"
