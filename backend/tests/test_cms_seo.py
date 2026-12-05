"""End-to-end tests for CMS Pages, Header Navigation, Redirects, Global SEO, Sitemap, and Audit Engine."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from agent import api, cms_seo, db, security


@pytest.fixture()
def cms_env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    cms_seo.reset_cache()
    yield tmp_path
    cms_seo.reset_cache()


def _signup_client(email: str, *, admin: bool = False) -> TestClient:
    if admin:
        # Admin emails in tests/conftest.py include boss@x.com
        email = "boss@x.com"
    c = TestClient(api.app)
    r = c.post("/api/auth/signup", json={"name": "Test User", "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return c


def test_admin_access_restrictions(cms_env):
    anon = TestClient(api.app)
    assert anon.get("/api/admin/seo/dashboard").status_code == 401
    assert anon.post("/api/admin/cms/pages", json={"title": "X", "slug": "/x"}).status_code == 401

    user = _signup_client("normal@x.com")
    assert user.get("/api/admin/seo/dashboard").status_code == 403
    assert user.put("/api/admin/seo/global", json={"brand_name": "Hack"}).status_code == 403
    assert user.post("/api/admin/seo/redirects", json={"source_path": "/a", "destination_url": "/b"}).status_code == 403


def test_page_lifecycle_seo_fallbacks_sitemap_and_slug_redirect(cms_env):
    admin = _signup_client("boss@x.com", admin=True)

    # 1. Create draft page with custom HTML containing missing alt & broken internal link
    r = admin.post("/api/admin/cms/pages", json={
        "title": "Fresher Resume Guide",
        "slug": "/fresher-resume-guide",
        "excerpt": "Practical checklist to pass ATS screening in India.",
        "content_html": '<h2>Checklist</h2><img src="/a.png" /><a href="/does-not-exist">Broken</a>',
        "status": "draft",
        "robots_index": True,
        "schema_type": "Article",
    })
    assert r.status_code == 200, r.text
    page = r.json()
    pid = page["id"]
    assert page["effective_seo"]["title"] == "Fresher Resume Guide · ApplyAlter"
    assert "ATS screening" in page["effective_seo"]["description"]
    assert page["structured_data"]["@type"] == "Article"

    # Draft must be excluded from sitemap and public lookup
    boot = TestClient(api.app).get("/api/public/seo/bootstrap").json()
    assert not any(e["slug"] == "/fresher-resume-guide" for e in boot["sitemap"])
    assert TestClient(api.app).get("/api/public/cms/page", params={"slug": "/fresher-resume-guide"}).status_code == 404

    # 2. Publish with explicit SEO metadata
    r_pub = admin.put(f"/api/admin/cms/pages/{pid}", json={
        **page,
        "status": "published",
        "seo_title": "Fresher ATS Resume Guide 2026 | ApplyAlter",
        "meta_description": "Step-by-step ATS resume guide for freshers applying to tech and product roles in India.",
        "canonical_url": "/fresher-resume-guide",
    })
    assert r_pub.status_code == 200, r_pub.text
    pub_page = r_pub.json()
    assert pub_page["effective_seo"]["robots"]["index"] is True

    boot2 = TestClient(api.app).get("/api/public/seo/bootstrap").json()
    assert any(e["slug"] == "/fresher-resume-guide" for e in boot2["sitemap"])
    assert TestClient(api.app).get("/api/public/cms/page", params={"slug": "/fresher-resume-guide"}).status_code == 200

    # 3. Change published slug and auto-create 301 redirect
    r_slug = admin.put(f"/api/admin/cms/pages/{pid}", json={
        **pub_page,
        "slug": "/ats-fresher-guide",
        "canonical_url": "",
        "create_redirect_on_slug_change": True,
    })
    assert r_slug.status_code == 200, r_slug.text
    assert r_slug.json()["slug_changed"] == {"from": "/fresher-resume-guide", "to": "/ats-fresher-guide"}

    redirs = admin.get("/api/admin/seo/redirects").json()["redirects"]
    assert any(x["source_path"] == "/fresher-resume-guide" and x["destination_url"] == "/ats-fresher-guide" and x["status_code"] == 301 for x in redirs)

    # 4. Noindex excludes page from sitemap
    r_noindex = admin.put(f"/api/admin/cms/pages/{pid}", json={**r_slug.json(), "robots_index": False})
    assert r_noindex.status_code == 200
    boot3 = TestClient(api.app).get("/api/public/seo/bootstrap").json()
    assert not any(e["slug"] == "/ats-fresher-guide" for e in boot3["sitemap"])


def test_redirects_loop_duplicate_and_chain_checks(cms_env):
    admin = _signup_client("boss@x.com", admin=True)

    # Self-redirect rejected
    assert admin.post("/api/admin/seo/redirects", json={"source_path": "/old", "destination_url": "/old", "status_code": 301}).status_code == 400

    r1 = admin.post("/api/admin/seo/redirects", json={"source_path": "/a", "destination_url": "/b", "status_code": 301})
    assert r1.status_code == 200
    r2 = admin.post("/api/admin/seo/redirects", json={"source_path": "/b", "destination_url": "/c", "status_code": 302})
    assert r2.status_code == 200

    # Loop /c -> /a rejected
    assert admin.post("/api/admin/seo/redirects", json={"source_path": "/c", "destination_url": "/a", "status_code": 301}).status_code == 400

    # Chain /a -> /b -> /c flagged cleanly
    items = admin.get("/api/admin/seo/redirects").json()["redirects"]
    a_rule = next(x for x in items if x["source_path"] == "/a")
    assert a_rule["chain_target"] == "/c"


def test_duplicate_detection_audit_and_nav_decoupling(cms_env):
    admin = _signup_client("boss@x.com", admin=True)

    p1 = admin.post("/api/admin/cms/pages", json={
        "title": "Guide One",
        "slug": "/guide-one",
        "seo_title": "Duplicate Test SEO Title",
        "meta_description": "Same description used across two pages for duplicate metadata testing in audit.",
        "status": "published",
    }).json()
    p2 = admin.post("/api/admin/cms/pages", json={
        "title": "Guide Two",
        "slug": "/guide-two",
        "seo_title": "Duplicate Test SEO Title",
        "meta_description": "Same description used across two pages for duplicate metadata testing in audit.",
        "status": "published",
    }).json()

    # Run full audit & verify duplicate detection + real dashboard counts
    audit = admin.post("/api/admin/seo/audit").json()
    codes = {i["code"] for i in audit["issues"]}
    assert "duplicate_title" in codes and "duplicate_description" in codes

    dash = admin.get("/api/admin/seo/dashboard").json()
    assert dash["stats"]["duplicate_seo_titles"] >= 2
    assert dash["stats"]["duplicate_descriptions"] >= 2

    # Header nav assignment: adding & removing nav item keeps page intact in sitemap
    nav_item = admin.post("/api/admin/cms/nav", json={
        "menu_group": "pages_guide",
        "label": "Guide One",
        "page_id": p1["id"],
        "visible": True,
    }).json()
    assert nav_item["resolved_href"] == "/guide-one"
    assert admin.delete(f"/api/admin/cms/nav/{nav_item['id']}").status_code == 200
    assert admin.get(f"/api/admin/cms/pages/{p1['id']}").status_code == 200

    # Dangerous robots.txt rule rejected
    bad_robots = admin.put("/api/admin/seo/global", json={"robots_custom_rules": "User-agent: *\nDisallow: /"})
    assert bad_robots.status_code == 400

    # Organization structured data reflects saved global fields
    good_global = admin.put("/api/admin/seo/global", json={
        "brand_name": "ApplyAlter",
        "operator_name": "ApplyAlter Labs",
        "contact_email": "hello@applyalter.in",
        "ga4_measurement_id": "G-TEST12345",
    })
    assert good_global.status_code == 200
    boot = TestClient(api.app).get("/api/public/seo/bootstrap").json()
    org = next(x for x in boot["global"]["organization_graph"] if x["@type"] == "Organization")
    assert org["name"] == "ApplyAlter Labs"
    assert org["email"] == "hello@applyalter.in"
    assert boot["global"]["ga4_measurement_id"] == "G-TEST12345"


def test_starter_guides_seed_idempotent(cms_env):
    from agent import cms_blog, cms_guides_seed

    admin = _signup_client("boss@x.com", admin=True)
    r1 = admin.post("/api/admin/blog/seed-guides")
    assert r1.status_code == 200, r1.text
    assert r1.json()["created"] == len(cms_guides_seed.STARTER_GUIDES)
    r2 = admin.post("/api/admin/blog/seed-guides")
    assert r2.status_code == 200 and r2.json()["created"] == 0

    pub = TestClient(api.app).get("/api/public/blog/posts?per_page=20").json()
    assert pub["total"] == len(cms_guides_seed.STARTER_GUIDES)
    for p in pub["posts"]:
        assert p["status"] == "published" and p["structured_data"]["@type"] == "BlogPosting"
        assert not [i for i in p["seo_check"]["issues"] if i["severity"] == "error"]


def test_bulk_blog_status_keeps_content(cms_env):
    admin = _signup_client("boss@x.com", admin=True)
    ids = []
    for i in range(2):
        r = admin.post("/api/admin/blog/posts", json={"title": f"Bulk post {i}", "content_html": "<p>Keep me</p>", "status": "draft"})
        assert r.status_code == 200, r.text
        ids.append(r.json()["id"])

    r = admin.post("/api/admin/blog/posts/status", json={"ids": ids, "status": "published"})
    assert r.status_code == 200 and r.json()["updated"] == 2
    for i in ids:
        p = admin.get(f"/api/admin/blog/posts/{i}").json()
        assert p["status"] == "published" and p["published_at"] and "Keep me" in p["content_html"]

    first_published = admin.get(f"/api/admin/blog/posts/{ids[0]}").json()["published_at"]
    assert admin.post("/api/admin/blog/posts/status", json={"ids": ids, "status": "draft"}).json()["updated"] == 2
    again = admin.post("/api/admin/blog/posts/status", json={"ids": ids[:1], "status": "published"})
    assert again.status_code == 200
    assert admin.get(f"/api/admin/blog/posts/{ids[0]}").json()["published_at"] == first_published

    assert admin.post("/api/admin/blog/posts/status", json={"ids": ids, "status": "deleted"}).status_code == 400
    user = _signup_client("normal2@x.com")
    assert user.post("/api/admin/blog/posts/status", json={"ids": ids, "status": "draft"}).status_code == 403
