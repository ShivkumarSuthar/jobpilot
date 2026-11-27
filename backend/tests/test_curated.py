from fastapi.testclient import TestClient

import pytest

from agent import api, curated, db, pipeline, security
from agent.sources import Job, Query

DESC = "We need a React developer with TypeScript, JavaScript and Node.js to build web apps. Git, SQL, REST, HTML, CSS."


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    admin = TestClient(api.app)
    admin.post("/api/auth/signup", json={"name": "Boss", "email": "admin@x.com", "password": "password123"})
    user = TestClient(api.app)
    user.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    return admin, user


def post(admin, **kw):
    body = {"url": "https://www.linkedin.com/jobs/view/1", "title": "React Developer", "company": "Acme",
            "location": "Pune", "description": DESC, **kw}
    return admin.post("/api/admin/jobs", json=body)


def test_only_admin_can_post(env):
    _, user = env
    assert post(user).status_code == 403


def test_matching_users_get_it_now(env):
    admin, user = env
    r = post(admin).json()
    assert r["delivered"] == 2  # both default profiles (React, Pune) fit
    jobs = user.get("/api/jobs").json()
    assert [j["source"] for j in jobs] == ["curated"] and jobs[0]["status"] == "new"


def test_non_matching_post_stays_out_unless_for_everyone(env):
    admin, user = env
    assert post(admin, title="Sales Manager", location="Kolkata").json()["delivered"] == 0
    assert user.get("/api/jobs").json() == []
    assert post(admin, title="Sales Manager", company="Zeta", location="Kolkata", audience="all").json()["delivered"] == 2
    assert user.get("/api/jobs").json()[0]["title"] == "Sales Manager"


def test_not_added_twice_and_reaches_new_users_on_their_run(env, monkeypatch):
    admin, user = env
    conn = db.connect()
    uid = db.user_by_email(conn, "u@x.com")["id"]
    db.insert_job(conn, uid, Job("adzuna", "9", "React Developer", "Acme Pvt Ltd", "Pune", "u", DESC), [])
    assert post(admin).json()["delivered"] == 1  # user already had it from Adzuna; only the admin gets it

    late = TestClient(api.app)
    late.post("/api/auth/signup", json={"name": "L", "email": "late@x.com", "password": "password123"})
    assert late.get("/api/jobs").json() == []
    from agent import account
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:none", "t", lambda: [])], []))
    lid = db.user_by_email(conn, "late@x.com")["id"]
    res = pipeline.run(account.context(conn, lid), use_ai=False, progress=lambda m: None)
    assert res.new_jobs == 1 and late.get("/api/jobs").json()[0]["source"] == "curated"
    res = pipeline.run(account.context(conn, lid), use_ai=False, progress=lambda m: None)
    assert res.new_jobs == 0  # not again


def test_remove_keeps_applied_copies(env):
    admin, user = env
    pid = post(admin).json()["id"]
    conn = db.connect()
    uid = db.user_by_email(conn, "u@x.com")["id"]
    jid = conn.execute("SELECT id FROM jobs WHERE user_id = ? AND job_key = ?", (uid, curated.key(pid))).fetchone()[0]
    user.patch(f"/api/jobs/{jid}", json={"status": "applied"})
    listed = admin.get("/api/admin/jobs").json()[0]
    assert (listed["delivered"], listed["applied"]) == (2, 1)
    assert admin.delete(f"/api/admin/jobs/{pid}").json()["removed_from_lists"] == 1  # the admin's own untouched copy
    assert len(user.get("/api/jobs").json()) == 1  # applied: kept
    assert admin.get("/api/admin/jobs").json()[0]["removed_at"]
    assert curated.active(conn) == []
