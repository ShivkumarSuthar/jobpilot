"""Public & Admin API routes for CMS Pages, Header Navigation, Redirects, Global SEO, and Audits."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from . import admin_api, cms_seo, integrations
from .deps import get_conn, require_admin

router = APIRouter(tags=["cms-seo"])


# ------------------------------------------------------------------ Public CMS / SEO endpoints
@router.get("/api/public/seo/bootstrap")
def public_seo_bootstrap(conn=Depends(get_conn)):
    return cms_seo.get_public_bootstrap(conn)


@router.get("/api/public/cms/page")
def public_cms_page(slug: str = Query(..., max_length=200), conn=Depends(get_conn)):
    page = cms_seo.get_public_page_by_slug(conn, slug)
    if not page:
        raise HTTPException(404, "Page not found")
    return {
        "page": page,
        "global": cms_seo.get_public_bootstrap(conn)["global"],
    }


class RedirectHitBody(BaseModel):
    source_path: str


@router.post("/api/public/seo/redirect-hit", status_code=204)
def public_redirect_hit(body: RedirectHitBody, conn=Depends(get_conn)):
    cms_seo.record_redirect_hit(conn, body.source_path)


# ------------------------------------------------------------------ Admin Global SEO & Audit
@router.get("/api/admin/seo/global")
def admin_get_global_seo(_: int = Depends(require_admin), conn=Depends(get_conn)):
    cms_seo.ensure_seed(conn)
    return cms_seo.get_global_seo(conn)


@router.put("/api/admin/seo/global")
def admin_save_global_seo(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        updated = cms_seo.save_global_seo(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "seo_global_save", detail=", ".join(sorted(body.keys()))[:200])
    return updated


@router.get("/api/admin/seo/dashboard")
def admin_seo_dashboard(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return cms_seo.get_seo_dashboard(conn)


@router.post("/api/admin/seo/audit")
def admin_run_full_audit(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    res = cms_seo.run_full_audit(conn)
    admin_api.audit(conn, admin_id, "seo_audit_run", detail=str(res["totals"]))
    return res


@router.get("/api/admin/seo/sitemap-preview")
def admin_sitemap_preview(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {
        "entries": cms_seo.get_sitemap_entries(conn),
        "robots": cms_seo.get_robots_config(conn),
    }


# ------------------------------------------------------------------ Admin Pages Management
@router.get("/api/admin/cms/pages")
def admin_list_pages(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {"pages": cms_seo.list_pages(conn)}


@router.get("/api/admin/cms/pages/{page_id}")
def admin_get_page(page_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        return cms_seo.get_page(conn, page_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e


@router.post("/api/admin/cms/pages")
def admin_create_page(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        page = cms_seo.create_page(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_page_create", detail=page["slug"])
    return page


@router.put("/api/admin/cms/pages/{page_id}")
def admin_update_page(
    page_id: int, body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)
):
    try:
        page = cms_seo.update_page(conn, page_id, body)
    except ValueError as e:
        code = 404 if "not found" in str(e).lower() else 400
        raise HTTPException(code, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_page_update", detail=f"{page['slug']} ({page['status']})")
    return page


@router.delete("/api/admin/cms/pages/{page_id}")
def admin_delete_page(page_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        page = cms_seo.get_page(conn, page_id)
        cms_seo.delete_page(conn, page_id)
    except ValueError as e:
        code = 404 if "not found" in str(e).lower() else 400
        raise HTTPException(code, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_page_delete", detail=page["slug"])
    return {"ok": True}


@router.post("/api/admin/cms/pages/{page_id}/audit")
def admin_audit_page(page_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        return cms_seo.run_single_page_audit(conn, page_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e


# ------------------------------------------------------------------ Admin Header Management
@router.get("/api/admin/cms/nav")
def admin_list_nav(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {"items": cms_seo.list_nav(conn)}


@router.post("/api/admin/cms/nav")
def admin_create_nav(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        item = cms_seo.save_nav_item(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_nav_create", detail=item["label"])
    return item


@router.put("/api/admin/cms/nav/{item_id}")
def admin_update_nav(item_id: int, body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        item = cms_seo.save_nav_item(conn, body, item_id=item_id)
    except ValueError as e:
        code = 404 if "not found" in str(e).lower() else 400
        raise HTTPException(code, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_nav_update", detail=item["label"])
    return item


@router.delete("/api/admin/cms/nav/{item_id}")
def admin_delete_nav(item_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        cms_seo.delete_nav_item(conn, item_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_nav_delete", detail=str(item_id))
    return {"ok": True}


# ------------------------------------------------------------------ Admin Redirect Manager
@router.get("/api/admin/seo/redirects")
def admin_list_redirects(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {"redirects": cms_seo.list_redirects(conn)}


@router.post("/api/admin/seo/redirects")
def admin_create_redirect(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        redir = cms_seo.upsert_redirect(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "seo_redirect_create", detail=f"{redir['source_path']} -> {redir['destination_url']}")
    return redir


@router.put("/api/admin/seo/redirects/{redirect_id}")
def admin_update_redirect(
    redirect_id: int, body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)
):
    try:
        redir = cms_seo.upsert_redirect(conn, body, redirect_id=redirect_id)
    except ValueError as e:
        code = 404 if "not found" in str(e).lower() else 400
        raise HTTPException(code, str(e)) from e
    admin_api.audit(conn, admin_id, "seo_redirect_update", detail=f"{redir['source_path']} -> {redir['destination_url']}")
    return redir


@router.delete("/api/admin/seo/redirects/{redirect_id}")
def admin_delete_redirect(redirect_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        cms_seo.delete_redirect(conn, redirect_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    admin_api.audit(conn, admin_id, "seo_redirect_delete", detail=str(redirect_id))
    return {"ok": True}


# ------------------------------------------------------------------ Admin Analytics & Third-Party Integrations
class PageSpeedBody(BaseModel):
    url: str


@router.post("/api/admin/integrations/pagespeed")
def admin_run_pagespeed(body: PageSpeedBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        res = integrations.analyze_pagespeed(conn, body.url)
    except integrations.IntegrationError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "pagespeed_analyze", detail=res["url"][:200])
    return res


@router.get("/api/admin/integrations/ga4-report")
def admin_ga4_report(days: int = Query(30, ge=1, le=90), _: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        return integrations.fetch_ga4_report(conn, days=days)
    except integrations.IntegrationError as e:
        raise HTTPException(400, str(e)) from e


@router.get("/api/admin/integrations/search-console")
def admin_search_console_status(_: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        return integrations.fetch_search_console_status(conn)
    except integrations.IntegrationError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/api/admin/integrations/search-console/submit-sitemap")
def admin_search_console_submit(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        res = integrations.submit_search_console_sitemap(conn)
    except integrations.IntegrationError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "search_console_sitemap_submit", detail=res["submitted"][:200])
    return res
