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
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken

from .paths import DATA_DIR

SESSION_DAYS = 7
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


def unsubscribe_token(user_id: int) -> str:
    """Signs one-click unsubscribe links (agent/mailer.py): only the server can make one for a user."""
    return hmac.new(_derive("unsubscribe"), str(int(user_id)).encode(), hashlib.sha256).hexdigest()[:32]


def check_unsubscribe(user_id: int, token: str) -> bool:
    return hmac.compare_digest(unsubscribe_token(user_id), (token or "")[:64])


# ------------------------------------------------------------------ passwords
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


# ------------------------------------------------------------------ sessions
def create_token(user_id: int, epoch: int = 0) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "ep": epoch, "iat": now, "exp": now + timedelta(days=SESSION_DAYS)}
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
