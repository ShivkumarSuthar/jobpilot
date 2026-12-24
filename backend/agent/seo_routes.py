"""Public & Admin API routes for CMS Pages, Header Navigation, Redirects, Global SEO, and Audits."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel

from . import admin_api, blog_ai, cms_blog, cms_guides_seed, cms_seo, integrations, seo_jobs
from .deps import get_conn, get_lazy_conn, require_admin
from .llm import LLMError

router = APIRouter(tags=["cms-seo"])


# ------------------------------------------------------------------ Public CMS / SEO endpoints
@router.get("/api/public/seo/bootstrap")
def public_seo_bootstrap(response: Response, conn=Depends(get_lazy_conn)):
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return cms_seo.get_public_bootstrap(conn)


@router.get("/api/public/seo/middleware-bootstrap")
def public_seo_middleware_bootstrap(response: Response, conn=Depends(get_lazy_conn)):
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return cms_seo.get_middleware_bootstrap(conn)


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
    g = cms_seo.get_global_seo(conn)
    return {**g, "organization_graph": cms_seo.build_organization_graph(g)}


@router.put("/api/admin/seo/global")
def admin_save_global_seo(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        updated = cms_seo.save_global_seo(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "seo_global_save", detail=", ".join(sorted(body.keys()))[:200])
    return {**updated, "organization_graph": cms_seo.build_organization_graph(updated)}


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


class IndexNowBody(BaseModel):
    urls: list[str] | None = None


@router.post("/api/admin/integrations/indexnow")
def admin_indexnow_submit(body: IndexNowBody | None = None, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        res = integrations.submit_indexnow(conn, body.urls if body else None)
    except integrations.IntegrationError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "indexnow_submit", detail=f"{res['submitted_count']} urls")
    return res


# ------------------------------------------------------------------ Public Blog, News & Media
@router.get("/api/public/blog/posts")
def public_list_blog_posts(
    post_type: str = Query("", max_length=20),
    category: str = Query("", max_length=80),
    q: str = Query("", max_length=120),
    limit: int = Query(50, ge=1, le=100),
    page: int | None = Query(None, ge=1, le=10_000),
    per_page: int = Query(6, ge=1, le=48),
    sort: str = Query("latest", pattern="^(latest|oldest)$"),
    conn=Depends(get_lazy_conn),
):
    if page is not None:  # /blog and the landing page: one page, topic filter, newest or oldest first
        out = cms_blog.public_page(conn, category=category, post_type=post_type, sort=sort, page=page, per_page=per_page)
        return {**out, "categories": out["topics"], "global": cms_seo.get_public_bootstrap(conn)["global"]}
    posts = cms_blog.list_posts(conn, public_only=True, post_type=post_type, category=category, query=q, limit=limit)
    return {
        "posts": posts,
        "categories": cms_blog.DEFAULT_CATEGORIES,
        "global": cms_seo.get_public_bootstrap(conn)["global"],
    }


@router.get("/api/public/blog/posts/{slug}")
def public_get_blog_post(slug: str, conn=Depends(get_lazy_conn)):
    try:
        post = cms_blog.get_public_post_by_slug(conn, slug)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    if not post:
        raise HTTPException(404, "Article not found")
    related = [
        p for p in cms_blog.list_posts(conn, public_only=True, limit=6)
        if p["id"] != post["id"]
    ][:3]
    return {
        "post": post,
        "related": related,
        "global": cms_seo.get_public_bootstrap(conn)["global"],
    }


# ------------------------------------------------------------------ Public job-market pages (/jobs-in/...)
@router.get("/api/public/job-market")
def public_job_market_index(conn=Depends(get_lazy_conn)):
    return seo_jobs.index(conn)


@router.get("/api/public/jobs-preview")
def public_jobs_preview(
    request: Request,
    role: str = Query("", max_length=60),
    city: str = Query("", max_length=60),
    limit: int = Query(3, ge=1, le=6),
    conn=Depends(get_lazy_conn),
):
    """Live preview of real openings for /signup, sorted near -> nearby (km) -> remote -> rest of India.
    Uses offline GeoIP without storing the IP and never leaks apply URLs before signup."""
    from . import geo

    detected = geo.lookup(geo.client_ip(request))
    det_city = (detected or {}).get("city") or (detected or {}).get("region")
    return seo_jobs.jobs_preview(
        conn,
        role_slug=role.strip().lower() or None,
        city_slug=city.strip().lower() or None,
        detected_city=det_city,
        limit=limit,
    )


@router.get("/api/public/job-market/sitemap")
def public_job_market_sitemap(conn=Depends(get_lazy_conn)):
    g = cms_seo.get_global_seo(conn)
    if not g.get("sitemap_enabled", True) or not g.get("default_index", True):
        return {"entries": []}
    return {"entries": seo_jobs.sitemap_entries(conn, g["resolved_base_url"])}


@router.get("/api/public/job-market/{city}")
def public_job_market_city(city: str, conn=Depends(get_lazy_conn)):
    data = seo_jobs.city_page(conn, city.lower())
    if not data:
        raise HTTPException(404, "No jobs for this city")
    return data


@router.get("/api/public/job-market/{city}/{role}")
def public_job_market_page(city: str, role: str, conn=Depends(get_lazy_conn)):
    data = seo_jobs.role_city_page(conn, city.lower(), role.lower())
    if not data:
        raise HTTPException(404, "No jobs for this role and city")
    return data


@router.get("/api/public/authors/{slug}")
def public_get_author(slug: str, conn=Depends(get_lazy_conn)):
    data = cms_blog.get_public_author(conn, slug)
    if not data:
        raise HTTPException(404, "Author not found")
    return {**data, "global": cms_seo.get_public_bootstrap(conn)["global"]}


@router.get("/api/public/media/{media_id}")
@router.get("/api/public/media/{media_id}/{filename}")
def public_serve_media(media_id: int, filename: str = "", conn=Depends(get_conn)):
    blob = cms_blog.get_media_blob(conn, media_id)
    if not blob:
        raise HTTPException(404, "Media not found")
    stored_name, mime, raw = blob
    headers = {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Disposition": f'inline; filename="{stored_name}"',
        "X-Content-Type-Options": "nosniff",
    }
    if mime == "image/svg+xml":
        # An SVG opened directly runs its scripts on our origin. As an <img> it still shows; opened as a page,
        # the sandbox CSP stops any script in it.
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    return Response(
        content=raw,
        media_type=mime,
        headers={
            **headers,
        },
    )


# ------------------------------------------------------------------ Admin Blog, Media & AI Topic/Prompt Studio
@router.get("/api/admin/blog/posts")
def admin_list_blog_posts(
    post_type: str = Query("", max_length=20),
    _: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    return {
        "posts": cms_blog.list_posts(conn, public_only=False, post_type=post_type, limit=200),
        "categories": cms_blog.DEFAULT_CATEGORIES,
    }


@router.get("/api/admin/blog/posts/{post_id}")
def admin_get_blog_post(post_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        return cms_blog.get_post(conn, post_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e


@router.post("/api/admin/blog/posts")
def admin_create_blog_post(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        post = cms_blog.create_post(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_blog_create", detail=f"/blog/{post['slug']} ({post['status']})")
    return post


@router.post("/api/admin/blog/seed-guides")
def admin_seed_starter_guides(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    res = cms_guides_seed.seed_default_guides(conn)
    if res["created"]:
        admin_api.audit(conn, admin_id, "cms_blog_seed_guides", detail=f"created={res['created']}")
        try:
            g = cms_seo.get_global_seo(conn)
            base = (g.get("resolved_base_url") or "").rstrip("/")
            if (g.get("indexnow_key") or "").strip() and base and "localhost" not in base:
                integrations.submit_indexnow(conn, [f"{base}/blog/{s}" for s in res["slugs"]] + [f"{base}/guides", f"{base}/blog"])
        except Exception:  # noqa: BLE001 - best-effort IndexNow ping after seeding
            pass
    return res


@router.put("/api/admin/blog/posts/{post_id}")
def admin_update_blog_post(
    post_id: int, body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)
):
    try:
        post = cms_blog.update_post(conn, post_id, body)
    except ValueError as e:
        code = 404 if "not found" in str(e).lower() else 400
        raise HTTPException(code, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_blog_update", detail=f"/blog/{post['slug']} ({post['status']})")
    return post


@router.post("/api/admin/blog/posts/status")
def admin_set_blog_posts_status(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Bulk publish / move to draft. Body: {"ids": [1, 2], "status": "published" | "draft"}."""
    ids = body.get("ids")
    if not isinstance(ids, list):
        raise HTTPException(400, "ids must be a list.")
    try:
        updated = cms_blog.set_posts_status(conn, ids, str(body.get("status") or ""))
    except (ValueError, TypeError) as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_blog_status", detail=f"{updated} posts -> {body.get('status')}")
    return {"updated": updated}


@router.delete("/api/admin/blog/posts/{post_id}")
def admin_delete_blog_post(post_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        post = cms_blog.get_post(conn, post_id)
        cms_blog.delete_post(conn, post_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_blog_delete", detail=f"/blog/{post['slug']}")
    return {"ok": True}


@router.post("/api/admin/blog/ai/topics")
def admin_ai_blog_topics(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    res = cms_blog.ai_generate_topics(conn, body)
    admin_api.audit(conn, admin_id, "cms_blog_ai_topics", detail=f"{body.get('post_type', 'blog')} ({res.get('source')})")
    return res


@router.post("/api/admin/blog/ai/draft")
def admin_ai_blog_draft(body: dict[str, Any], admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Gemini writes the whole post; it is saved as a draft, never published (agent/blog_ai.py)."""
    try:
        res = blog_ai.write_draft(conn, body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except LLMError as e:
        raise HTTPException(503, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_blog_ai_draft", detail=f"/blog/{res['post']['slug']} ({res['model']})")
    return res


@router.post("/api/admin/blog/ai/prompt")
def admin_ai_blog_prompt(body: dict[str, Any], _: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        cms_seo.ensure_seed(conn)
        prompt = cms_blog.build_master_writing_prompt(body, cms_seo.get_global_seo(conn))
        return {"prompt": prompt}
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/api/admin/blog/ai/extract-seo")
def admin_extract_blog_seo(body: dict[str, Any], _: int = Depends(require_admin)):
    return cms_blog.extract_seo_from_content(
        str(body.get("content_html") or ""),
        str(body.get("title") or ""),
        str(body.get("post_type") or "blog"),
    )


@router.get("/api/admin/media")
def admin_list_media(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return {"items": cms_blog.list_media(conn)}


@router.post("/api/admin/media/upload")
async def admin_upload_media(
    file: UploadFile = File(...),
    alt_text: str = Form(""),
    admin_id: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    raw = await file.read()
    try:
        saved = cms_blog.save_media(conn, file.filename or "image.png", file.content_type or "", raw, alt_text=alt_text)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_media_upload", detail=saved["url"])
    return saved


@router.delete("/api/admin/media/{media_id}")
def admin_delete_media(media_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        cms_blog.delete_media(conn, media_id)
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    admin_api.audit(conn, admin_id, "cms_media_delete", detail=str(media_id))
    return {"ok": True}
