"""API tests: signup/login, per-user isolation, key handling. No network, no AI calls."""
import pytest
from fastapi.testclient import TestClient

from agent import api, db, security
from agent.sources import Job


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)  # no legacy import in tests
    api.LIMITER.fails.clear()
    return TestClient(api.app)


def signup(c: TestClient, email: str, password: str = "password123") -> TestClient:
    r = c.post("/api/auth/signup", json={"name": "Test", "email": email, "password": password})
    assert r.status_code == 200, r.text
    return c


def test_routes_require_login(client):
    for path in ("/api/jobs", "/api/stats", "/api/config", "/api/run"):
        assert client.get(path).status_code == 401


def test_signup_login_logout(client):
    signup(client, "a@x.com")
    assert client.get("/api/auth/me").json()["email"] == "a@x.com"
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/login", json={"email": "A@X.com", "password": "password123"}).status_code == 200
    assert client.get("/api/auth/me").status_code == 200


@pytest.mark.parametrize("body,msg", [
    ({"name": "T", "email": "bad", "password": "password123"}, "email"),
    ({"name": "T", "email": "b@x.com", "password": "short"}, "Password"),
])
def test_signup_validation(client, body, msg):
    r = client.post("/api/auth/signup", json=body)
    assert r.status_code == 400 and msg in r.json()["detail"]


def test_duplicate_email(client):
    signup(client, "a@x.com")
    r = client.post("/api/auth/signup", json={"name": "T", "email": "a@x.com", "password": "password123"})
    assert r.status_code == 400


def test_login_rate_limit(client):
    signup(client, "a@x.com")
    for _ in range(5):
        assert client.post("/api/auth/login", json={"email": "a@x.com", "password": "nope"}).status_code == 401
    r = client.post("/api/auth/login", json={"email": "a@x.com", "password": "password123"})
    assert r.status_code == 429


def test_users_cannot_see_each_others_jobs(client):
    a = signup(client, "a@x.com")
    conn = db.connect()
    uid_a = db.user_by_email(conn, "a@x.com")["id"]
    job_id = db.insert_job(conn, uid_a, Job("t", "1", "React Dev", "Acme", "Pune", "u", "react"), ["react"])
    assert len(a.get("/api/jobs").json()) == 1

    b = TestClient(api.app)
    signup(b, "b@x.com")
    assert b.get("/api/jobs").json() == []
    assert b.get(f"/api/jobs/{job_id}").status_code == 404
    assert b.patch(f"/api/jobs/{job_id}", json={"status": "applied"}).status_code == 404
    assert db.get(conn, uid_a, job_id)["status"] == "new"


def test_users_cannot_add_own_keys(client):
    """Only the admin's platform keys are used; the user key routes are gone."""
    signup(client, "a@x.com")
    assert client.put("/api/keys", json={"anthropic_key": "sk-ant-api03-USERSOWNKEY1"}).status_code in (404, 405)
    assert client.get("/api/keys").status_code in (404, 405)
    stats = client.get("/api/stats").json()
    assert "anthropic_key_set" not in stats and stats["ai_billing"] == "none"


def test_config_roundtrip_and_validation(client):
    signup(client, "a@x.com")
    cfg = client.get("/api/config").json()
    cfg["profile"]["name"] = "Asha"
    assert client.put("/api/config", json=cfg).json()["profile"]["name"] == "Asha"
    cfg["ai"]["scoring_model"] = "not-a-model"
    assert client.put("/api/config", json=cfg).status_code == 400


def test_resume_upload(client):
    signup(client, "a@x.com")
    r = client.post("/api/resume", files={"file": ("cv.txt", b"Experienced React developer. " * 20, "text/plain")})
    assert r.status_code == 200
    assert client.get("/api/stats").json()["resume_found"] is True
    assert client.post("/api/resume", files={"file": ("cv.exe", b"x" * 400)}).status_code == 400


# ------------------------------------------------------------------ tailored resume per job
FAKE_RESUME = {
    "name": "Asha", "headline": "Frontend Developer - React", "contact": {"email": "a@x.com", "phone": "",
    "location": "Pune", "links": []}, "summary": "React developer.", "skills": [{"group": "Frontend", "items": ["React"]}],
    "experience": [{"title": "Dev", "company": "Acme", "location": "", "start": "2023", "end": "Present",
                    "bullets": ["Built React UI"]}], "projects": [], "education": [], "certifications": [],
    "other_sections": [], "notes": {"keywords_used": ["React"], "not_claimed": ["GraphQL"], "changes": "Reordered."},
}


def test_create_job_resume_and_edit(client, monkeypatch):
    from types import SimpleNamespace

    from agent.llm import CostTracker

    signup(client, "a@x.com")
    client.post("/api/resume", files={"file": ("cv.txt", b"Experienced React developer. " * 20, "text/plain")})
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    job_id = db.insert_job(conn, uid, Job("t", "1", "React Dev", "Acme", "Pune", "u", "react graphql"), ["react"])

    fake_llm = SimpleNamespace(ask=lambda **kw: dict(FAKE_RESUME, extra_field="dropped"), cost=CostTracker())
    monkeypatch.setattr(api, "make_ai", lambda ctx: SimpleNamespace(
        llm=fake_llm, provider="claude", writing_model="claude-sonnet-5-5", billing="own"))
    r = client.post(f"/api/jobs/{job_id}/resume")
    assert r.status_code == 200, r.text
    assert "extra_field" not in r.json()["tailored_resume"]

    job = client.get(f"/api/jobs/{job_id}").json()
    assert job["tailored_resume"]["notes"]["not_claimed"] == ["GraphQL"] and job["status"] == "shortlisted"
    assert "tailored_resume" not in client.get("/api/jobs").json()[0]   # list stays small

    edited = dict(job["tailored_resume"], summary="Edited by me.")
    assert client.put(f"/api/jobs/{job_id}/resume", json=edited).json()["tailored_resume"]["summary"] == "Edited by me."
    assert client.put(f"/api/jobs/{job_id}/resume", json=[1, 2]).status_code in (400, 422)
    assert conn.execute("SELECT kind FROM usage").fetchone()[0] == "resume"


def test_job_resume_other_user_404(client):
    signup(client, "a@x.com")
    assert client.post("/api/jobs/999/resume").status_code == 404


def test_cover_letter_and_hr_email(client, monkeypatch):
    from types import SimpleNamespace

    from agent.llm import CostTracker

    signup(client, "a@x.com")
    client.post("/api/resume", files={"file": ("cv.txt", b"Experienced React developer. " * 20, "text/plain")})
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    job_id = db.insert_job(conn, uid, Job("t", "1", "React Dev", "Acme", "Pune", "u", "react"), ["react"])

    def ask(**kw):
        if kw.get("schema"):
            return {"subject": "Application: React Dev - Asha", "body": "Hi Hiring Team, ..."}
        return "Dear Hiring Manager,\n\n...\n\nSincerely,\nAsha\n"

    fake = SimpleNamespace(ask=ask, cost=CostTracker())
    monkeypatch.setattr(api, "make_ai", lambda ctx: SimpleNamespace(
        llm=fake, provider="claude", writing_model="claude-sonnet-5-5", billing="own"))

    assert client.post(f"/api/jobs/{job_id}/cover-letter").json()["cover_letter"].startswith("Dear Hiring Manager")
    assert client.post(f"/api/jobs/{job_id}/email").json()["hr_email"]["subject"] == "Application: React Dev - Asha"
    job = client.get(f"/api/jobs/{job_id}").json()
    assert job["has_cover_letter"] and job["hr_email"]["body"].startswith("Hi Hiring Team")

    assert client.put(f"/api/jobs/{job_id}/cover-letter", json={"text": " My edit "}).json()["cover_letter"] == "My edit"
    r = client.put(f"/api/jobs/{job_id}/email", json={"subject": "New", "body": "Edited"})
    assert r.json()["hr_email"] == {"subject": "New", "body": "Edited"}
    kinds = sorted(k for (k,) in conn.execute("SELECT kind FROM usage"))
    assert kinds == ["cover_letter", "email"]


def test_no_fake_profile_defaults_and_review_flag(client):
    signup(client, "a@x.com")
    cfg = client.get("/api/config").json()
    assert cfg["profile"]["experience_years"] is None and cfg["profile"]["min_salary_lpa"] is None
    assert client.get("/api/stats").json()["search_reviewed"] is False
    cfg["profile"]["experience_years"] = "3"
    saved = client.put("/api/config", json=cfg).json()
    assert saved["profile"]["experience_years"] == 3
    assert client.get("/api/stats").json()["search_reviewed"] is True
    cfg["profile"]["experience_years"] = "lots"
    assert client.put("/api/config", json=cfg).status_code == 400


def test_scoring_prompt_does_not_invent_experience():
    from agent.config import default_config
    from agent.scorer import build_system_prompt

    prompt = build_system_prompt(default_config(), "resume text")
    assert "not stated by the candidate" in prompt and "None years" not in prompt


def test_forgot_password_is_honest_without_email(client):
    r = client.post("/api/auth/forgot", json={"email": "a@x.com"})
    assert r.status_code == 503 and "isn't set up" in r.json()["detail"]


def test_builtin_company_count_is_real(client):
    """The count shown to users is the companies really in the catalog (agent/catalog.py)."""
    from agent.catalog import _seed_batches

    signup(client, "a@x.com")
    r = client.get("/api/sources/companies").json()
    # Every seed batch is added on first use; the endpoint lists distinct company names.
    seeded = {name for rows in _seed_batches().values() for name, _system, _ident in rows}
    assert r["count"] == len(seeded) == len(r["companies"])


@pytest.mark.blank_new_user
def test_new_user_starts_with_empty_search_and_cannot_run_yet(client):
    signup(client, "a@x.com")
    cfg = client.get("/api/config").json()
    for k in ("keywords", "locations", "skills", "title_must_include"):
        assert cfg["search"][k] == [], k  # no example React/Bangalore values shown as if they were the user's
    r = client.post("/api/run", json={"use_ai": False})
    assert r.status_code == 400 and "Settings" in r.json()["detail"]
    # Saving without a role is allowed (e.g. just the name) but doesn't count as a reviewed search
    assert client.put("/api/config", json=cfg).status_code == 200
    assert client.get("/api/stats").json()["search_reviewed"] is False
    assert client.post("/api/run", json={"use_ai": False}).status_code == 400  # still can't search

    cfg["search"]["keywords"] = ["Java developer"]
    saved = client.put("/api/config", json=cfg).json()
    assert saved["search"]["keywords"] == ["Java developer"]
    assert "java developer" in saved["search"]["title_must_include"]  # filled from the role
    assert client.get("/api/config").json()["search"]["keywords"] == ["Java developer"]  # kept once saved


@pytest.mark.blank_new_user
def test_resume_fills_empty_search_for_new_user(client):
    signup(client, "a@x.com")
    resume = b"Frontend developer. 3 years of React, TypeScript, JavaScript, Next.js, HTML, CSS and Redux. " * 5
    assert client.post("/api/resume", files={"file": ("cv.txt", resume, "text/plain")}).status_code == 200
    s = client.get("/api/config").json()["search"]
    assert s["keywords"] and s["skills"] and s["title_must_include"]
    assert s["locations"] == []  # cities are never guessed


def test_me_reports_setup_steps(client):
    signup(client, "setup@x.com")
    setup = client.get("/api/auth/me").json()["setup"]
    assert setup == {"resume": False, "target_role": False, "apply_profile": False, "details": False}
    r = client.post("/api/resume", files={"file": ("cv.txt", b"Experienced React developer. " * 20, "text/plain")})
    assert r.status_code == 200, r.text
    assert client.get("/api/auth/me").json()["setup"]["resume"] is True
    cfg = client.get("/api/config").json()
    cfg["search"]["keywords"] = ["Data Analyst"]
    assert client.put("/api/config", json=cfg).status_code == 200
    assert client.get("/api/auth/me").json()["setup"]["target_role"] is True
    # details = what no company form goes out without; a missing one keeps the website on /onboarding
    details = {"first_name": "Asha", "phone": "+91 98765 43210", "city": "Pune", "experience_years": ""}
    assert client.put("/api/apply/profile", json=details).status_code == 200
    assert client.get("/api/auth/me").json()["setup"]["details"] is False
    assert client.put("/api/apply/profile", json={**details, "experience_years": 0}).status_code == 200  # a fresher
    assert client.get("/api/auth/me").json()["setup"]["details"] is True
