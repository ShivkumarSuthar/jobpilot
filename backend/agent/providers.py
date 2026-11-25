"""Pick the AI provider and models for a user from their settings."""
from __future__ import annotations

from dataclasses import dataclass

from . import gemini
from .llm import NO_KEY_MSG as CLAUDE_NO_KEY
from .llm import Claude, LLMError

PROVIDERS = ("claude", "gemini")

# Available Gemini models per key, cached for the life of the process (listing is a free call).
_gemini_models: dict[str, list[str]] = {}


@dataclass
class AI:
    llm: Claude | gemini.Gemini
    provider: str
    scoring_model: str
    writing_model: str


def provider_of(cfg: dict) -> str:
    p = cfg.get("ai", {}).get("provider", "claude")
    return p if p in PROVIDERS else "claude"


def key_for(ctx) -> str | None:
    return ctx.gemini_key if provider_of(ctx.cfg) == "gemini" else ctx.anthropic_key


def no_key_message(cfg: dict) -> str:
    return gemini.NO_KEY_MSG if provider_of(cfg) == "gemini" else CLAUDE_NO_KEY


def gemini_models(api_key: str, refresh: bool = False) -> list[str]:
    if refresh or api_key not in _gemini_models:
        _gemini_models[api_key] = gemini.list_models(api_key)
    return _gemini_models[api_key]


def make_ai(ctx) -> AI:
    """Raises LLMError with a user-facing message if the key or model is missing."""
    ai_cfg = ctx.cfg["ai"]
    if provider_of(ctx.cfg) == "gemini":
        llm = gemini.Gemini(ctx.gemini_key)
        scoring = ai_cfg.get("gemini_scoring_model") or ""
        writing = ai_cfg.get("gemini_writing_model") or ""
        if not scoring or not writing:
            available = gemini_models(ctx.gemini_key)
            scoring = scoring or gemini.pick_model(available, "scoring") or ""
            writing = writing or gemini.pick_model(available, "writing") or ""
        if not scoring or not writing:
            raise LLMError("No Gemini text model is available for this key.")
        return AI(llm, "gemini", scoring, writing)
    return AI(Claude(ctx.anthropic_key), "claude", ai_cfg["scoring_model"], ai_cfg["writing_model"])
