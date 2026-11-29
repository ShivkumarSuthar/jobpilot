import pytest
from fastapi.testclient import TestClient

from agent import api, db, errors, mailer, security


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    mailer.OUTBOX.clear()
    errors._sent_today.clear()
    api.CLIENT_ERRORS.clear()
    c = TestClient(api.app, raise_server_exceptions=False)
    c.post("/api/auth/signup", json={"name": "Boss", "email": "admin@x.com", "password": "password123"})
    return c


def boom(job_id: int):
    raise RuntimeError("database exploded with api_key=sk-ant-abcdef123456789")


def test_unexpected_error_is_recorded_grouped_and_scrubbed(env, monkeypatch):
    monkeypatch.setattr(api.db, "get", lambda conn, uid, job_id: boom(job_id))
    for _ in range(3):
        r = env.get("/api/jobs/12")
        assert r.status_code == 500 and "reported" in r.json()["detail"]
    env.get("/api/jobs/99")  # same bug, other id: same group
    rows = env.get("/api/admin/errors").json()
    assert len(rows) == 1
    e = rows[0]
    assert (e["source"], e["place"], e["kind"], e["count"]) == ("api", "GET /api/jobs/{job_id}", "RuntimeError", 4)
    assert "sk-ant-abcdef1234" not in e["message"] + e["detail"] and "[hidden]" in e["message"]
    assert env.delete(f"/api/admin/errors/{e['fingerprint']}").json()["ok"]
    assert env.get("/api/admin/errors").json() == []


def test_admin_emailed_once_per_error_per_day(env, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    for _ in range(3):
        errors.record("run", "agent run", ValueError("bad"))
    sent = [m for m in mailer.OUTBOX if m["Subject"].startswith("ApplyAlter error")]
    assert len(sent) == 1 and sent[0]["To"] == "admin@x.com" and "agent run" in sent[0]["Subject"]
    errors.record("run", "agent run", KeyError("other"))  # a different error: its own email
    assert len([m for m in mailer.OUTBOX if m["Subject"].startswith("ApplyAlter error")]) == 2


def test_no_email_without_smtp(env):
    errors.record("run", "agent run", ValueError("bad"))
    assert not [m for m in mailer.OUTBOX if m["Subject"].startswith("ApplyAlter error")]


def test_browser_errors_and_rate_limit(env):
    for _ in range(25):
        assert env.post("/api/client-error", json={"message": "x is undefined", "stack": "at Page", "page": "/jobs/42?tab=mail"}).status_code == 204
    rows = env.get("/api/admin/errors").json()
    assert rows[0]["place"] == "/jobs/{id}" and rows[0]["count"] == 20  # capped per address per hour


def test_errors_admin_only(env):
    u = TestClient(api.app)
    u.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    assert u.get("/api/admin/errors").status_code == 403


def test_health(env, monkeypatch):
    assert env.get("/api/health").json() == {"ok": True, "db": True, "version": api.app.version}
    monkeypatch.setattr(api.db, "connect", lambda: (_ for _ in ()).throw(OSError("disk")))
    assert env.get("/api/health").status_code == 503


def test_record_never_raises(monkeypatch):
    monkeypatch.setattr(errors.db, "connect", lambda: (_ for _ in ()).throw(OSError("no db")))
    errors.record("api", "x", ValueError("y"))  # must not raise


def test_ping_works_without_the_database(env, monkeypatch):
    monkeypatch.setattr(api.db, "connect", lambda: (_ for _ in ()).throw(OSError("disk")))
    assert env.get("/api/ping").json() == {"ok": True}
