"""Self-contained utility, legal, export, and health routes for JobPilot API."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from . import account, billing, funnel, platform_settings
from .deps import current_user, get_conn

router = APIRouter()


@router.get("/api/account/export")
def export_account(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Download everything stored about me (JSON)."""
    data = json.dumps(account.export_data(conn, uid), indent=2, ensure_ascii=False, default=str)
    return Response(
        data,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="jobpilot-my-data.json"'},
    )


@router.get("/api/public/legal")
def legal_info(conn=Depends(get_conn)):
    """Who runs this site, for the Privacy, Terms, Contact and Refund pages (no login needed)."""
    st = platform_settings.settings(conn)
    return {
        "operator_name": st.get("operator_name") or "",
        "contact_email": st.get("contact_email") or "",
        "operator_address": st.get("operator_address") or "",
        "operator_phone": st.get("operator_phone") or "",
        "billing": {
            "enabled": billing.enabled(st, platform_settings.keys(conn)),
            "price_inr": st["pro_price_inr"],
            "days": st["pro_days"],
            "refund_days": st["refund_days"],
        },
    }


@router.get("/api/stats/funnel")
def results_funnel(days: int = Query(0, ge=0, le=3650), uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Applied -> replied -> interview -> offer, overall and by habit. days=0 means all time."""
    return funnel.funnel(conn, uid, days)


@router.get("/api/sources/companies")
def builtin_companies(_: int = Depends(current_user)):
    """The built-in company career boards."""
    from .sources import BUILTIN_COMPANIES

    names = sorted({c for board in BUILTIN_COMPANIES.values() for c in board})
    return {"count": len(names), "companies": names}
