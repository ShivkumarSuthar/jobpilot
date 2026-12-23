"""Admin API facade: re-exports the modular router and shared symbols from agent.admin.*."""
from __future__ import annotations

from .admin import router
from .admin.common import DOC_KINDS, PAID_STATUSES, RAZORPAY_FEE, audit, now_iso as _now
from .admin.overview import AI_SIGNUP_DAYS, ai_signup_stats, setup_warnings
from .admin.settings import PlatformKeys
from .admin.users import ANNOUNCE_KEY, current_announcement

__all__ = [
    "AI_SIGNUP_DAYS",
    "ANNOUNCE_KEY",
    "DOC_KINDS",
    "PAID_STATUSES",
    "RAZORPAY_FEE",
    "PlatformKeys",
    "_now",
    "ai_signup_stats",
    "audit",
    "current_announcement",
    "router",
    "setup_warnings",
]
