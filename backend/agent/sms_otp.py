"""Mobile number check: a 6-digit code by SMS (MSG91), typed back on the website.

We make the code ourselves and MSG91 only delivers it, through a DLT-approved template (Indian SMS rules). Set up:
  Admin -> Keys: msg91_auth_key (or MSG91_AUTH_KEY in backend/.env)
  Admin -> Settings: msg91_template_id (or MSG91_TEMPLATE_ID), and msg91_otp_var: the template's variable that holds
  the code (default "otp", for ##otp## in the MSG91 template).
The request is MSG91's Flow API (MSG91_FLOW_URL to change the address); check it against the sample request your
MSG91 dashboard shows for the template.

Testing without paying for SMS:
  Dev mode: Admin -> Site "SMS dev mode" (or SMS_OTP_DEV=1). No SMS at all: the code goes to the server log and the
  Admin -> Site panel (OUTBOX). Refused on a public site or in production, where it would let anyone in.
  Test numbers: Admin -> Site "Test numbers" + "Test code". Those numbers never get an SMS and take the fixed code,
  on any site (real numbers still get a real SMS); one test number can be moved between test accounts.

Only Indian numbers (+91): a code costs money per SMS, and foreign numbers are how "SMS pumping" fraud runs up a bill.
Only an HMAC of the code is stored. Limits: a new code every 30 seconds at most, 5 an hour and 10 a day per account,
5 an hour per number (any account); 5 wrong tries per code.
"""
from __future__ import annotations

import hmac
import logging
import os
import re
import secrets
from datetime import datetime, timedelta

import requests

from . import APP_ENV, db, mailer, platform_settings, security

log = logging.getLogger(__name__)

CODE_MINUTES = 5
RESEND_SECONDS = 30
MAX_PER_HOUR = 5
MAX_PER_DAY = 10
MAX_PER_PHONE_HOUR = 5
MAX_TRIES = 5
FLOW_URL = "https://control.msg91.com/api/v5/flow"
WA_URL = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/"

OUTBOX: list[tuple[str, str, str]] = []  # (phone, code, sent at) in dev mode only; never filled by a real send
KEEP_IN_OUTBOX = 20

_PHONE_RE = re.compile(r"[6-9]\d{9}")


class OtpError(ValueError):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def dev_allowed() -> bool:
    """Dev mode may run here: not production and not served to the internet."""
    return APP_ENV != "production" and not mailer.is_public_deployment()


def dev_mode(conn=None) -> bool:
    """No SMS, codes in the log + admin panel: SMS_OTP_DEV=1 or the admin's "SMS dev mode", never on a public site."""
    on = (os.getenv("SMS_OTP_DEV") or "").strip().lower() in ("1", "true", "yes", "on")
    if not on and conn is not None:
        on = bool(platform_settings.settings(conn).get("sms_otp_dev"))
    return on and dev_allowed()


def fixed_code_for(conn, phone: str) -> str | None:
    """The fixed code when this number is one of the admin's test numbers (no SMS is sent to it), else None."""
    plat = platform_settings.settings(conn)
    code = str(plat.get("sms_test_code") or "")
    return code if len(code) == 6 and phone in (plat.get("sms_test_numbers") or []) else None


def _setting_or_env(conn, setting_key: str, env_key: str, default: str = "") -> str:
    val = str(platform_settings.settings(conn).get(setting_key) or "").strip()
    return val or (os.getenv(env_key) or "").strip() or default


def channel(conn) -> str:
    """Active OTP delivery channel: 'whatsapp' or 'sms'."""
    ch = str(platform_settings.settings(conn).get("phone_otp_channel") or os.getenv("MSG91_OTP_CHANNEL") or "sms").strip().lower()
    return "whatsapp" if ch == "whatsapp" else "sms"


def _template_id(conn) -> str:
    return _setting_or_env(conn, "msg91_template_id", "MSG91_TEMPLATE_ID")


def _wa_integrated_number(conn) -> str:
    return re.sub(r"\D", "", _setting_or_env(conn, "msg91_wa_integrated_number", "MSG91_WA_INTEGRATED_NUMBER"))


def _wa_template_name(conn) -> str:
    return _setting_or_env(conn, "msg91_wa_template_name", "MSG91_WA_TEMPLATE_NAME")


def _wa_namespace(conn) -> str:
    return _setting_or_env(conn, "msg91_wa_namespace", "MSG91_WA_NAMESPACE")


def _wa_lang(conn) -> str:
    return _setting_or_env(conn, "msg91_wa_lang", "MSG91_WA_LANG", "en")


def configured(conn) -> bool:
    """OTP codes can be sent (MSG91 key and channel template set, or dev mode). Test numbers alone don't count:
    the check would then stop every real user, whose code could not be sent."""
    if dev_mode(conn):
        return True
    if not platform_settings.key(conn, "msg91_auth_key"):
        return False
    if channel(conn) == "whatsapp":
        return bool(_wa_integrated_number(conn) and _wa_template_name(conn))
    return bool(_template_id(conn))


def normalize(raw: str) -> str:
    """'+91 98765 43210', '098765-43210', '919876543210' -> '+919876543210'. Raises OtpError if not an Indian
    mobile number."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not _PHONE_RE.fullmatch(digits):
        raise OtpError("Enter a valid 10-digit Indian mobile number.")
    return "+91" + digits


def mask(phone: str | None) -> str:
    """'+919876543210' -> '+91 ******3210'."""
    if not phone:
        return ""
    return f"{phone[:3]} ******{phone[-4:]}"


def _hash(user_id: int, phone: str, code: str) -> str:
    return security.keyed_hash("phone-otp", f"{user_id}|{phone}|{code}")


def _ago(**kw) -> str:
    return (datetime.now() - timedelta(**kw)).isoformat(timespec="seconds")


def _taken(conn, user_id: int, phone: str) -> bool:
    return conn.execute("SELECT 1 FROM users WHERE phone = ? AND id != ?", (phone, user_id)).fetchone() is not None


def send(conn, user_id: int, raw_phone: str, ip: str = "") -> dict:
    """Send a new code to this number for this account. Returns {"phone": masked, "resend_in": seconds}."""
    phone = normalize(raw_phone)
    fixed = fixed_code_for(conn, phone)
    if not fixed and not configured(conn):
        raise OtpError("SMS codes aren't set up on this server yet. Please try again later.", 503)
    user = db.user_by_id(conn, user_id)
    if user["phone_verified"] and user["phone"] == phone:
        raise OtpError("This number is already verified on your account.")
    if not fixed and _taken(conn, user_id, phone):  # a test number moves between test accounts (verify)
        raise OtpError("This mobile number is already linked to another ApplyAlter account.")

    last = conn.execute("SELECT created_at FROM phone_otps WHERE user_id = ? ORDER BY id DESC LIMIT 1",
                        (user_id,)).fetchone()
    if last:
        wait = RESEND_SECONDS - int((datetime.now() - datetime.fromisoformat(last["created_at"])).total_seconds())
        if wait > 0:
            raise OtpError(f"Please wait {wait} seconds before asking for a new code.", 429)
    count = lambda q, *a: conn.execute(q, a).fetchone()[0]  # noqa: E731
    if count("SELECT COUNT(*) FROM phone_otps WHERE user_id = ? AND created_at >= ?", user_id, _ago(hours=1)) >= MAX_PER_HOUR \
            or count("SELECT COUNT(*) FROM phone_otps WHERE user_id = ? AND created_at >= ?", user_id, _ago(days=1)) >= MAX_PER_DAY:
        raise OtpError("Too many codes asked for. Please try again in an hour.", 429)
    # (the per-number limit guards a real phone from SMS spam; a test number gets no SMS and many test accounts use it)
    if not fixed and count("SELECT COUNT(*) FROM phone_otps WHERE phone = ? AND created_at >= ?",
                           phone, _ago(hours=1)) >= MAX_PER_PHONE_HOUR:
        raise OtpError("Too many codes sent to this number. Please try again in an hour.", 429)

    code = fixed or f"{secrets.randbelow(10**6):06d}"
    now = datetime.now()
    conn.execute("UPDATE phone_otps SET used = 1 WHERE user_id = ? AND used = 0", (user_id,))  # older codes stop working
    cur = conn.execute(
        "INSERT INTO phone_otps (user_id, phone, code_hash, created_at, expires_at, ip) VALUES (?,?,?,?,?,?) RETURNING id",
        (user_id, phone, _hash(user_id, phone, code), now.isoformat(timespec="seconds"),
         (now + timedelta(minutes=CODE_MINUTES)).isoformat(timespec="seconds"), None))
    # No IP is stored (privacy page); the per-network limit is the in-memory PHONE_IP_LIMITER. Old codes go after
    # 2 days: the limits above look back at most a day.
    conn.execute("DELETE FROM phone_otps WHERE created_at < ?", (_ago(days=2),))
    otp_id = cur.fetchone()[0]
    conn.commit()
    ch = channel(conn)
    if fixed:
        log.info("phone.otp_test_number user=%s phone=%s (no %s)", user_id, mask(phone), ch)
        return {"phone": mask(phone), "resend_in": RESEND_SECONDS, "expires_in": CODE_MINUTES * 60, "channel": ch}
    try:
        _deliver(conn, phone, code)
    except OtpError:
        conn.execute("UPDATE phone_otps SET used = 1 WHERE id = ?", (otp_id,))
        conn.commit()
        raise
    log.info("phone.otp_sent user=%s phone=%s channel=%s", user_id, mask(phone), ch)
    return {"phone": mask(phone), "resend_in": RESEND_SECONDS, "expires_in": CODE_MINUTES * 60, "channel": ch}


def _post_msg91(url: str, key: str, body: dict, *, label: str, user_msg: str) -> None:
    try:
        r = requests.post(
            url,
            json=body,
            timeout=15,
            headers={"authkey": key or "", "accept": "application/json", "content-type": "application/json"},
        )
        data = r.json() if r.content else {}
    except (requests.RequestException, ValueError) as e:
        log.warning("phone.otp_send_failed channel=%s err=%s", label, type(e).__name__)
        raise OtpError(user_msg, 502) from e
    err_flag = str(data.get("type", "")).lower() == "error" or str(data.get("status", "")).lower() == "fail"
    if r.status_code >= 400 or err_flag:
        log.warning("phone.otp_send_failed channel=%s status=%s msg91=%s", label, r.status_code, str(data)[:300])
        from . import errors
        errors.record("api", f"MSG91 {label}", RuntimeError(f"MSG91 {r.status_code}: {str(data)[:300]}"))
        raise OtpError(user_msg, 502)


def _deliver(conn, phone: str, code: str) -> None:
    if dev_mode(conn):
        log.warning("OTP dev mode: code for %s is %s (not sent)", phone, code)
        OUTBOX.append((phone, code, datetime.now().isoformat(timespec="seconds")))
        del OUTBOX[:-KEEP_IN_OUTBOX]
        return
    key = platform_settings.key(conn, "msg91_auth_key") or ""
    plat = platform_settings.settings(conn)
    if channel(conn) == "whatsapp":
        components: dict[str, dict[str, str]] = {"body_1": {"type": "text", "value": code}}
        if plat.get("msg91_wa_copy_button", True):
            components["button_1"] = {"subtype": "url", "type": "text", "value": code}
        tpl: dict = {
            "name": _wa_template_name(conn),
            "language": {"code": _wa_lang(conn), "policy": "deterministic"},
            "to_and_components": [{"to": [phone.lstrip("+")], "components": components}],
        }
        ns = _wa_namespace(conn)
        if ns:
            tpl["namespace"] = ns
        body = {
            "integrated_number": _wa_integrated_number(conn),
            "content_type": "template",
            "payload": {"messaging_product": "whatsapp", "type": "template", "template": tpl},
        }
        _post_msg91(
            os.getenv("MSG91_WA_URL") or WA_URL,
            key,
            body,
            label="WhatsApp",
            user_msg="We couldn't send the WhatsApp code right now. Please try again in a minute.",
        )
        return

    var = plat.get("msg91_otp_var") or "otp"
    body = {"template_id": _template_id(conn), "short_url": "0",
            "recipients": [{"mobiles": phone.lstrip("+"), var: code}]}
    _post_msg91(
        os.getenv("MSG91_FLOW_URL") or FLOW_URL,
        key,
        body,
        label="SMS",
        user_msg="We couldn't send the SMS right now. Please try again in a minute.",
    )


def verify(conn, user_id: int, code: str) -> str:
    """Check the code; on success the number becomes the account's verified number. Returns the number."""
    code = re.sub(r"\D", "", code or "")
    row = conn.execute("SELECT * FROM phone_otps WHERE user_id = ? AND used = 0 ORDER BY id DESC LIMIT 1",
                       (user_id,)).fetchone()
    if not row or row["expires_at"] < datetime.now().isoformat(timespec="seconds"):
        raise OtpError("This code has expired. Ask for a new one.")
    if row["attempts"] >= MAX_TRIES:
        raise OtpError("Too many wrong tries. Ask for a new code.", 429)
    if len(code) != 6 or not hmac.compare_digest(_hash(user_id, row["phone"], code), row["code_hash"]):
        conn.execute("UPDATE phone_otps SET attempts = attempts + 1 WHERE id = ?", (row["id"],))
        conn.commit()
        left = MAX_TRIES - row["attempts"] - 1
        raise OtpError("Wrong code. " + (f"{left} {'try' if left == 1 else 'tries'} left." if left else "Ask for a new code."))
    conn.execute("UPDATE phone_otps SET used = 1 WHERE id = ?", (row["id"],))
    if fixed_code_for(conn, row["phone"]):
        # A test number moves to this account; the test account that had it stays verified (one number per row).
        conn.execute("UPDATE users SET phone = NULL WHERE phone = ? AND id != ?", (row["phone"], user_id))
    elif _taken(conn, user_id, row["phone"]):  # someone verified it first, in between
        conn.commit()
        raise OtpError("This mobile number is already linked to another ApplyAlter account.")
    conn.execute("UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?", (row["phone"], user_id))
    conn.commit()
    log.info("phone.verified user=%s phone=%s", user_id, mask(row["phone"]))
    return row["phone"]
