"""Pick the AI provider, key and models for a user.

Only the platform keys the admin set are used (the admin pays, daily limits apply, admin-chosen models).
Users cannot add their own keys.
"""
from __future__ import annotations

from dataclasses import dataclass

from . import gemini
from .llm import Claude, LLMError

PROVIDERS = ("claude", "gemini")

NO_AI_MSG = "AI scoring is not available right now. Please try again in a little while."
VERIFY_MSG = "Verify your account to use the included AI (your mobile number, or the email link we sent)."
BUDGET_MSG = "The included AI has reached today's limit for the whole site. It is back tomorrow."

# Available Gemini models per key, cached for the life of the process (listing is a free call).
_gemini_models: dict[str, list[str]] = {}


@dataclass
class AI:
    llm: Claude | gemini.Gemini
    provider: str
    scoring_model: str
    writing_model: str
    billing: str = "platform"


@dataclass
class Choice:
    provider: str
    key: str
    billing: str           # always 'platform'
    scoring_model: str     # "" = pick a Gemini model automatically
    writing_model: str


def provider_of(cfg: dict) -> str:
    p = cfg.get("ai", {}).get("provider", "claude")
    return p if p in PROVIDERS else "claude"


def _key(keys: dict | None, provider: str) -> str | None:
    if not keys:
        return None
    return keys.get("gemini_key") if provider == "gemini" else keys.get("anthropic_key")


def choose(ctx) -> Choice | None:
    plat = ctx.platform or {}
    pp = plat.get("ai_provider", "claude")
    pk = _key(ctx.platform_keys, pp)
    if pk and needs_verification(ctx):
        return None  # fake sign-ups must not spend the platform's AI credit
    if pk and over_budget(ctx):
        return None  # site-wide safety net for the admin's bill
    if pk:
        if pp == "gemini":
            return Choice(pp, pk, "platform", plat.get("gemini_scoring_model") or "", plat.get("gemini_writing_model") or "")
        return Choice(pp, pk, "platform", plat["scoring_model"], plat["writing_model"])
    return None


def key_for(ctx) -> str | None:
    c = choose(ctx)
    return c.key if c else None


def needs_verification(ctx) -> bool:
    """Hasn't passed the sign-up check (mobile number, or email where SMS codes aren't set up)."""
    ok = getattr(ctx, "identity_verified", getattr(ctx, "email_verified", True))
    return bool(getattr(ctx, "verification_required", False)) and not ok


def over_budget(ctx) -> bool:
    budget = float((ctx.platform or {}).get("platform_daily_budget_usd") or 0)
    return budget > 0 and float(getattr(ctx, "platform_spent_today", 0) or 0) >= budget


def no_key_message(ctx) -> str:
    has_platform_key = _key(ctx.platform_keys, (ctx.platform or {}).get("ai_provider", "claude"))
    if needs_verification(ctx) and has_platform_key:
        return VERIFY_MSG
    if over_budget(ctx) and has_platform_key:
        from . import notify
        notify.budget_hit()
        return BUDGET_MSG
    return NO_AI_MSG


def gemini_models(api_key: str, refresh: bool = False) -> list[str]:
    if refresh or api_key not in _gemini_models:
        _gemini_models[api_key] = gemini.list_models(api_key)
    return _gemini_models[api_key]


def make_ai(ctx) -> AI:
    """Raises LLMError with a user-facing message if no key or model is available."""
    c = choose(ctx)
    if not c:
        raise LLMError(NO_AI_MSG)
    if c.provider == "gemini":
        llm = gemini.Gemini(c.key)
        scoring, writing = c.scoring_model, c.writing_model
        if not scoring or not writing:
            available = gemini_models(c.key)
            scoring = scoring or gemini.pick_model(available, "scoring") or ""
            writing = writing or gemini.pick_model(available, "writing") or ""
        if not scoring or not writing:
            raise LLMError("No Gemini text model is available for this key.")
        return AI(llm, "gemini", scoring, writing, c.billing)
    return AI(Claude(c.key), "claude", c.scoring_model, c.writing_model, c.billing)
