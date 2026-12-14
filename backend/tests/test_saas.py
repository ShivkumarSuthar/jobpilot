"""Admin, platform keys, daily limits and usage. No network, no AI calls."""

import pytest
from fastapi.testclient import TestClient

from agent import api, db, security


@pytest.fixture()
def app_env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)  # no network
    api.LIMITER.fails.clear()
    api.RUNS.clear()
    return tmp_path


def signup(email: str) -> TestClient:
    c = TestClient(api.app)
    r = c.post("/api/auth/signup", json={"name": email.split("@")[0], "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return c


@pytest.fixture()
def admin(app_env) -> TestClient:
    return signup("boss@x.com")


@pytest.fixture()
def user(admin) -> TestClient:
    return signup("u@x.com")


def uid_of(email: str) -> int:
    return db.user_by_email(db.connect(), email)["id"]


# ------------------------------------------------------------------ roles
def test_admin_email_account_is_admin(admin, user):
    assert admin.get("/api/auth/me").json()["role"] == "admin"
    assert user.get("/api/auth/me").json()["role"] == "user"


def test_admin_routes_are_admin_only(admin, user):
    for path in ("/api/admin/overview", "/api/admin/users", "/api/admin/settings", "/api/admin/keys"):
        assert user.get(path).status_code == 403
        assert admin.get(path).status_code == 200
    assert TestClient(api.app).get("/api/admin/users").status_code == 401


def test_signup_can_be_closed(admin):
    assert admin.put("/api/admin/settings", json={"signup_open": False}).status_code == 200
    r = TestClient(api.app).post("/api/auth/signup", json={"name": "N", "email": "n@x.com", "password": "password123"})
    assert r.status_code == 400 and "closed" in r.json()["detail"]


def test_disable_user_blocks_access(admin, user):
    uid = uid_of("u@x.com")
    assert admin.patch(f"/api/admin/users/{uid}", json={"disabled": True}).json()["disabled"] is True
    assert user.get("/api/jobs").status_code == 401   # logged out everywhere at once
    r = TestClient(api.app).post("/api/auth/login", json={"email": "u@x.com", "password": "password123"})
    assert r.status_code == 401 and "disabled" in r.json()["detail"]
    admin.patch(f"/api/admin/users/{uid}", json={"disabled": False})
    assert user.get("/api/jobs").status_code == 401   # disabling logged them out everywhere
    user.post("/api/auth/login", json={"email": "u@x.com", "password": "password123"})
    assert user.get("/api/jobs").status_code == 200


def test_admin_cannot_lock_themselves_out(admin):
    me = uid_of("boss@x.com")
    assert admin.patch(f"/api/admin/users/{me}", json={"disabled": True}).status_code == 400
    assert admin.patch(f"/api/admin/users/{me}", json={"role": "user"}).status_code == 400


def test_existing_install_only_admin_emails_become_admin(old_database, monkeypatch):
    """Installs from before roles existed: the owner's ADMIN_EMAILS account becomes admin, never "the oldest"."""
    monkeypatch.setenv("ADMIN_EMAILS", "b@x.com")
    old_database("""
        CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL,
                            name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
        INSERT INTO users (email, name, password_hash, created_at) VALUES ('a@x.com','A','h','t'), ('b@x.com','B','h','t');
    """)
    conn = db.connect()
    roles = dict(conn.execute("SELECT email, role FROM users").fetchall())
    assert roles == {"a@x.com": "user", "b@x.com": "admin"}


# ------------------------------------------------------------------ platform keys + settings
def test_platform_key_powers_all_users(admin, user):
    assert user.get("/api/stats").json()["ai_billing"] == "none"
    r = admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    assert r.status_code == 200 and r.json()["anthropic_key"]["set"]
    assert "PLATFORMKEY99" not in r.text  # only a masked preview comes back
    stored = db.connect().execute("SELECT value FROM app_settings WHERE key = 'key:anthropic_key'").fetchone()[0]
    assert "PLATFORMKEY" not in stored  # encrypted at rest

    stats = user.get("/api/stats").json()
    assert stats["ai_key_set"] and stats["ai_billing"] == "platform" and stats["ai_provider"] == "claude"
    assert stats["coins"]["balance"] > 0 and stats["coins"]["admin"] is False


def test_platform_settings_validation(admin):
    assert admin.put("/api/admin/settings", json={"scoring_model": "gpt-4"}).status_code == 400
    assert admin.put("/api/admin/settings", json={"default_run_limit": 1000}).status_code == 400
    assert admin.put("/api/admin/settings", json={"nope": 1}).status_code == 400
    r = admin.put("/api/admin/settings", json={"default_run_limit": 7})
    assert r.json()["default_run_limit"] == 7 and r.json()["writing_model"] == "claude-haiku-5-5"


def test_platform_adzuna_needs_both(admin):
    assert admin.put("/api/admin/keys", json={"adzuna_app_id": "x"}).status_code == 400


# ------------------------------------------------------------------ limits
def test_search_is_never_limited(admin, user):
    """Searches don't run AI any more (a job is scored when the user asks), so they have no daily limit."""
    admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    conn = db.connect()
    for _ in range(10):
        db.record_usage(conn, uid_of("u@x.com"), "run", "platform")
    cfg = user.get("/api/config").json()
    cfg["search"]["keywords"] = ["react"]
    user.put("/api/config", json=cfg)
    assert user.post("/api/run", json={"use_ai": True}).status_code == 200


def test_admin_pays_coins_like_users(admin):
    """Admins get welcome coins and pay per AI action like everyone, so the coin numbers are real
    (account.Context.coin_free)."""
    c = admin.get("/api/stats").json()["coins"]
    assert c["admin"] is False and isinstance(c["balance"], int)


def test_coins_checked_before_ai_call(admin, user, monkeypatch):
    from agent.sources import Job

    admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    user.post("/api/resume", files={"file": ("cv.txt", b"Experienced React developer. " * 20, "text/plain")})
    conn = db.connect()
    uid = uid_of("u@x.com")
    conn.execute("UPDATE coin_lots SET remaining = 0 WHERE user_id = ?", (uid,))   # welcome coins used up
    conn.commit()
    job_id = db.insert_job(conn, uid, Job("t", "1", "React Dev", "Acme", "Pune", "u", "react"), [])
    called = []

    class AI:
        llm = None
    monkeypatch.setattr(api, "make_ai", lambda ctx: called.append(1) or AI())
    monkeypatch.setattr(api, "write_application", lambda *a, **k: pytest.fail("AI must not run without coins"))
    r = user.post(f"/api/jobs/{job_id}/kit")
    assert r.status_code == 402 and "spark" in r.json()["detail"]


def test_usage_shows_in_admin_users(admin, user):
    class Cost:
        calls, input_tokens, output_tokens, usd = 3, 1000, 200, 0.0123

    db.record_usage(db.connect(), uid_of("u@x.com"), "run", "platform", "claude", "claude-haiku-5-5", Cost())
    rows = {u["email"]: u for u in admin.get("/api/admin/users").json()["users"]}
    assert rows["u@x.com"]["paid"] is False and rows["u@x.com"]["docs_today"] == 0
    assert rows["u@x.com"]["platform_cost_month"] == pytest.approx(0.0123)
    ov = admin.get("/api/admin/overview").json()
    # Admins are left out of user counts.
    assert ov["users"] == 1 and ov["searches_today"] == 1 and ov["ai_docs_today"] == 0


# ------------------------------------------------------------------ AI cost settings are admin-only
def test_admin_cost_settings_override_user_config(admin, user):
    r = admin.put("/api/admin/settings", json={"max_jobs_to_score_per_run": 7, "min_skill_matches": 4,
                                               "show_min_score": 75, "max_description_chars": 3000})
    assert r.status_code == 200
    cfg = user.get("/api/config").json()
    cfg["ai"].update(max_jobs_to_score_per_run=50, min_skill_matches=0, show_min_score=0, max_description_chars=20000)
    saved = user.put("/api/config", json=cfg).json()["ai"]
    again = user.get("/api/config").json()["ai"]
    for ai in (saved, again):
        assert (ai["max_jobs_to_score_per_run"], ai["min_skill_matches"], ai["show_min_score"],
                ai["max_description_chars"]) == (7, 4, 75, 3000)


def test_cost_settings_validated(admin):
    assert admin.put("/api/admin/settings", json={"show_min_score": 101}).status_code == 400
    assert admin.put("/api/admin/settings", json={"max_description_chars": 10}).status_code == 400
