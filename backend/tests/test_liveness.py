import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from agent import api, db, jobpage, liveness, security
from agent.sources import Job

URL = "https://jobs.example.com/123"


def fake(status=200, body="<html>React Developer at Acme. Apply now.</html>", final=URL):
    return lambda url: (status, final, body)


@pytest.mark.parametrize("status,body,final,state", [
    (404, "", URL, "closed"),
    (410, "", URL, "closed"),
    (403, "", URL, "unknown"),
    (503, "", URL, "unknown"),
    (200, "<p>React Developer</p><p>No longer accepting applications</p>", URL, "closed"),
    (200, "<p>Sorry, this position has been filled.</p>", URL, "closed"),
    (200, "<h1>Open roles</h1><p>Browse all jobs</p>", "https://jobs.example.com/", "closed"),   # redirected away
    (200, "<h1>React Developer</h1><p>Apply</p>", "https://jobs.example.com/123?ref=x", "open"),  # same job, new URL
    (200, "<h1>React Developer</h1>", URL, "open"),
])
def test_states(monkeypatch, status, body, final, state):
    monkeypatch.setattr(jobpage, "get", fake(status, body, final))
    assert liveness.check(URL, "React Developer")[0] == state


def test_closed_words_in_scripts_are_ignored(monkeypatch):
    body = "<script>var msg='no longer accepting applications';</script><h1>React Developer</h1>"
    monkeypatch.setattr(jobpage, "get", fake(body=body))
    assert liveness.check(URL, "React Developer")[0] == "open"


def test_expired_json_ld(monkeypatch):
    past = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
    ld = {"@type": "JobPosting", "title": "React Developer", "validThrough": past, "description": "x"}
    monkeypatch.setattr(jobpage, "get", fake(body=f'<script type="application/ld+json">{json.dumps(ld)}</script>React Developer'))
    assert liveness.check(URL, "React Developer")[0] == "closed"
    ld["validThrough"] = (datetime.now(timezone.utc) + timedelta(days=9)).isoformat()
    monkeypatch.setattr(jobpage, "get", fake(body=f'<script type="application/ld+json">{json.dumps(ld)}</script>React Developer'))
    assert liveness.check(URL, "React Developer")[0] == "open"


def test_blocked_or_missing_link_is_unknown(monkeypatch):
    assert liveness.check("", "x")[0] == "unknown"
    monkeypatch.setattr(jobpage, "get", lambda u: (_ for _ in ()).throw(jobpage.JobPageError("That link can't be opened.")))
    assert liveness.check(URL, "x")[0] == "unknown"


def test_due_once_a_day():
    assert liveness.due(None)
    assert not liveness.due(datetime.now().isoformat())
    assert liveness.due((datetime.now() - timedelta(hours=25)).isoformat())


def test_api_checks_once_then_caches(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "T", "email": "l@x.com", "password": "password123"})
    conn = db.connect()
    uid = db.user_by_email(conn, "l@x.com")["id"]
    jid = db.insert_job(conn, uid, Job("t", "1", "React Developer", "Acme", "Pune", URL, "react"), [])
    calls = []
    monkeypatch.setattr(jobpage, "get", lambda u: (calls.append(u), (404, u, ""))[1])
    r = c.post(f"/api/jobs/{jid}/check-open").json()
    assert r["state"] == "closed" and len(calls) == 1
    assert c.post(f"/api/jobs/{jid}/check-open").json()["state"] == "closed" and len(calls) == 1  # cached
    c.post(f"/api/jobs/{jid}/check-open?force=true")
    assert len(calls) == 2
    assert c.get(f"/api/jobs/{jid}").json()["live_state"] == "closed"
