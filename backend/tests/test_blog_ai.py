"""AI blog drafts (Gemini): saved as a draft with clean HTML, and never publishable while [VERIFY] notes remain."""
import pytest
from fastapi.testclient import TestClient

from agent import api, blog_ai, cms_seo, security
from agent.llm import LLMError

ANSWER = {
    "title": "Data Analyst Resume for Freshers: A Practical Guide",
    "slug": "data-analyst-resume-freshers",
    "excerpt": "What to put on a fresher data analyst resume.",
    "seo_title": "Data Analyst Resume for Freshers",
    "meta_description": "How to write a data analyst resume as a fresher in India: skills, projects and format.",
    "focus_keyword": "data analyst resume for freshers",
    "content_html": ('<h2>Start with skills</h2><p onclick="x">Use the <a href="/ats-resume-checker">ATS checker</a>.'
                     '<script>alert(1)</script></p><p>Starting pay is [VERIFY: fresher data analyst salary range].</p>'),
    "faqs": [{"question": "Do freshers need SQL?", "answer": "Yes, most posts ask for it."}],
    "tags": ["resume", "data analyst"],
}


class FakeGemini:
    def __init__(self):
        self.calls = []

    def ask(self, **kw):
        self.calls.append(kw)
        return dict(ANSWER)


@pytest.fixture()
def admin(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    cms_seo.reset_cache()
    c = TestClient(api.app)
    # boss@x.com is an admin email in tests/conftest.py
    assert c.post("/api/auth/signup", json={"name": "Boss", "email": "boss@x.com", "password": "password123"}).status_code == 200
    yield c
    cms_seo.reset_cache()


def test_draft_is_saved_clean_and_cannot_be_published_unchecked(admin, monkeypatch):
    fake = FakeGemini()
    monkeypatch.setattr(blog_ai, "llm", lambda conn: (fake, "gemini-test"))
    monkeypatch.setattr(blog_ai, "market_facts", lambda conn, text: {
        "role": "Data Analyst", "sample": 40, "openings": 90, "window_days": 30, "url": "/jobs-in/india/data-analyst",
        "skills": [{"skill": "SQL", "pct": 80, "category": "data"}]})

    r = admin.post("/api/admin/blog/ai/draft", json={"title": "Data analyst resume for freshers", "category": "Resume Tips"})
    assert r.status_code == 200, r.text
    res = r.json()
    post = res["post"]
    assert post["status"] == "draft" and post["slug"] == "data-analyst-resume-freshers" and post["category"] == "Resume Tips"
    assert "<script" not in post["content_html"] and "onclick" not in post["content_html"]
    assert '<a href="/ats-resume-checker">' in post["content_html"]
    assert res["verify"] == ["fresher data analyst salary range"]
    brief = fake.calls[0]["user"]
    assert "SQL 80%" in brief and "/jobs-in/india/data-analyst" in brief and "/fake-job-checker" in brief

    # The same topic again gets a free slug instead of failing.
    again = admin.post("/api/admin/blog/ai/draft", json={"title": "Data analyst resume for freshers"}).json()
    assert again["post"]["slug"] == "data-analyst-resume-freshers-2"

    pid = post["id"]
    bulk = admin.post("/api/admin/blog/posts/status", json={"ids": [pid], "status": "published"})
    assert bulk.status_code == 400 and "VERIFY" in bulk.json()["detail"]
    one = admin.put(f"/api/admin/blog/posts/{pid}", json={**post, "status": "published"})
    assert one.status_code == 400

    checked = post["content_html"].replace("[VERIFY: fresher data analyst salary range]", "a range that depends on the city")
    ok = admin.put(f"/api/admin/blog/posts/{pid}", json={**post, "content_html": checked, "status": "published"})
    assert ok.status_code == 200, ok.text
    assert ok.json()["status"] == "published"


def test_draft_without_gemini_key_says_what_to_do(admin, monkeypatch):
    def no_key(conn):
        raise LLMError(blog_ai.NO_KEY_MSG)
    monkeypatch.setattr(blog_ai, "llm", no_key)
    r = admin.post("/api/admin/blog/ai/draft", json={"title": "Data analyst resume for freshers"})
    assert r.status_code == 503 and "Gemini" in r.json()["detail"]
    assert admin.post("/api/admin/blog/ai/draft", json={"title": "x"}).status_code == 400


def test_hand_written_posts_are_seeded_as_drafts_with_working_links(admin):
    import re

    from agent import blog_drafts

    posts = {p["slug"]: p for p in admin.get("/api/admin/blog/posts").json()["posts"]}
    for d in blog_drafts.POSTS:
        assert posts[d["slug"]]["status"] == "draft"  # code never publishes a post
        assert "[VERIFY" not in d["content_html"]
    public = {p["slug"] for p in admin.get("/api/public/blog/posts").json()["posts"]}
    assert not public & {d["slug"] for d in blog_drafts.POSTS}
    # Every internal link points at a page the site has.
    from pathlib import Path

    app_dir = Path(__file__).resolve().parents[2] / "frontend" / "src" / "app"
    for d in blog_drafts.POSTS:
        for href in re.findall(r'href="(/[^"#?]*)"', d["content_html"]):
            assert (app_dir / href.strip("/")).is_dir(), href
