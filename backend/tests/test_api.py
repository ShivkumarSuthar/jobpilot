"""API tests: signup/login, per-user isolation, key handling. No network, no AI calls."""
import pytest
from fastapi.testclient import TestClient

from agent import api, db, security
from agent.sources import Job


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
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
    for path in ("/api/jobs", "/api/stats", "/api/config", "/api/keys", "/api/run"):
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


def test_keys_are_encrypted_and_masked(client, monkeypatch):
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)  # skip the network check
    signup(client, "a@x.com")
    key = "sk-ant-api03-SECRETSECRET1234"
    r = client.put("/api/keys", json={"anthropic_key": key})
    assert r.status_code == 200
    body = r.json()
    assert body["anthropic"]["set"] and key not in str(body)
    assert client.get("/api/stats").json()["anthropic_key_set"] is True

    conn = db.connect()
    stored = conn.execute("SELECT anthropic_key FROM user_settings").fetchone()[0]
    assert key not in stored  # encrypted at rest

    assert client.put("/api/keys", json={"anthropic_key": ""}).json()["anthropic"]["set"] is False


def test_adzuna_needs_both_fields(client):
    signup(client, "a@x.com")
    r = client.put("/api/keys", json={"adzuna_app_id": "abc"})
    assert r.status_code == 400


def test_invalid_claude_key_rejected(client, monkeypatch):
    from agent.llm import LLMError

    def bad(_):
        raise LLMError("This Claude API key is not valid.")

    monkeypatch.setattr(api, "verify_api_key", bad)
    signup(client, "a@x.com")
    r = client.put("/api/keys", json={"anthropic_key": "sk-ant-wrong"})
    assert r.status_code == 400 and "not valid" in r.json()["detail"]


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
