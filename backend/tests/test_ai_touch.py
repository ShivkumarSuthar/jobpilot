"""Sign-ups from AI answers (ChatGPT, Perplexity...): a new account is credited once, old accounts never."""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, security


@pytest.fixture()
def signup(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()

    def make(email: str) -> TestClient:
        c = TestClient(api.app)
        assert c.post("/api/auth/signup", json={"name": "A", "email": email, "password": "password123"}).status_code == 200
        return c
    return make


def test_new_account_is_credited_once_and_shows_in_admin(signup):
    c = signup("ai@x.com")
    r = c.post("/api/auth/ai-touch", json={"source": "chatgpt", "landing": "/fake-job-checker?utm_source=chatgpt.com"})
    assert r.json() == {"saved": True}
    # The first AI visit wins: a later one doesn't overwrite it.
    assert c.post("/api/auth/ai-touch", json={"source": "perplexity", "landing": "/"}).json() == {"saved": False}
    row = db.connect().execute("SELECT ai_source, ai_landing FROM users WHERE email = 'ai@x.com'").fetchone()
    assert (row["ai_source"], row["ai_landing"]) == ("chatgpt", "/fake-job-checker")

    assert c.post("/api/auth/ai-touch", json={"source": "evilbot", "landing": "/"}).status_code == 400
    assert TestClient(api.app).post("/api/auth/ai-touch", json={"source": "chatgpt"}).status_code == 401

    boss = signup("boss@x.com")
    conn = db.connect()
    conn.execute("UPDATE users SET role = 'admin' WHERE email = 'boss@x.com'")
    conn.commit()
    stats = boss.get("/api/admin/overview").json()["ai_signups"]
    # The admin (boss) is left out of signup counts.
    assert stats["total"] == 1 and stats["all_signups"] == 1 and stats["days"] == 30
    assert stats["by_source"] == [{"source": "chatgpt", "n": 1}]
    assert stats["by_landing"] == [{"path": "/fake-job-checker", "n": 1}]


def test_old_account_is_not_an_ai_signup(signup):
    c = signup("old@x.com")
    conn = db.connect()
    old = (datetime.now() - timedelta(days=10)).isoformat(timespec="seconds")
    conn.execute("UPDATE users SET created_at = ? WHERE email = 'old@x.com'", (old,))
    conn.commit()
    assert c.post("/api/auth/ai-touch", json={"source": "chatgpt", "landing": "//evil.com"}).json() == {"saved": False}
    assert db.connect().execute("SELECT ai_source FROM users WHERE email = 'old@x.com'").fetchone()["ai_source"] is None
