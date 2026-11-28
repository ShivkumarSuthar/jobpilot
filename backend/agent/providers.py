"""Pick the AI provider, key and models for a user.

Order: the user's own key for the provider they chose (they pay, no platform limits), else the
platform key the admin set (the admin pays, daily limits apply, admin-chosen models).
"""
from __future__ import annotations

from dataclasses import dataclass

from . import gemini
from .llm import Claude, LLMError

PROVIDERS = ("claude", "gemini")

# Every on-demand AI document counts toward the same daily allowance.
AI_DOC_KINDS = (
    "kit",
    "resume",
    "cover_letter",
    "email",
    "linkedin_note",
    "score",
    "interview_prep",
    "mock_interview",
    "resume_review",
    "social_post",
)  # score: added-by-hand jobs

NO_AI_MSG = "AI matching isn't available on this site yet. You can add your own free Gemini key in Settings -> Advanced."
VERIFY_MSG = "Confirm your email address to use the included AI (check your inbox, or resend the link)."
BUDGET_MSG = ("The included AI has reached today's limit for the whole site. It is back tomorrow, "
              "or add your own Gemini (free) or Claude key in Settings -> API keys.")

# Available Gemini models per key, cached for the life of the process (listing is a free call).
_gemini_models: dict[str, list[str]] = {}


@dataclass
class AI:
    llm: Claude | gemini.Gemini
    provider: str
    scoring_model: str
    writing_model: str
    billing: str = "own"   # 'own' | 'platform'


@dataclass
class Choice:
    provider: str
    key: str
    billing: str           # 'own' | 'platform'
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
    ai_cfg = ctx.cfg.get("ai", {})
    p = provider_of(ctx.cfg)
    own = ctx.gemini_key if p == "gemini" else ctx.anthropic_key
    if own:
        if p == "gemini":
            return Choice(p, own, "own", ai_cfg.get("gemini_scoring_model") or "", ai_cfg.get("gemini_writing_model") or "")
        return Choice(p, own, "own", ai_cfg["scoring_model"], ai_cfg["writing_model"])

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
    return bool(getattr(ctx, "verification_required", False)) and not getattr(ctx, "email_verified", True)


def over_budget(ctx) -> bool:
    budget = float((ctx.platform or {}).get("platform_daily_budget_usd") or 0)
    return budget > 0 and float(getattr(ctx, "platform_spent_today", 0) or 0) >= budget


def no_key_message(ctx) -> str:
    has_platform_key = _key(ctx.platform_keys, (ctx.platform or {}).get("ai_provider", "claude"))
    if needs_verification(ctx) and has_platform_key:
        return VERIFY_MSG
    if over_budget(ctx) and has_platform_key:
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


# ------------------------------------------------------------------ daily limits (platform key only)
def limits(conn, ctx) -> dict:
    """Today's usage against the user's daily limits. Limits apply only to platform-billed AI."""
    from . import db

    c = choose(ctx)
    applies = bool(c and c.billing == "platform" and not ctx.is_admin)
    u = db.user_by_id(conn, ctx.user_id)
    plat = ctx.platform or {}
    from . import billing
    pro = billing.is_pro(conn, ctx.user_id)
    run_default = plat.get("pro_run_limit", 10) if pro else plat.get("default_run_limit", 3)
    kit_default = plat.get("pro_kit_limit", 30) if pro else plat.get("default_kit_limit", 5)
    # An admin's per-user number wins over both plans.
    run_limit = u["run_limit"] if u and u["run_limit"] is not None else run_default
    kit_limit = u["kit_limit"] if u and u["kit_limit"] is not None else kit_default
    since = db.today()
    return {
        "applies": applies,
        "billing": c.billing if c else "none",
        "runs_today": db.usage_count(conn, ctx.user_id, "run", since),
        "run_limit": run_limit,
        "kits_today": db.usage_count(conn, ctx.user_id, AI_DOC_KINDS, since),  # all AI documents
        "kit_limit": kit_limit,
        "pro": pro,
    }
