from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, followup, security
from agent.sources import Job


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha Rao", "email": "a@x.com", "password": "password123"}).status_code == 200
    return c


def applied(conn, uid, sid, days_ago, matching=None):
    j = db.insert_job(conn, uid, Job("t", sid, "React Developer", "Acme", "Pune", "u", "react"), [])
    db.set_status(conn, uid, j, "applied")
    conn.execute("UPDATE jobs SET applied_at = ?, matching = ? WHERE id = ?",
                 ((datetime.now() - timedelta(days=days_ago)).isoformat(timespec="seconds"),
                  __import__("json").dumps(matching or []), j))
    conn.commit()
    return j


def ids(conn, uid, now=None):
    return [r["id"] for r in followup.due(conn, uid, now)]


def test_due_after_a_week_only_without_reply(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    old, new, replied = applied(conn, uid, "1", 8), applied(conn, uid, "2", 3), applied(conn, uid, "3", 9)
    db.set_replied(conn, uid, replied, True)
    assert ids(conn, uid) == [old]
    assert new not in ids(conn, uid)


def test_two_nudges_then_stop(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    j = applied(conn, uid, "1", 8)
    db.mark_followup(conn, uid, j)
    assert ids(conn, uid) == []                                        # wait restarts
    later = datetime.now() + timedelta(days=8)
    assert ids(conn, uid, later) == [j]                                # second nudge due
    db.mark_followup(conn, uid, j)
    assert ids(conn, uid, datetime.now() + timedelta(days=30)) == []   # no third


def test_moving_back_resets_followups(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    j = applied(conn, uid, "1", 8)
    db.mark_followup(conn, uid, j)
    db.set_status(conn, uid, j, "shortlisted")
    r = db.get(conn, uid, j)
    assert r["followup_count"] == 0 and r["followup_at"] is None


def test_message_uses_only_matching_skills_and_name(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    j = applied(conn, uid, "1", 8, matching=["React", "TypeScript", "Node.js", "GraphQL"])
    m = followup.message(db.get(conn, uid, j), "Asha Rao", "Priya Sharma")
    assert m["number"] == 1 and not m["last"]
    assert m["body"].startswith("Hi Priya,") and m["body"].rstrip().endswith("Asha Rao")
    assert "React, TypeScript and Node.js" in m["body"] and "GraphQL" not in m["body"]  # at most 3
    bare = followup.message(db.get(conn, uid, applied(conn, uid, "2", 8)))
    assert bare["body"].startswith("Hello,") and "experience with" not in bare["body"]


def test_api_list_and_mark_sent(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    j = applied(conn, uid, "1", 8)
    items = client.get("/api/followups").json()
    assert [i["job"]["id"] for i in items] == [j]
    assert items[0]["message"]["body"].rstrip().endswith("Asha Rao")
    assert client.post(f"/api/jobs/{j}/followup").status_code == 200
    assert client.get("/api/followups").json() == []
    second = followup.message(db.get(conn, uid, j), "Asha Rao")
    assert second["number"] == 2 and second["last"] and "once more" in second["body"]


def test_funnel_compares_followed_up(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    a, b = applied(conn, uid, "1", 10), applied(conn, uid, "2", 10)
    applied(conn, uid, "3", 2)  # too new to compare
    db.mark_followup(conn, uid, a)
    db.set_replied(conn, uid, a, True)
    rows = {r["label"]: r for r in next(x for x in client.get("/api/stats/funnel").json()["breakdowns"]
                                        if x["id"] == "followup")["rows"]}
    assert rows["Followed up"]["replied"] == 1 and rows["No follow-up"]["applied"] == 1
    assert b
