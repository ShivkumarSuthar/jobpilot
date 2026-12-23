"""Admin API package: combines all domain routers under /api/admin."""
from __future__ import annotations

from fastapi import APIRouter

from . import contact, jobs, money, ops, overview, settings, users

router = APIRouter(prefix="/api/admin", tags=["admin"])
for mod in (overview, users, money, jobs, ops, settings, contact):
    router.include_router(mod.router)

__all__ = ["router", "contact", "jobs", "money", "ops", "overview", "settings", "users"]
