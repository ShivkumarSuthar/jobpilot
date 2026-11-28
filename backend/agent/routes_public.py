"""Self-contained utility, legal, export, and health routes for ApplyAlter API."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from . import account, billing, funnel, plans, platform_settings
from .deps import current_user, get_conn

router = APIRouter()


@router.get("/api/account/export")
def export_account(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Download everything stored about me (JSON)."""
    data = json.dumps(account.export_data(conn, uid), indent=2, ensure_ascii=False, default=str)
    return Response(
        data,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="applyalter-my-data.json"'},
    )


@router.get("/api/public/legal")
def legal_info(conn=Depends(get_conn)):
    """Who runs this site, for the Privacy, Terms, Contact and Refund pages (no login needed)."""
    st = platform_settings.settings(conn)
    plans.refresh(conn)
    return {
        "operator_name": st.get("operator_name") or "",
        "contact_email": st.get("contact_email") or "",
        "operator_address": st.get("operator_address") or "",
        "operator_phone": st.get("operator_phone") or "",
        "billing": {
            "enabled": billing.enabled(st, platform_settings.keys(conn)),
            "plans": [{"code": p.code, "name": p.name, "price_inr": p.price_inr, "days": p.days,
                       "score_per_day": p.score_per_day, "applications": p.applications, "practice": p.practice,
                       "recruiter": p.recruiter, "min_passes": p.min_passes,
                       "jobs_per_day": p.jobs_per_day}
                      for p in (plans.PLANS[c] for c in ("free",) + plans.PAID)],
            "packs": [{"code": k.code, "name": k.name, "price_inr": k.price_inr} for k in plans.PACKS.values()],
            "refund_hours": plans.REFUND_HOURS,
            "refund_max_use_pct": int(plans.REFUND_MAX_USE * 100),
        },
    }


@router.get("/api/stats/funnel")
def results_funnel(days: int = Query(0, ge=0, le=3650), uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Applied -> replied -> interview -> offer, overall and by habit. days=0 means all time."""
    return funnel.funnel(conn, uid, days)


@router.get("/api/sources/status")
def sources_status(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Where this user's jobs come from: every source with its site link, what it brings, whether the site has
    the key it needs, and how many of the user's jobs it found in the last 7 days. On/off comes from the user's
    own settings (shown live by the page, saved with Settings)."""
    from datetime import datetime, timedelta

    from .pipeline import source_keys
    from .sources import BOARD_INFO, BUILTIN_COMPANIES, SOURCE_INFO, company_name

    ctx = account.context(conn, uid)
    keys = source_keys(ctx)
    has_key = {"adzuna": bool(keys.adzuna_app_id and keys.adzuna_app_key), "jsearch": bool(keys.jsearch_key),
               "jooble": bool(keys.jooble_key)}
    since = (datetime.now() - timedelta(days=7)).isoformat(timespec="seconds")
    found = dict(conn.execute("SELECT source, COUNT(*) FROM jobs WHERE user_id = ? AND fetched_at >= ? "
                              "GROUP BY source", (uid, since)).fetchall())
    sources = [{"id": sid, **{k: v for k, v in info.items() if k != "needs"},
                "available": info["needs"] is None or has_key[info["needs"]],
                "jobs_7d": int(found.get(sid, 0))}
               for sid, info in SOURCE_INFO.items()]
    boards = [{"id": b, "name": i["name"], "example": i["example"], "jobs_7d": int(found.get(b, 0)),
               "companies": [{"slug": c, "name": company_name(c), "url": i["page"].format(c)}
                             for c in BUILTIN_COMPANIES[b]]}
              for b, i in BOARD_INFO.items()]
    return {"sources": sources, "boards": boards,
            "other_7d": int(sum(n for s_, n in found.items() if s_ not in SOURCE_INFO and s_ not in BOARD_INFO))}


@router.get("/api/sources/companies")
def builtin_companies(_: int = Depends(current_user)):
    """The built-in company career boards."""
    from .sources import BUILTIN_COMPANIES

    names = sorted({c for board in BUILTIN_COMPANIES.values() for c in board})
    return {"count": len(names), "companies": names}
