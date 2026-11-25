"""User preferences: a default template for new users + validation of saved settings."""
from __future__ import annotations

import copy
import re
from pathlib import Path

import yaml

from .paths import BASE_DIR

DEFAULT_CONFIG_PATH = BASE_DIR / "default_config.yaml"


class ConfigError(Exception):
    pass


REQUIRED = {
    "profile": ["experience_years"],
    "search": ["keywords", "title_must_include", "skills"],
    "sources": [],
    "ai": ["scoring_model", "writing_model"],
}

AI_DEFAULTS = {
    "max_jobs_to_score_per_run": 15,
    "min_skill_matches": 2,
    "max_description_chars": 5000,
    "show_min_score": 60,
}

ALLOWED_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"}
PROVIDERS = ("claude", "gemini")
GEMINI_MODEL_RE = re.compile(r"^gemini-[a-z0-9.\-]{1,60}$")

# Upper bounds so a single run can never get unexpectedly expensive.
LIMITS = {"max_jobs_to_score_per_run": (1, 50), "max_description_chars": (500, 20000),
          "min_skill_matches": (0, 20), "show_min_score": (0, 100)}


def validate_config(cfg: dict) -> dict:
    if not isinstance(cfg, dict):
        raise ConfigError("Settings must be an object")
    cfg = copy.deepcopy(cfg)
    for section, keys in REQUIRED.items():
        if not isinstance(cfg.get(section), dict):
            raise ConfigError(f"Missing settings section '{section}'")
        for k in keys:
            if cfg[section].get(k) in (None, "", []):
                raise ConfigError(f"'{section}.{k}' is required")

    ai = cfg["ai"]
    for k, v in AI_DEFAULTS.items():
        ai.setdefault(k, v)
    for k, (lo, hi) in LIMITS.items():
        try:
            val = int(ai[k])
        except (TypeError, ValueError) as e:
            raise ConfigError(f"'ai.{k}' must be a number") from e
        if not lo <= val <= hi:
            raise ConfigError(f"'ai.{k}' must be between {lo} and {hi}")
        ai[k] = val
    for k in ("scoring_model", "writing_model"):
        if ai[k] not in ALLOWED_MODELS:
            raise ConfigError(f"'ai.{k}' must be one of {sorted(ALLOWED_MODELS)}")
    ai.setdefault("provider", "claude")
    if ai["provider"] not in PROVIDERS:
        raise ConfigError(f"'ai.provider' must be one of {list(PROVIDERS)}")
    for k in ("gemini_scoring_model", "gemini_writing_model"):
        ai[k] = (ai.get(k) or "").strip()  # empty = pick the best free model automatically
        if ai[k] and not GEMINI_MODEL_RE.match(ai[k]):
            raise ConfigError(f"'ai.{k}' is not a valid model name")
    cfg["profile"].pop("resume_path", None)  # resumes are stored per user now
    return cfg


def load_config(path: str | Path = DEFAULT_CONFIG_PATH) -> dict:
    p = Path(path)
    if not p.exists():
        raise ConfigError(f"Config file not found: {p.resolve()}")
    with p.open(encoding="utf-8") as f:
        return validate_config(yaml.safe_load(f) or {})


def default_config(name: str = "") -> dict:
    cfg = load_config(DEFAULT_CONFIG_PATH)
    cfg["profile"]["name"] = name
    return cfg
