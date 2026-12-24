from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, notify, security


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha Rao", "email": "a@x.com", "password": "password123"}).status_code == 200
    return c


def test_bell_dedupes_reads_resolves_and_mutes(client):
    conn = db.connect()
    uid = conn.execute("SELECT id FROM users").fetchone()["id"]
    notify.push(conn, uid, "daily_ready", "daily_ready", "3 new jobs")
    notify.push(conn, uid, "daily_ready", "daily_ready", "5 new jobs", link="/dashboard")  # replaces, not repeats
    notify.push_admins(conn, "admin_payment", "pay:1", "₹99 payment")  # no admins: nobody gets it
    r = client.get("/api/notifications").json()
    assert r["unread"] == 1 and [i["title"] for i in r["items"]] == ["5 new jobs"]

    assert client.post("/api/notifications/read", json={}).status_code == 200
    assert client.get("/api/notifications").json()["unread"] == 0
    notify.push(conn, uid, "sparks_low", "low_sparks", "Only 2 Sparks left", once=True)
    notify.push(conn, uid, "sparks_low", "low_sparks", "Only 1 Spark left", once=True)  # once: kept as it was
    assert any(i["title"] == "Only 2 Sparks left" for i in client.get("/api/notifications").json()["items"])

    notify.resolve(conn, uid, "daily_ready")
    assert client.put("/api/notifications/settings", json={"off": ["task", "nonsense"]}).json() == {"off": ["task"]}
    client.post("/api/notifications/task-done", json={"title": "Cover letter is ready", "link": "/jobs/1"})
    titles = [i["title"] for i in client.get("/api/notifications").json()["items"]]
    assert titles == ["Only 2 Sparks left"]

    # old ones are pruned; an outside link is never stored
    conn.execute("UPDATE notifications SET created_at = ?", ((datetime.now() - timedelta(days=40)).isoformat(),))
    conn.commit()
    client.put("/api/notifications/settings", json={"off": []})
    client.post("/api/notifications/task-done", json={"title": "Done", "link": "//evil.example"})
    assert len(client.get("/api/notifications").json()["items"]) == 2  # reading the bell never deletes
    assert notify.prune(conn) >= 1  # the scheduler does, once a day
    items = client.get("/api/notifications").json()["items"]
    assert [(i["title"], i["link"]) for i in items] == [("Done", "")]
    conn.close()


def test_admin_bell_errors_budget_sources(client):
    from agent import errors, notify as n
    conn = db.connect()
    uid = conn.execute("SELECT id FROM users").fetchone()["id"]
    conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (uid,))
    conn.commit()
    for _ in range(10):  # new error -> notice; its 10th time -> unread again with the count
        errors.record("ai", "scoring", RuntimeError("model down"))
    rows = conn.execute("SELECT key, title FROM notifications WHERE kind = 'admin_error'").fetchall()
    assert len(rows) == 1 and rows[0]["title"].startswith("Error happened 10 times")
    errors.resolve(conn, rows[0]["key"][4:])
    assert not conn.execute("SELECT 1 FROM notifications WHERE kind = 'admin_error'").fetchone()

    n._budget_day = ""
    n.budget_hit()
    n.budget_hit()
    db.record_source_usage(conn, "naukri", calls=6, errors=6)
    db.record_source_usage(conn, "indeed", calls=6, jobs=40, errors=1)
    n.check_sources(conn, force=True)
    kinds = sorted(r["kind"] for r in conn.execute("SELECT kind FROM notifications"))
    assert kinds == ["admin_budget", "admin_source"]
    assert client.get("/api/notifications?admin=1").json()["unread"] == 2
    conn.close()


def test_logout_ends_that_login_on_the_server(client):
    token = client.cookies.get("session")
    assert client.get("/api/auth/me").status_code == 200
    client.post("/api/auth/logout")
    client.cookies.set("session", token)  # a copied cookie no longer works
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/openapi.json").status_code == 404  # API docs are off unless API_DOCS=1
