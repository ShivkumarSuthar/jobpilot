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
    "profile": [],
    "search": [],
    "sources": [],
    "ai": ["scoring_model", "writing_model"],
}

AI_DEFAULTS = {
    "max_jobs_to_score_per_run": 15,
    "min_skill_matches": 2,
    "max_description_chars": 5000,
    "show_min_score": 60,
}

# Sources added after users already had saved settings: switched on unless the user turns them off.
SOURCE_DEFAULTS = {
    "remotive": True, "remoteok": True, "jobicy": True, "himalayas": True, "weworkremotely": True,
    "arbeitnow": False, "jooble": False, "jsearch": True, "company_list": True, "hackernews": True,
    "careerjet": True,
}
SCHEDULE_DEFAULTS = {"daily_run": True, "email_digest": True}
# Hours a user may pick for their daily list (India time). The search starts up to an hour before, so 0 (whose
# search would fall on the day before) is not offered.
DAILY_HOURS = (5, 22)
BOARD_LISTS = ("greenhouse_companies", "lever_companies", "ashby_companies", "recruitee_companies",
               "smartrecruiters_companies", "workable_companies", "careers_companies")

ALLOWED_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"}
PROVIDERS = ("claude", "gemini")
GEMINI_MODEL_RE = re.compile(r"^gemini-[a-z0-9.\-]{1,60}$")

GENERIC_TITLES = ["software engineer", "software developer", "developer", "engineer"]

MAX_CONNECTIONS = 5  # colleges / past companies used by the referral finder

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

    # weekly_goal: applications a week the user aims for (Dashboard "This week"); empty = the default 10.
    for k, (lo, hi) in {"experience_years": (0, 60), "min_salary_lpa": (0, 1000), "weekly_goal": (1, 100)}.items():
        v = cfg["profile"].get(k)
        if v in (None, ""):
            cfg["profile"][k] = None
            continue
        try:
            v = float(v)
        except (TypeError, ValueError) as e:
            raise ConfigError(f"'profile.{k}' must be a number") from e
        if not lo <= v <= hi:
            raise ConfigError(f"'profile.{k}' must be between {lo} and {hi}")
        cfg["profile"][k] = int(v) if v == int(v) else v
    for k in ("colleges", "past_companies"):  # referral finder
        val = cfg["profile"].get(k) or []
        if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
            raise ConfigError(f"'profile.{k}' must be a list of names")
        val = list(dict.fromkeys(x.strip()[:80] for x in val if x.strip()))
        if len(val) > MAX_CONNECTIONS:
            raise ConfigError(f"'profile.{k}' can have at most {MAX_CONNECTIONS} entries")
        cfg["profile"][k] = val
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
    src = cfg["sources"]
    for k, v in SOURCE_DEFAULTS.items():
        src[k] = bool(src.get(k, v))
    for k in BOARD_LISTS:
        val = src.get(k) or []
        if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
            raise ConfigError(f"'sources.{k}' must be a list of company names")
        if k == "careers_companies":
            from .sources import detect_board
            for x in val:
                try:
                    detect_board(x)
                except ValueError as e:
                    raise ConfigError(f"{x}: {e}") from e
        if len(val) > 100:
            raise ConfigError(f"'sources.{k}' can have at most 100 companies")
        src[k] = [x.strip() for x in val if x.strip()]
    sched = cfg.get("schedule") if isinstance(cfg.get("schedule"), dict) else {}
    cfg["schedule"] = {k: bool(sched.get(k, v)) for k, v in SCHEDULE_DEFAULTS.items()}
    # The hour (India time) the user wants their daily list by; None = the admin's default hour.
    hour = sched.get("hour")
    if hour is not None and hour != "":
        if isinstance(hour, bool) or not isinstance(hour, int) or not DAILY_HOURS[0] <= hour <= DAILY_HOURS[1]:
            raise ConfigError(f"'schedule.hour' must be a whole hour from {DAILY_HOURS[0]} to {DAILY_HOURS[1]}")
        cfg["schedule"]["hour"] = hour
    else:
        cfg["schedule"]["hour"] = None
    search = cfg["search"]
    for k in ("keywords", "locations", "skills", "title_must_include", "title_exclude"):
        val = search.get(k) or []
        if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
            raise ConfigError(f"'search.{k}' must be a list")
        search[k] = list(dict.fromkeys(x.strip() for x in val if x.strip()))
    # No role yet is allowed (a new user saving their name before adding a resume); searches wait for one
    # (see search_ready).
    if search["keywords"] and not search["title_must_include"]:  # only a role given: accept titles naming it + generic ones
        search["title_must_include"] = list(dict.fromkeys([*(k.lower() for k in search["keywords"]), *GENERIC_TITLES]))
    # Hide jobs above the user's experience (title level and "X+ years"); needs profile.experience_years.
    cfg["search"]["seniority_filter"] = bool(cfg["search"].get("seniority_filter", True))
    if not isinstance(src.get("adzuna"), dict):
        src["adzuna"] = {"enabled": False, "country": "in"}
    cfg["profile"].pop("resume_path", None)  # resumes are stored per user now
    return cfg


def fill_defaults(cfg: dict) -> dict:
    """Settings saved before newer options existed: add their defaults (never raises)."""
    src = cfg.setdefault("sources", {})
    for k, v in SOURCE_DEFAULTS.items():
        src.setdefault(k, v)
    for k in BOARD_LISTS:
        src.setdefault(k, [])
    for k, v in AI_DEFAULTS.items():
        cfg.setdefault("ai", {}).setdefault(k, v)
    for k, v in SCHEDULE_DEFAULTS.items():
        cfg.setdefault("schedule", {}).setdefault(k, v)
    cfg.setdefault("search", {}).setdefault("seniority_filter", True)
    for k in ("colleges", "past_companies"):
        cfg.setdefault("profile", {}).setdefault(k, [])
    return cfg


# The template's search values (React developer in Bangalore...) only exist so the starter config validates.
# Until the user saves their own search or a resume fills it, these stay empty so Settings never shows someone
# else's role, skills and cities as if they were theirs.
PERSONAL_SEARCH = ("keywords", "locations", "skills", "title_must_include", "title_exclude")


def blank_template_search(cfg: dict) -> dict:
    meta = cfg.get("meta") if isinstance(cfg.get("meta"), dict) else {}
    if not meta.get("search_reviewed") and not meta.get("from_resume") and not meta.get("from_preview"):
        search = cfg.setdefault("search", {})
        for k in PERSONAL_SEARCH:
            search[k] = []
    return cfg


def search_ready(cfg: dict) -> bool:
    """Enough search settings to look for jobs: at least a role to search for."""
    s = cfg.get("search") or {}
    return bool(s.get("keywords"))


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
