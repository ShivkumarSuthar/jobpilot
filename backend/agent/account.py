"""User accounts and per-user settings (config, resume, encrypted API keys)."""
from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass

from . import db, security
from .config import ConfigError, default_config, validate_config
from .paths import BASE_DIR
from .resume import ResumeError, extract_text

log = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 8


class AccountError(ValueError):
    pass


@dataclass
class UserContext:
    """Everything the agent needs to run for one user."""
    user_id: int
    cfg: dict
    resume: str | None
    anthropic_key: str | None
    gemini_key: str | None
    adzuna_app_id: str | None
    adzuna_app_key: str | None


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
    uid = db.create_user(conn, email, name, security.hash_password(password), default_config(name.strip()))
    if first_user:
        _import_legacy_single_user_data(conn, uid)
    return uid


def login(conn, email: str, password: str) -> int:
    user = db.user_by_email(conn, email)
    # Same message for unknown email and wrong password, so emails can't be probed.
    if not user or not security.verify_password(password, user["password_hash"]):
        raise AccountError("Incorrect email or password.")
    return user["id"]


def context(conn, user_id: int) -> UserContext:
    s = db.settings(conn, user_id)
    return UserContext(
        user_id=user_id,
        cfg=json.loads(s["config_json"]),
        resume=s["resume_text"],
        anthropic_key=security.decrypt(s["anthropic_key"]),
        gemini_key=security.decrypt(s["gemini_key"]),
        adzuna_app_id=security.decrypt(s["adzuna_app_id"]),
        adzuna_app_key=security.decrypt(s["adzuna_app_key"]),
    )


def save_config(conn, user_id: int, cfg: dict) -> dict:
    cfg = validate_config(cfg)
    db.update_settings(conn, user_id, config_json=json.dumps(cfg))
    return cfg


def save_resume(conn, user_id: int, filename: str, text: str) -> None:
    db.update_settings(conn, user_id, resume_text=text, resume_name=filename)


def set_key(conn, user_id: int, field: str, value: str | None) -> None:
    db.update_settings(conn, user_id, **{field: security.encrypt(value) if value else None})


def key_status(ctx: UserContext) -> dict:
    """What the UI may see about keys: whether set + a masked preview. Never the key itself."""
    return {
        "anthropic": {"set": bool(ctx.anthropic_key), "preview": security.mask(ctx.anthropic_key)},
        "gemini": {"set": bool(ctx.gemini_key), "preview": security.mask(ctx.gemini_key)},
        "adzuna": {
            "set": bool(ctx.adzuna_app_id and ctx.adzuna_app_key),
            "preview": security.mask(ctx.adzuna_app_id),
        },
    }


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
