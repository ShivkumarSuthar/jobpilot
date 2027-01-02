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
    assert org["name"] == "ApplyAlter" and org["legalName"] == "ApplyAlter Labs"
    assert org["email"] == "hello@applyalter.in"
    assert org["contactPoint"][0]["email"] == "hello@applyalter.in"
    assert boot["global"]["ga4_measurement_id"] == "G-TEST12345"


def test_starter_guides_seed_idempotent(cms_env):
    from agent import cms_blog, cms_guides_seed

    admin = _signup_client("boss@x.com", admin=True)
    r1 = admin.post("/api/admin/blog/seed-guides")
    assert r1.status_code == 200, r1.text
    assert r1.json()["created"] == len(cms_guides_seed.STARTER_GUIDES)
    r2 = admin.post("/api/admin/blog/seed-guides")
    assert r2.status_code == 200 and r2.json()["created"] == 0

    pub = TestClient(api.app).get("/api/public/blog/posts?limit=100").json()
    assert len(pub["posts"]) == len(cms_guides_seed.STARTER_GUIDES)
    for p in pub["posts"]:
        types = {d.get("@type") for d in p["structured_data"]}  # a list of JSON-LD docs (article, breadcrumbs...)
        assert p["status"] == "published" and "BlogPosting" in types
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


def test_blog_authors_pages_schema_and_sitemap(cms_env):
    admin = _signup_client("boss@x.com", admin=True)
    anon = TestClient(api.app)

    # Bad input is rejected: duplicate slugs and non-URL profile links.
    bad = admin.put("/api/admin/seo/global", json={"authors": [{"name": "A", "slug": "x"}, {"name": "B", "slug": "x"}]})
    assert bad.status_code == 400
    bad = admin.put("/api/admin/seo/global", json={"authors": [{"name": "A", "same_as": ["not a url"]}]})
    assert bad.status_code == 400

    r = admin.put("/api/admin/seo/global", json={"authors": [{
        "name": "Riya Sharma",
        "job_title": "Career Coach",
        "bio": "Helps freshers land their first job.",
        "photo_url": "/riya.jpg",
        "same_as": ["https://www.linkedin.com/in/riya"],
        "knows_about": ["ATS resumes", "Interviews"],
    }]})
    assert r.status_code == 200, r.text
    assert r.json()["authors"][0]["slug"] == "riya-sharma"

    # A generic byline falls back to the default author; an unknown name stays unlinked.
    r = admin.post("/api/admin/blog/posts", json={"title": "ATS basics", "content_html": "<p>x</p>",
                                                  "status": "published", "author_name": "ApplyAlter Editorial"})
    assert r.status_code == 200, r.text
    post = r.json()
    assert post["author"]["slug"] == "riya-sharma"
    person = post["structured_data"][0]["author"]
    assert person["@type"] == "Person" and person["name"] == "Riya Sharma"
    assert person["@id"].endswith("/authors/riya-sharma#person")
    assert person["sameAs"] == ["https://www.linkedin.com/in/riya"] and person["jobTitle"] == "Career Coach"

    r = admin.post("/api/admin/blog/posts", json={"title": "Guest post", "content_html": "<p>y</p>",
                                                  "status": "published", "author_name": "Someone Else"})
    assert r.json()["author"] is None

    page = anon.get("/api/public/authors/riya-sharma")
    assert page.status_code == 200, page.text
    data = page.json()
    assert [p["title"] for p in data["posts"]] == ["ATS basics"]
    assert data["structured_data"][0]["@type"] == "ProfilePage"
    assert data["structured_data"][0]["mainEntity"]["name"] == "Riya Sharma"
    assert anon.get("/api/public/authors/nobody").status_code == 404

    sitemap = anon.get("/api/public/seo/bootstrap").json()["sitemap"]
    assert any(e["slug"] == "/authors/riya-sharma" for e in sitemap)


def test_organization_schema_extras(cms_env):
    admin = _signup_client("boss@x.com", admin=True)
    assert admin.put("/api/admin/seo/global", json={"org_founding_date": "June 2025"}).status_code == 400
    assert admin.put("/api/admin/seo/global", json={"org_area_served": "India"}).status_code == 400

    r = admin.put("/api/admin/seo/global", json={
        "authors": [{"name": "Kamal P"}],
        "org_founder_name": "Kamal P",
        "org_founding_date": "2025-06",
        "org_alternate_names": ["Apply Alter"],
        "org_social_urls": ["https://www.linkedin.com/company/applyalter"],
        "operator_phone": "+91 90000 00000",
    })
    assert r.status_code == 200, r.text
    org = next(x for x in r.json()["organization_graph"] if x["@type"] == "Organization")
    assert org["founder"]["@id"].endswith("/authors/kamal-p#person")
    assert org["foundingDate"] == "2025-06" and org["alternateName"] == ["Apply Alter"]
    assert org["areaServed"]["name"] == "India"
    assert org["sameAs"] == ["https://www.linkedin.com/company/applyalter"]
    assert org["contactPoint"][0]["availableLanguage"] == ["en", "hi"]
    assert "legalName" not in org or org["legalName"] != org["name"]

    boot = TestClient(api.app).get("/api/public/seo/bootstrap").json()
    assert boot["global"]["organization_graph"][0]["foundingDate"] == "2025-06"


def test_generated_og_images_per_page_and_post(cms_env):
    admin = _signup_client("boss@x.com", admin=True)
    boot = TestClient(api.app).get("/api/public/seo/bootstrap").json()
    pages = {p["slug"]: p["effective_seo"]["og_image"] for p in boot["pages"]}
    assert pages["/"].endswith("/opengraph-image")  # home keeps the brand image
    assert "/og-image?page=%2Fpricing" in pages["/pricing"]

    plain = admin.post("/api/admin/blog/posts", json={"title": "No cover", "content_html": "<p>x</p>", "status": "published"}).json()
    assert "/og-image?post=no-cover" in plain["effective_seo"]["og_image"]
    covered = admin.post("/api/admin/blog/posts", json={"title": "Has cover", "content_html": "<p>x</p>",
                                                        "status": "published", "cover_image": "/c.png"}).json()
    assert covered["effective_seo"]["og_image"].endswith("/c.png")


def test_post_content_updated_at_only_moves_on_real_edits(cms_env):
    admin = _signup_client("boss@x.com", admin=True)
    post = admin.post("/api/admin/blog/posts", json={"title": "Fresh guide", "content_html": "<p>Body text</p>",
                                                     "status": "published"}).json()
    pid = post["id"]
    assert post["content_updated_at"] is None

    # Unpublish/publish, an SEO-only edit and re-serialised but identical HTML do not count as updates.
    admin.post("/api/admin/blog/posts/status", json={"ids": [pid], "status": "draft"})
    admin.post("/api/admin/blog/posts/status", json={"ids": [pid], "status": "published"})
    body = admin.get(f"/api/admin/blog/posts/{pid}").json()
    body.update(seo_title="New SEO title", content_html="<p>Body   text</p>\n")
    after_seo = admin.put(f"/api/admin/blog/posts/{pid}", json=body).json()
    assert after_seo["content_updated_at"] is None
    assert after_seo["structured_data"][0]["dateModified"] == after_seo["published_at"]

    body.update(content_html="<p>Body text, now with a new section.</p>")
    edited = admin.put(f"/api/admin/blog/posts/{pid}", json=body).json()
    assert edited["content_updated_at"]
    assert edited["structured_data"][0]["dateModified"] == edited["content_updated_at"]


def test_untouched_builtin_text_moves_from_coins_to_sparks(cms_env):
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    pricing = next(p for p in cms_seo.BUILTIN_PAGES if p["builtin_key"] == "pricing")
    old = cms_seo._old_coin_text(pricing["seo_title"])
    assert "Coin Packs" in old
    conn.execute("UPDATE cms_pages SET seo_title = ?, excerpt = ? WHERE builtin_key = 'pricing'", (old, "My own words about coins"))
    conn.commit()
    cms_seo._rename_coins_to_sparks(conn)
    row = conn.execute("SELECT seo_title, excerpt FROM cms_pages WHERE builtin_key = 'pricing'").fetchone()
    assert row["seo_title"] == pricing["seo_title"]          # untouched default: renamed
    assert row["excerpt"] == "My own words about coins"     # admin's own text: kept


def test_refund_page_old_default_text_is_replaced(cms_env):
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    old = cms_seo._old_coin_text(cms_seo._OLD_REFUND_MD)  # the original "coin" wording with a refund window
    conn.execute("UPDATE cms_pages SET meta_description = ? WHERE builtin_key = 'refund-policy'", (old,))
    conn.commit()
    cms_seo._rename_coins_to_sparks(conn)
    md = conn.execute("SELECT meta_description FROM cms_pages WHERE builtin_key = 'refund-policy'").fetchone()[0]
    assert "no refunds" in md and "7-day" not in md


def test_plain_words_positioning_upgrade(cms_env):
    """Old default home title/description move to the new text (admin edits stay); the Tools menu gets the free
    checkers once, without duplicates."""
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    conn.execute("UPDATE cms_pages SET seo_title = ?, meta_description = ? WHERE builtin_key = 'home'",
                 (cms_seo._PREV_HOME_TITLE, "My own description"))
    conn.execute("DELETE FROM cms_nav_items WHERE menu_group = 'tools' AND label <> 'Chrome Extension'")
    db.set_setting(conn, "seo_global", {"default_title": cms_seo._PREV_HOME_TITLE, "default_description": "Mine"})
    db.set_setting(conn, "cms_seed_2026_12_positioning", False)
    conn.commit()
    for _ in range(2):  # runs once; a second call changes nothing
        cms_seo._seed_2026_12_positioning(conn, "2026-12-11T00:00:00")
        conn.commit()
    home = conn.execute("SELECT seo_title, meta_description FROM cms_pages WHERE builtin_key = 'home'").fetchone()
    assert home["seo_title"] == cms_seo.HOME_TITLE and home["meta_description"] == "My own description"
    saved = db.get_setting(conn, "seo_global")
    assert saved["default_title"] == cms_seo.DEFAULT_TITLE and saved["default_description"] == "Mine"
    labels = [r[0] for r in conn.execute("SELECT label FROM cms_nav_items WHERE menu_group = 'tools'")]
    for _key, label, _sub in cms_seo.TOOL_NAV:
        assert labels.count(label) == 1, labels
    # Brand wording (user, 2026-12-20): lead with "AI-powered", the phrase people search for, within 155 characters.
    assert len(cms_seo.HOME_DESCRIPTION) <= 155 and cms_seo.HOME_DESCRIPTION.startswith("AI-powered")
    assert len(cms_seo.EXT_DESCRIPTION) <= 155


def test_fresh_install_tools_menu_lists_free_checkers(cms_env):
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    labels = [r[0] for r in conn.execute("SELECT label FROM cms_nav_items WHERE menu_group = 'tools' ORDER BY sort_order")]
    assert labels == [label for _key, label, _sub in cms_seo.TOOL_NAV] + ["Chrome Extension"]


def test_shorter_header_moves_defaults_and_keeps_admin_changes(cms_env):
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    # an existing site: old labels and places, one tool missing, one item the admin renamed
    page = {r["builtin_key"]: r["id"] for r in conn.execute("SELECT id, builtin_key FROM cms_pages").fetchall()}
    conn.execute("DELETE FROM cms_nav_items")
    for group, label, pid, url in (("main", "Home", page["home"], ""), ("main", "Features", None, "/#features"),
                                   ("main", "Our prices", None, "/#pricing"), ("main", "Blog", page["blog"], ""),
                                   ("tools", "Resume score", page["score"], ""),
                                   ("tools", "Chrome extension", None, "/#extension"),
                                   ("pages_legal", "Privacy policy", page["privacy"], "")):
        conn.execute("INSERT INTO cms_nav_items (menu_group, label, page_id, external_url, sort_order, visible, "
                     "open_in_new_tab, updated_at) VALUES (?, ?, ?, ?, 9, 1, 0, 'x')", (group, label, pid, url))
    for _ in range(2):  # the second run changes nothing
        db.set_setting(conn, "cms_seed_2026_12_header", False)
        cms_seo._seed_2026_12_header(conn, "2026-12-26T00:00:00")
        conn.commit()
        nav = cms_seo.list_nav(conn, public_only=True)
        by = {g: [(n["label"], n["resolved_href"]) for n in nav if n["menu_group"] == g]
              for g in ("main", "tools", "pages_guide", "pages_legal")}
        assert by["main"] == [("Features", "/features"), ("Our prices", "/#pricing")]
        assert [x[0] for x in by["tools"]] == [t[1] for t in cms_seo.TOOL_NAV] + ["Chrome Extension"]
        assert [x[1] for x in by["pages_guide"]] == ["/blog", "/guides", "/how-it-works", "/#faq"]
        assert [x[1] for x in by["pages_legal"]] == ["/about", "/careers", "/contact"]


def test_saved_naukri_form_claim_is_corrected_once(cms_env):
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    conn.execute("UPDATE cms_nav_items SET subtitle = 'LinkedIn, Naukri & Workday autofill' WHERE label = 'Chrome Extension'")
    conn.execute("UPDATE cms_nav_items SET subtitle = 'my own words' WHERE label = 'Pricing'")
    db.set_setting(conn, "cms_seed_2026_12_naukri_words", False)
    cms_seo._seed_2026_12_naukri_words(conn, "2026-12-27T00:00:00")
    conn.commit()
    sub = {r["label"]: r["subtitle"] for r in conn.execute("SELECT label, subtitle FROM cms_nav_items").fetchall()}
    assert sub["Chrome Extension"] == "LinkedIn, Indeed & Workday autofill" and sub["Pricing"] == "my own words"


def test_signup_leaves_sitemap_and_new_guides_join_it(cms_env):
    """The sign-up form is noindex (once, also on existing sites); /how-it-works and the no-calls guide are listed."""
    conn = db.connect()
    cms_seo.ensure_seed(conn)
    conn.execute("UPDATE cms_pages SET robots_index = 1 WHERE builtin_key = 'signup'")  # as on a site seeded earlier
    db.set_setting(conn, "cms_seed_2026_12_signup_noindex", False)
    conn.commit()
    cms_seo._seed_2026_12_signup_noindex(conn, "2026-12-11T00:00:00")
    conn.commit()
    urls = {e["slug"]: e for e in cms_seo.get_sitemap_entries(conn)}
    assert "/signup" not in urls
    assert urls["/how-it-works"]["priority"] == 0.9 and urls["/why-no-interview-calls"]["priority"] == 0.9
    # runs only once: an admin who turns indexing back on keeps that choice
    conn.execute("UPDATE cms_pages SET robots_index = 1 WHERE builtin_key = 'signup'")
    cms_seo._seed_2026_12_signup_noindex(conn, "2026-12-12T00:00:00")
    conn.commit()
    assert conn.execute("SELECT robots_index FROM cms_pages WHERE builtin_key = 'signup'").fetchone()[0] == 1
    for p in cms_seo.BUILTIN_PAGES:
        if p["builtin_key"] in ("how-it-works", "no-interview-calls"):
            assert len(p["meta_description"]) <= 160 and len(p["seo_title"]) <= 65, p["builtin_key"]
