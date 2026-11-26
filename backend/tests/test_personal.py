"""Personal-tool safety: owner lock, closed signups, signup rate limit."""
import pytest
from fastapi.testclient import TestClient

from agent import api, db, platform_settings, security


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    return TestClient(api.app)


def signup(c, email):
    return c.post("/api/auth/signup", json={"name": "T", "email": email, "password": "password123"})


def test_signup_closed_by_default_after_owner(client, monkeypatch):
    monkeypatch.setitem(platform_settings.DEFAULTS, "signup_open", False)  # the real default
    assert signup(client, "owner@x.com").status_code == 200
    r = signup(TestClient(api.app), "stranger@x.com")
    assert r.status_code == 400 and "closed" in r.json()["detail"]


def test_real_default_is_closed():
    import re
    from pathlib import Path

    src = Path(platform_settings.__file__).read_text(encoding="utf-8")
    assert re.search(r'"signup_open":\s*False', src)  # conftest opens it for the other tests


def test_admin_email_locks_first_account(client, monkeypatch):
    monkeypatch.setenv("ADMIN_EMAIL", "Owner@X.com")
    r = signup(client, "someone-else@x.com")
    assert r.status_code == 400 and "private" in r.json()["detail"]
    assert signup(client, "owner@x.com").status_code == 200
    conn = db.connect()
    assert db.user_by_email(conn, "owner@x.com")["role"] == "admin"


def test_signup_rate_limited_per_ip(client):
    codes = [signup(client, f"u{i}@x.com").status_code for i in range(6)]
    assert codes[:5] == [200] * 5 and codes[5] == 429
