"""Talent page (agent/talent.py): private by default, indexable only when opted in, proof backed by the resume."""
from fastapi.testclient import TestClient

from agent import db, security, social, talent

RESUME = """Asha Rao · github.com/asha-dev
Experience
- Built a React checkout used by 40,000 users, raising conversion 12%
Skills: React, TypeScript, Node.js"""


def _client(tmp_path, monkeypatch, email="t@x.com"):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    from agent import api
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "Asha Rao", "email": email, "password": "password123"})
    conn = db.connect()
    uid = db.user_by_email(conn, email)["id"]
    conn.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (RESUME, uid))
    conn.commit()
    return c, conn, uid


def _body(**kw):
    b = {"slug": "asha-rao", "published": False, "listed": False, "about": "I build React apps.",
         "skills": ["React", "TypeScript", "GraphQL"], "projects": [], "github": ""}
    b.update(kw)
    return b


def test_private_until_published(tmp_path, monkeypatch):
    c, conn, _ = _client(tmp_path, monkeypatch)
    assert c.get("/api/talent").json()["settings"]["published"] is False
    assert c.put("/api/talent", json=_body()).status_code == 200
    assert c.get("/api/public/talent/asha-rao").status_code == 404           # saved but not published
    r = c.put("/api/talent", json=_body(published=True)).json()
    assert r["preview"]["skills"] == ["React", "TypeScript"]                  # GraphQL isn't in the resume
    page = c.get("/api/public/talent/asha-rao")
    assert page.status_code == 200 and "t@x.com" not in page.text            # the address is never public
    assert page.json()["listed"] is False
    base = "https://applyalter.in"
    assert not talent.sitemap_entries(conn, base)                             # published, not listed: no sitemap
    c.put("/api/talent", json=_body(published=True, listed=True))
    assert [e["url"] for e in talent.sitemap_entries(conn, base)] == [f"{base}/talent/asha-rao"]
    c.put("/api/talent", json=_body(published=False, listed=True))           # unpublishing hides and unlists
    assert c.get("/api/public/talent/asha-rao").status_code == 404
    assert not talent.sitemap_entries(conn, base)


def test_views_count_only_when_asked(tmp_path, monkeypatch):
    c, _, _ = _client(tmp_path, monkeypatch)
    c.put("/api/talent", json=_body(published=True))
    c.get("/api/public/talent/asha-rao")
    c.get("/api/public/talent/asha-rao?count=true")
    assert c.get("/api/talent").json()["views"] == 1


def test_slug_rules(tmp_path, monkeypatch):
    c, _, _ = _client(tmp_path, monkeypatch)
    assert c.put("/api/talent", json=_body(slug="Admin")).status_code == 400
    assert c.put("/api/talent", json=_body(slug="a b")).status_code in (400, 422)
    c.put("/api/talent", json=_body())
    c2, _, _ = _client(tmp_path, monkeypatch, email="u@x.com")
    assert "taken" in c2.put("/api/talent", json=_body()).json()["detail"]


def test_projects_must_be_backed_by_resume(tmp_path, monkeypatch):
    c, _, _ = _client(tmp_path, monkeypatch)
    bad = _body(projects=[{"title": "Checkout", "text": "Scaled it to 2 million users with Kafka.", "link": ""}])
    r = c.put("/api/talent", json=bad)
    assert r.status_code == 400 and "Kafka" in r.json()["detail"]
    good = _body(projects=[{"title": "Checkout", "text": "React checkout for 40,000 users, conversion up 12%.",
                            "link": "https://example.com"}])
    assert c.put("/api/talent", json=good).status_code == 200
    js = _body(projects=[{"title": "X", "text": "React app", "link": "javascript:alert(1)"}])
    assert c.put("/api/talent", json=js).status_code == 400


def test_github_only_if_resume_links_it_and_cached(tmp_path, monkeypatch):
    c, conn, _ = _client(tmp_path, monkeypatch)
    assert c.put("/api/talent", json=_body(github="someone-else")).status_code == 400
    calls = []

    def fake(u):
        calls.append(u)
        return [{"name": "shop", "description": "React shop", "language": "TypeScript", "stars": 2,
                 "url": "https://github.com/asha-dev/shop", "homepage": "", "pushed_at": "2026-11-01"}]

    talent.github_repos(conn, "asha-dev", fetch=fake)
    talent.github_repos(conn, "Asha-Dev", fetch=fake)
    talent.github_repos(conn, "asha-dev", refresh=True, fetch=fake)  # synced moments ago: still cached
    assert calls == ["asha-dev"]
    r = c.put("/api/talent", json=_body(published=True, github="asha-dev")).json()
    assert r["preview"]["github"]["repos"][0]["name"] == "shop"


def test_parse_repos_skips_forks_and_bad_links():
    out = talent.parse_repos([
        {"name": "a", "fork": True, "html_url": "https://github.com/x/a"},
        {"name": "b", "stargazers_count": 1, "html_url": "https://github.com/x/b", "homepage": "javascript:x"},
        {"name": "c", "stargazers_count": 5, "html_url": "https://github.com/x/c", "homepage": "https://c.dev"},
    ])
    assert [r["name"] for r in out] == ["c", "b"] and out[1]["homepage"] == "" and out[0]["homepage"] == "https://c.dev"


def test_contact_only_for_published_pages(tmp_path, monkeypatch):
    c, _, _ = _client(tmp_path, monkeypatch)
    msg = {"name": "Ravi", "email": "ravi@corp.com", "company": "Corp", "message": "We'd like to talk about a role."}
    assert c.post("/api/public/talent/asha-rao/contact", json=msg).status_code == 404
    c.put("/api/talent", json=_body(published=True))
    assert c.post("/api/public/talent/asha-rao/contact", json={**msg, "website": "spam"}).json() == {"ok": True}


def test_proof_post_drops_unsupported_lines():
    kept, removed = social._keep_supported(
        "Our checkout lost users.\nI rebuilt it in React. Cut cloud cost 70% with Kafka.\nOpen to React roles.",
        RESUME, set())
    assert "Kafka" not in kept and "Open to React roles." in kept and removed == ["Cut cloud cost 70% with Kafka."]
