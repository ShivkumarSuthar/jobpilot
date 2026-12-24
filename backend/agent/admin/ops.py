"""Admin Ops & Health: daily run trigger, errors & autofix, and audit log."""
from __future__ import annotations

import os
import threading

from fastapi import APIRouter, Depends, HTTPException, Request

from .. import errors, scheduler
from ..deps import get_conn, require_admin
from .common import audit

router = APIRouter()


@router.post("/auto-run")
def run_daily_now(_: int = Depends(require_admin)):
    if scheduler.is_running():
        raise HTTPException(409, "The daily search is already running.")
    threading.Thread(target=scheduler.run_pass, daemon=True).start()
    return {"ok": True}


@router.get("/ip-check")
def ip_check(request: Request, _: int = Depends(require_admin)):
    """What the API sees of the admin's own request: which header carries the real visitor address behind
    Vercel / Cloudflare / Caddy. Compare `you_are` with your real IP (search "what is my ip"); if they differ,
    set TRUSTED_IP_HEADER to the header that shows it (see DEPLOY.md, "Client IP")."""
    from .. import geo

    names = ("x-forwarded-for", "x-real-ip", "x-vercel-forwarded-for", "cf-connecting-ip", "true-client-ip",
             "x-applyalter-proxy")
    return {"you_are": geo.client_ip(request), "peer": request.client.host if request.client else "",
            "headers": {n: ("(set)" if n == "x-applyalter-proxy" else request.headers.get(n)) for n in names
                        if request.headers.get(n)},
            "proxy_hops": os.getenv("PROXY_HOPS") or "1", "trusted_ip_header": os.getenv("TRUSTED_IP_HEADER") or None}


@router.get("/errors")
def list_errors(_: int = Depends(require_admin), conn=Depends(get_conn)):
    from .. import autofix

    rows, _removed = autofix.with_status(conn, errors.recent(conn))
    return rows


@router.delete("/errors/{fingerprint}")
def resolve_error(fingerprint: str, _: int = Depends(require_admin), conn=Depends(get_conn)):
    if not errors.resolve(conn, fingerprint):
        raise HTTPException(404, "Not found")
    return {"ok": True}


@router.post("/errors/{fingerprint}/autofix")
def send_error_to_autofix(fingerprint: str, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    import requests
    from .. import autofix

    try:
        url = autofix.open_now(conn, fingerprint)
    except autofix.AutofixError as e:
        raise HTTPException(503, str(e)) from e
    except requests.RequestException as e:
        raise HTTPException(503, "Could not reach GitHub. Try again in a minute.") from e
    audit(conn, admin_id, "autofix_issue", None, f"{fingerprint} -> {url}")
    return {"ok": True, "issue_url": url}


@router.delete("/errors")
def resolve_all_errors(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {"ok": True, "cleared": errors.resolve_all(conn)}


@router.get("/audit")
def audit_log(limit: int = 100, _: int = Depends(require_admin), conn=Depends(get_conn)):
    rows = conn.execute("SELECT * FROM admin_audit ORDER BY id DESC LIMIT ?", (max(1, min(500, limit)),))
    return [dict(r) for r in rows]
