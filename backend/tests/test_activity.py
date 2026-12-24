"""What people do: actions seen by the API, screens + active time from the clients, visits, the admin views."""
import pytest
from fastapi.testclient import TestClient

from agent import activity, api, db, security


@pytest.fixture()
def make_client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    activity._rate.clear()
    with activity._lock:
        activity._queue.clear()
    return lambda: TestClient(api.app)


def signup(c, email, name="Priya Sharma"):
    r = c.post("/api/auth/signup", json={"name": name, "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def beat(c, sid="visit-aaaa1", seconds=30, events=(), client="web"):
    r = c.post("/api/events", json={"client": client, "sid": sid, "active_seconds": seconds,
                                    "events": [{"event": e, "page": p} for e, p in events]})
    assert r.status_code == 204, r.text


def test_visits_minutes_and_timeline(make_client):
    admin, user = make_client(), make_client()
    signup(admin, "boss@x.com", "Boss")
    uid = signup(user, "u@x.com")
    beat(user, events=[("view", "/jobs/123?q=secret+search")])
    beat(user, seconds=500)  # one heartbeat can't claim more than BEAT_MAX_S
    beat(user, sid="visit-bbbb2", seconds=60, client="extension", events=[("view", "job:overview")])
    user.put("/api/config", json={})  # an action, whatever its answer
    activity.flush()

    d = admin.get(f"/api/admin/activity/user/{uid}").json()
    assert d["visits"] == 2
    assert d["minutes"] == round((30 + activity.BEAT_MAX_S + 60) / 60, 1)
    assert d["extension_minutes"] == 1.0
    pages = [t["page"] for t in d["timeline"]]
    assert "/jobs/{id}" in pages  # ids grouped, the query (a search) never stored
    assert not any("secret" in p for p in pages)
    assert any(t["kind"] == "action" and t["page"] == "/api/config" for t in d["timeline"])
    web = next(s for s in d["sessions"] if s["client"] == "web")
    assert web["views"] == 1 and web["actions"] == 1  # the action joined the open web visit

    o = admin.get("/api/admin/activity").json()
    assert o["people"] == 1 and o["visits"] == 2  # the admin's own use is left out
    assert o["people_list"][0]["id"] == uid
    assert o["funnel"][0]["key"] == "signed_up" and o["funnel"][0]["n"] == 1


def test_logged_out_and_bad_input_are_ignored(make_client):
    c = make_client()
    beat(c)  # no login: accepted and dropped
    assert activity.flush() == 0
    signup(c, "u@x.com")
    assert c.post("/api/events", json={"sid": "x", "events": []}).status_code == 400
    beat(c, events=[("<script>", "/"), ("view", "/dashboard")])
    activity.flush()
    conn = db.connect()
    try:
        names = [r["event"] for r in conn.execute("SELECT event FROM user_events")]
    finally:
        conn.close()
    assert [n for n in names if n != "login"] == ["view"]  # the bad name is dropped (signing up is a login)


def test_only_admins_see_it(make_client):
    c = make_client()
    signup(c, "u@x.com")
    assert c.get("/api/admin/activity").status_code == 403


def test_noise_is_not_an_action():
    activity.note_action(1, "web", "GET", "/api/jobs", 200)
    activity.note_action(1, "web", "POST", "/api/events", 204)
    activity.note_action(1, "web", "POST", "/api/admin/users", 200)
    activity.note_action(None, "web", "POST", "/api/run", 200)
    with activity._lock:
        assert not [i for i in activity._queue if i[1] == db.scope()]


def test_login_is_recorded_from_the_new_cookie(make_client):
    admin, user = make_client(), make_client()
    signup(admin, "boss@x.com", "Boss")
    uid = signup(user, "u@x.com")
    fresh = make_client()
    assert fresh.post("/api/auth/login", json={"email": "u@x.com", "password": "password123"}).status_code == 200
    activity.flush()
    t = admin.get(f"/api/admin/activity/user/{uid}").json()["timeline"]
    logins = [e["label"] for e in t if e["kind"] == "login"]
    assert "Logged in: new account (email)" in logins and "Logged in: password" in logins


def test_actions_alone_make_a_visit_and_a_beat_adopts_it(make_client):
    admin, user = make_client(), make_client()
    signup(admin, "boss@x.com", "Boss")
    uid = signup(user, "u@x.com")
    activity.note_action(uid, "extension", "POST", "/api/jobs/lookup", 200)  # an old extension: no heartbeats
    activity.flush()
    d = admin.get(f"/api/admin/activity/user/{uid}").json()
    assert d["visits"] == 1 and d["minutes"] == 0  # counted, with no minutes
    beat(user, sid="real-visit-1", client="extension", seconds=30)  # then the new extension's tracker
    activity.flush()
    d = admin.get(f"/api/admin/activity/user/{uid}").json()
    assert d["visits"] == 1 and d["minutes"] == 0.5  # the same visit, not two


def test_walls_errors_searches_and_export(make_client):
    admin, user = make_client(), make_client()
    signup(admin, "boss@x.com", "Boss")
    uid = signup(user, "u@x.com")
    activity.note(uid, "search_done", detail="0 new jobs", client="web")
    activity.note(uid, "error", page="agent run", detail="TimeoutError")
    beat(user, events=[("spark_prompt", "/jobs"), ("checkout_closed", "/account")])
    activity.note_action(uid, "web", "POST", "/api/jobs/{id}/score", 402)
    activity.flush()
    t = admin.get(f"/api/admin/activity/user/{uid}").json()["timeline"]
    by_kind = {e["kind"]: e for e in t}
    assert by_kind["search_done"]["failed"] and by_kind["search_done"]["label"] == "Search finished: 0 new jobs"
    assert by_kind["error"]["failed"] and by_kind["checkout_closed"]["failed"]
    walls = {w["label"] for w in admin.get("/api/admin/activity").json()["walls"]}
    assert "Scored a job failed (402)" in walls and "Closed the payment window" in walls
    out = user.get("/api/account/export").json()
    assert out["activity_events"] and out["activity_visits"]


def test_the_stream_reports_its_own_ending():
    activity.note_action(1, "web", "POST", "/api/jobs/{id}/resume/stream", 200)  # 200 before the work: not kept
    with activity._lock:
        assert not [i for i in activity._queue if i[1] == db.scope()]
