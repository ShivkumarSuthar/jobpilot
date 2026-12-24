"""Passwords, login tokens and encryption of users' API keys.

- Passwords: bcrypt (salted, slow hash). Plain passwords are never stored.
- Sessions: signed JWT kept in an httpOnly cookie (JavaScript cannot read it).
- API keys: encrypted at rest with Fernet (AES + HMAC). The server secret lives in
  data/secret.key (auto-created, git-ignored) or the APP_SECRET env var.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken

from .paths import DATA_DIR

SESSION_DAYS = 30
JWT_ALG = "HS256"
SECRET_FILE = DATA_DIR / "secret.key"


def _server_secret() -> bytes:
    env = os.getenv("APP_SECRET")
    if env:
        return env.encode()
    if not SECRET_FILE.exists():
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        SECRET_FILE.write_text(secrets.token_urlsafe(48), encoding="utf-8")
    return SECRET_FILE.read_text(encoding="utf-8").strip().encode()


def _derive(purpose: str) -> bytes:
    """Separate keys for signing and encryption, both derived from one server secret."""
    return hashlib.sha256(purpose.encode() + b":" + _server_secret()).digest()


def keyed_hash(purpose: str, text: str) -> str:
    """HMAC-SHA256 of text with a key for this purpose: for short secrets (SMS codes) that a plain hash
    would not protect (a million guesses), stored without the server secret being useful to a reader."""
    return hmac.new(_derive(purpose), text.encode(), hashlib.sha256).hexdigest()


def same(a: str, b: str) -> bool:
    """Compare a signed token without leaking how much of it was right."""
    return hmac.compare_digest(a.encode(), (b or "")[:200].encode())


def unsubscribe_token(user_id: int) -> str:
    """Signs one-click unsubscribe links (agent/mailer.py): only the server can make one for a user."""
    return hmac.new(_derive("unsubscribe"), str(int(user_id)).encode(), hashlib.sha256).hexdigest()[:32]


def check_unsubscribe(user_id: int, token: str) -> bool:
    return hmac.compare_digest(unsubscribe_token(user_id), (token or "")[:64])


# ------------------------------------------------------------------ passwords
def _bcrypt_rounds() -> int:
    """12 (bcrypt's default, ~0.3 s a hash on the server). The test suite sets BCRYPT_ROUNDS=4: hundreds of sign-ups
    and logins at 12 rounds were over half its run time. Never below 10 outside tests."""
    try:
        rounds = int(os.getenv("BCRYPT_ROUNDS") or 12)
    except ValueError:
        rounds = 12
    floor = 4 if os.getenv("APPLYALTER_TESTING") == "1" else 10
    return min(15, max(floor, rounds))


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(_bcrypt_rounds())).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


# ------------------------------------------------------------------ sessions
def create_token(user_id: int, epoch: int = 0, sid: str | None = None) -> str:
    """`sid` keeps the login's id when the cookie is renewed, so logging out ends the renewed and the older copy."""
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "ep": epoch, "jti": sid or secrets.token_hex(8), "iat": now,
               "exp": now + timedelta(days=SESSION_DAYS)}
    return jwt.encode(payload, _derive("jwt"), algorithm=JWT_ALG)


def read_session(token: str) -> tuple[int, int] | None:
    """(user_id, session_epoch) from a valid login token. A password reset bumps the user's epoch,
    which invalidates every older token."""
    try:
        payload = jwt.decode(token, _derive("jwt"), algorithms=[JWT_ALG])
        return int(payload["sub"]), int(payload.get("ep", 0))
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None


def read_token(token: str) -> int | None:
    s = read_session(token)
    return s[0] if s else None


def session_id(token: str) -> str | None:
    """The login's id (jti): the same for a cookie and its renewals. None for an invalid token."""
    try:
        payload = jwt.decode(token, _derive("jwt"), algorithms=[JWT_ALG])
        return str(payload["jti"]) if payload.get("jti") else None
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None


def session_remaining_days(token: str) -> float | None:
    """Days left on a valid session token, or None if invalid (drives sliding cookie renewal)."""
    try:
        payload = jwt.decode(token, _derive("jwt"), algorithms=[JWT_ALG])
        exp = float(payload["exp"])
        return (exp - time.time()) / 86400.0
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None


# ------------------------------------------------------------------ one-time tokens (reset / verify)
def new_one_time_token() -> tuple[str, str]:
    """(token for the email link, hash to store). The raw token is never stored."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_one_time_token(raw)


def hash_one_time_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


# ------------------------------------------------------------------ API key encryption
def _fernet() -> Fernet:
    return Fernet(base64.urlsafe_b64encode(_derive("fernet")))


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken:
        return None  # secret changed -> key unreadable, user must re-enter it


def mask(value: str | None) -> str | None:
    if not value:
        return None
    return f"{value[:7]}…{value[-4:]}" if len(value) > 14 else "••••" + value[-2:]


# ------------------------------------------------------------------ TOTP 2FA (RFC 6238)
def new_totp_secret() -> str:
    """Return a 160-bit Base32 secret (no padding) for authenticator apps."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _totp_hotp(secret: str, counter: int, digits: int = 6) -> str:
    clean = secret.strip().upper().replace(" ", "")
    pad = "=" * ((8 - len(clean) % 8) % 8)
    key = base64.b32decode(clean + pad, casefold=True)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10 ** digits)).zfill(digits)


def totp_code(secret: str, for_time: int | None = None, step: int = 30, digits: int = 6) -> str:
    ts = int(time.time() if for_time is None else for_time)
    return _totp_hotp(secret, ts // step, digits)


def verify_totp(secret: str | None, code: str | None, *, window: int = 1, step: int = 30,
                for_time: int | None = None) -> bool:
    if not secret or not code:
        return False
    clean_code = code.strip().replace(" ", "").replace("-", "")
    if not clean_code.isdigit() or len(clean_code) != 6:
        return False
    ts = int(time.time() if for_time is None else for_time)
    counter = ts // step
    try:
        return any(
            hmac.compare_digest(_totp_hotp(secret, counter + offset), clean_code)
            for offset in range(-window, window + 1)
        )
    except Exception:  # noqa: BLE001
        return False


def match_totp_step(secret: str | None, code: str | None, *, window: int = 1, step: int = 30,
                    for_time: int | None = None) -> int | None:
    """The 30 s step a valid code belongs to, or None. Callers store it so the same code can't be used twice."""
    if not secret or not code:
        return None
    clean_code = code.strip().replace(" ", "").replace("-", "")
    if not clean_code.isdigit() or len(clean_code) != 6:
        return None
    counter = int(time.time() if for_time is None else for_time) // step
    try:
        for offset in range(-window, window + 1):
            if hmac.compare_digest(_totp_hotp(secret, counter + offset), clean_code):
                return counter + offset
    except Exception:  # noqa: BLE001
        return None
    return None


RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # no 0/o, 1/l/i: easy to copy by hand


def new_recovery_codes(n: int = 10) -> list[str]:
    """One-time backup codes like 'k7mq-x2pf', shown once to the user; only their hashes are stored."""
    out = []
    for _ in range(n):
        raw = "".join(secrets.choice(RECOVERY_ALPHABET) for _ in range(8))
        out.append(f"{raw[:4]}-{raw[4:]}")
    return out


def normalize_recovery_code(code: str | None) -> str:
    return "".join(ch for ch in (code or "").lower() if ch.isalnum())


def hash_recovery_code(code: str | None) -> str:
    return hashlib.sha256(("recovery:" + normalize_recovery_code(code)).encode()).hexdigest()


def totp_uri(secret: str, email: str, issuer: str = "ApplyAlter") -> str:
    label = quote(f"{issuer}:{email}", safe=":")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def create_mfa_token(user_id: int, epoch: int = 0) -> str:
    """Short-lived (5 min) pre-auth token used only to complete a TOTP login challenge."""
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "ep": epoch, "purpose": "mfa", "iat": now, "exp": now + timedelta(minutes=5)}
    return jwt.encode(payload, _derive("mfa"), algorithm=JWT_ALG)


def read_mfa_token(token: str) -> tuple[int, int] | None:
    try:
        payload = jwt.decode(token, _derive("mfa"), algorithms=[JWT_ALG])
        if payload.get("purpose") != "mfa":
            return None
        return int(payload["sub"]), int(payload.get("ep", 0))
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None
