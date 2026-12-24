"""Self-contained utility, legal, export, and health routes for ApplyAlter API."""
from __future__ import annotations

import json
import threading
import time

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from . import account, billing, coins, db, funnel, mailer, platform_settings
from .deps import current_user, get_conn, get_lazy_conn, soft_user

router = APIRouter()
_LEGAL_LOCK = threading.Lock()
_LEGAL_CACHE: dict[str, tuple[float, dict]] = {}
_LEGAL_TTL = 30.0


@router.get("/api/account/export")
def export_account(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Download everything stored about me (JSON)."""
    data = json.dumps(account.export_data(conn, uid), indent=2, ensure_ascii=False, default=str)
    return Response(
        data,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="applyalter-my-data.json"'},
    )


def reset_legal_cache() -> None:
    """Clear the 30s /api/public/legal cache (called when admin updates settings)."""
    with _LEGAL_LOCK:
        _LEGAL_CACHE.clear()


@router.get("/api/public/legal")
def legal_info(conn=Depends(get_lazy_conn)):
    """Who runs this site, for the Privacy, Terms, Contact and Refund pages (no login needed)."""
    use_cache = not db.TEST_SCOPE
    scope = db.scope()
    if use_cache:
        now_mono = time.monotonic()
        with _LEGAL_LOCK:
            hit = _LEGAL_CACHE.get(scope)
            if hit and now_mono < hit[0]:
                return hit[1]
    st = platform_settings.settings(conn)
    cfg = coins.config(conn)
    mail_ready = mailer.general_configured() and bool(mailer.support_inbox())
    form_enabled = bool(st.get("contact_form_enabled", True))
    payload = {
        "operator_name": st.get("operator_name") or "",
        "contact_email": st.get("contact_email") or "",
        "operator_address": st.get("operator_address") or "",
        "operator_phone": st.get("operator_phone") or "",
        "contact_whatsapp": st.get("contact_whatsapp") or "",
        "contact_hours": st.get("contact_hours") or platform_settings.DEFAULTS["contact_hours"],
        "contact_response_time": st.get("contact_response_time") or platform_settings.DEFAULTS["contact_response_time"],
        "contact_intro": st.get("contact_intro") or platform_settings.DEFAULTS["contact_intro"],
        "contact_form_enabled": form_enabled,
        "contact_form_title": st.get("contact_form_title") or platform_settings.DEFAULTS["contact_form_title"],
        "contact_topics": platform_settings.contact_topics_for(st),
        "team_members": st.get("team_members") or [],
        "contact_form": mail_ready and form_enabled,
        "interview_prep_enabled": bool(st.get("interview_prep_enabled")),
        "billing": {
            "enabled": billing.enabled(st, platform_settings.keys(conn)),
            "packs": [{"code": k.code, "name": k.name, "price_inr": k.price_inr, "coins": k.coins}
                      for k in cfg["packs"].values()],
            "rates": cfg["rates"],
            "labels": {k: coins.LABELS[k] for k in cfg["rates"]},
            "signup_coins": cfg["signup_coins"],
            "signup_days": cfg["signup_days"],      # 0 = never expire
            "purchase_days": cfg["purchase_days"],  # 0 = never expire
            "refund_hours": coins.REFUND_HOURS,
            "refund_max_use_pct": int(coins.REFUND_MAX_USE * 100),
            "daily_enabled": bool(cfg["daily_enabled"]),
            "daily_coins": cfg["daily_coins"],    # free Sparks per weekday claim (Mon-Fri, India time)
            "streak_days": cfg["streak_days"],    # weekdays in a row for the streak bonus
            "streak_bonus": cfg["streak_bonus"],
            # "Your own amount": the pricing pages show it next to the packs, with the same limits the
            # Buy popup uses, so the page never promises a smaller buy than checkout allows.
            "custom": coins.custom_limits(cfg),
        },
        "auto_run_hour": int(st.get("auto_run_hour", 6)),  # daily job search, India time

    }
    if use_cache:
        with _LEGAL_LOCK:
            _LEGAL_CACHE[scope] = (time.monotonic() + _LEGAL_TTL, payload)
    return payload


@router.get("/api/stats/funnel")
def results_funnel(days: int = Query(0, ge=0, le=3650), uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Applied -> replied -> interview -> offer, overall and by habit. days=0 means all time."""
    return funnel.funnel(conn, uid, days)


@router.get("/api/sources/status")
def sources_status(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Where this user's jobs come from: every source with its site link, what it brings, whether the site has
    the key it needs, and how many of the user's jobs it found in the last 7 days. On/off comes from the user's
    own settings (shown live by the page, saved with Settings)."""
    from datetime import datetime, timedelta

    from . import catalog
    from .pipeline import source_keys
    from .sources import BOARD_INFO, SOURCE_INFO

    ctx = account.context(conn, uid)
    keys = source_keys(ctx)
    has_key = {"adzuna": bool(keys.adzuna_app_id and keys.adzuna_app_key),
               "jsearch": bool(keys.jsearch_key or (keys.dataforseo_login and keys.dataforseo_password)),
               "jooble": bool(keys.jooble_key), "careerjet": bool(keys.careerjet_affid)}
    catalog.ensure_seed(conn)
    listed: dict[str, list] = {}
    for r in conn.execute("SELECT name, system, ident FROM company_catalog WHERE active = 1 "
                          "ORDER BY COALESCE(last_india_jobs, 0) DESC, name").fetchall():
        listed.setdefault(r["system"], []).append(r)
    since = (datetime.now() - timedelta(days=7)).isoformat(timespec="seconds")
    found = dict(conn.execute("SELECT source, COUNT(*) FROM jobs WHERE user_id = ? AND fetched_at >= ? "
                              "GROUP BY source", (uid, since)).fetchall())
    sources = [{"id": sid, **{k: v for k, v in info.items() if k != "needs"},
                "available": info["needs"] is None or has_key[info["needs"]],
                "jobs_7d": int(found.get(sid, 0))}
               for sid, info in SOURCE_INFO.items()]
    # The catalog per system: the first 40 by open roles in India, and how many there are in all.
    boards = [{"id": b, "name": i["name"], "example": i["example"], "jobs_7d": int(found.get(b, 0)),
               "total": len(listed.get(b, [])),
               "companies": [{"slug": r["ident"], "name": r["name"], "url": i["page"].format(r["ident"])}
                             for r in listed.get(b, [])[:40]]}
              for b, i in BOARD_INFO.items()]
    return {"sources": sources, "boards": boards,
            "other_7d": int(sum(n for s_, n in found.items() if s_ not in SOURCE_INFO and s_ not in BOARD_INFO))}


@router.get("/api/sources/companies")
def builtin_companies(_: int = Depends(current_user), conn=Depends(get_conn)):
    """The companies in the shared catalog (read every day for all users)."""
    from . import catalog

    catalog.ensure_seed(conn)
    names = sorted({r["name"] for r in conn.execute("SELECT name FROM company_catalog WHERE active = 1")})
    return {"count": len(names), "companies": names}
