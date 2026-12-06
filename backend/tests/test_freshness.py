"""Portal freshness (agent/freshness.py): only portals the user tracks, stale after their window."""
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from agent import db, freshness, security


def _client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    from agent import api
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "Asha", "email": "f@x.com", "password": "password123"})
    return c


def test_untracked_portals_are_never_stale(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    ps = c.get("/api/profile/freshness").json()["portals"]
    assert {p["portal"] for p in ps} == set(freshness.PORTALS)
    assert all(p["refreshed_at"] is None and not p["stale"] for p in ps)


def test_mark_then_stale_after_window(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    r = c.post("/api/profile/refreshed", json={"portal": "naukri", "via": "extension"})
    naukri = next(p for p in r.json()["portals"] if p["portal"] == "naukri")
    assert naukri["days"] == 0 and not naukri["stale"] and naukri["via"] == "extension"

    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    freshness.mark(conn, uid, "naukri", now=datetime.now() - timedelta(days=8))
    freshness.mark(conn, uid, "linkedin", now=datetime.now() - timedelta(days=8))
    by = {p["portal"]: p for p in freshness.status(conn, uid)}
    assert by["naukri"]["stale"]            # Naukri: 7 days
    assert not by["linkedin"]["stale"]      # LinkedIn: 10 days

    assert c.post("/api/profile/refreshed", json={"portal": "monster"}).status_code == 422
    r = c.delete("/api/profile/refreshed/naukri")
    assert next(p for p in r.json()["portals"] if p["portal"] == "naukri")["refreshed_at"] is None


def test_needs_login(tmp_path, monkeypatch):
    from agent import api
    assert TestClient(api.app).get("/api/profile/freshness").status_code == 401
