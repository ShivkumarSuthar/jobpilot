"""Starter settings come from the resume (M4 of the 27 Nov launch audit): new users no longer all get
'React developer in Bangalore' settings."""
import pytest
from fastapi.testclient import TestClient

from agent import api, db, personalize, security
from agent.config import default_config, validate_config

FRONTEND = """Asha Verma - Frontend Developer
Experience: Acme Labs, Jan 2022 - Present. Built React and Next.js apps in TypeScript with Redux and Tailwind.
React hooks, React performance tuning, Jest tests, Git, REST APIs. Skills: React, Next.js, TypeScript, HTML, CSS."""

BACKEND = """Ravi Kumar - Backend Engineer
2019 - 2024 at Infra Co: Python, Django, Django REST framework, PostgreSQL, Redis, Docker, Celery.
Built Python services and REST APIs; PostgreSQL tuning; Docker deploys. Skills: Python, Django, SQL, AWS."""

FLUTTER = """Mobile developer. Flutter and Dart apps for Android and iOS since 2021. Firebase, REST APIs, Git.
Flutter widgets, Flutter state management, published Android apps."""


def test_frontend_resume():
    cfg, summary = personalize.from_resume(default_config("A"), FRONTEND)
    assert summary["role"] == "frontend"
    assert cfg["search"]["keywords"][:2] == ["Frontend Developer", "React Developer"]
    assert "next.js" in cfg["search"]["skills"] and "tailwind" in cfg["search"]["skills"]
    assert "frontend" in cfg["search"]["title_must_include"]
    assert summary["experience_years"] and summary["experience_years"] >= 4
    validate_config(cfg)  # still valid settings


def test_backend_resume_is_not_react():
    cfg, summary = personalize.from_resume(default_config("R"), BACKEND)
    assert summary["role"] == "backend"
    assert "react" not in cfg["search"]["skills"]
    assert "python" in cfg["search"]["skills"] and "django" in cfg["search"]["skills"]
    assert cfg["search"]["keywords"][:2] == ["Backend Developer", "Python Developer"]


def test_mobile_resume():
    cfg, summary = personalize.from_resume(default_config("M"), FLUTTER)
    assert summary["role"] == "mobile"
    assert "flutter" in cfg["search"]["skills"]


def test_too_little_text_changes_nothing():
    cfg = default_config("X")
    assert personalize.from_resume(cfg, "Hello, I am a person.") == (cfg, None)


def test_known_experience_is_kept():
    cfg = default_config("A")
    cfg["profile"]["experience_years"] = 2
    new, summary = personalize.from_resume(cfg, FRONTEND)
    assert new["profile"]["experience_years"] == 2 and summary["experience_years"] is None


# ------------------------------------------------------------------ through the API
def _client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "R", "email": "r@x.com", "password": "password123"}).status_code == 200
    return c


def upload(c, text):
    return c.post("/api/resume", files={"file": ("cv.txt", (text * 3).encode(), "text/plain")}).json()


def test_upload_personalizes_untouched_settings(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    r = upload(c, BACKEND)
    assert r["personalized"]["role"] == "backend"
    cfg = c.get("/api/config").json()
    assert "django" in cfg["search"]["skills"]
    stats = c.get("/api/stats").json()
    assert stats["search_from_resume"] and not stats["search_reviewed"]  # still asked to review


def test_upload_never_overwrites_saved_settings(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    cfg = c.get("/api/config").json()
    cfg["search"]["skills"] = ["cobol", "fortran", "pascal"]
    assert c.put("/api/config", json=cfg).status_code == 200
    r = upload(c, BACKEND)
    assert r["personalized"] is None
    assert c.get("/api/config").json()["search"]["skills"] == ["cobol", "fortran", "pascal"]


def test_new_resume_refreshes_resume_made_settings(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    upload(c, FRONTEND)
    upload(c, BACKEND)
    assert "django" in c.get("/api/config").json()["search"]["skills"]


# ------------------------------------------------------------------ new accounts start empty (no template data)
def _blank(cfg):
    from agent.config import blank_template_search

    return blank_template_search(cfg)


def test_no_clear_role_searches_by_top_skills(monkeypatch):
    monkeypatch.setattr(personalize.R, "suggest", lambda text: {"roles": [], "more": [], "areas": []})
    cfg, summary = personalize.from_resume(_blank(default_config("N")), BACKEND)
    assert summary and 1 <= len(cfg["search"]["keywords"]) <= 2
    assert set(cfg["search"]["keywords"]) <= set(cfg["search"]["skills"])
    validate_config(cfg)


def test_experienced_resume_skips_internships():
    cfg, _ = personalize.from_resume(_blank(default_config("R")), BACKEND)
    assert cfg["search"]["title_exclude"] == ["intern", "internship", "trainee"]


@pytest.mark.blank_new_user
def test_new_account_shows_no_template_search(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    s = c.get("/api/config").json()["search"]
    for k in ("keywords", "locations", "skills", "title_must_include", "title_exclude"):
        assert s[k] == [], k


@pytest.mark.blank_new_user
def test_saving_only_a_name_keeps_resume_autofill(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    cfg = c.get("/api/config").json()
    cfg["profile"]["name"] = "Ravi"
    assert c.put("/api/config", json=cfg).status_code == 200  # no role yet is fine
    assert c.get("/api/stats").json()["search_reviewed"] is False
    r = upload(c, BACKEND)
    assert r["personalized"] and r["personalized"]["role"] == "backend"
    after = c.get("/api/config").json()
    assert after["profile"]["name"] == "Ravi" and "django" in after["search"]["skills"]
