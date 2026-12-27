"""GET /api/dashboard: exact counts with no 300-job cap, each card's top jobs picked by the database, scams left out,
and a first match by skills for people whose jobs have no AI score yet."""
import json
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, security

REAL = ("We are hiring a backend engineer to build our payments platform in Python and Postgres. "
        "You will own services end to end, work with product and design, review code and mentor juniors. "
        "Requirements: 3+ years of Python, SQL, REST APIs. Benefits: health insurance, learning budget, "
        "flexible hours and a yearly team offsite.")


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    r = c.post("/api/auth/signup", json={"name": "Priya", "email": "u@x.com", "password": "password123"})
    assert r.status_code == 200, r.text
    c.uid = r.json()["id"]
    return c


_n = [0]


def add(uid, *, score=None, status="new", skills=(), fetched=None, description=REAL, tailored=False, posted=""):
    _n[0] += 1
    i = _n[0]
    conn = db.connect()
    try:
        conn.execute(
            "INSERT INTO jobs (user_id, job_key, source, title, company, location, url, description, posted, "
            "fetched_at, skill_matches, score, status, tailored_resume) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (uid, f"remotive:{i}", "remotive", f"Engineer {i}", f"Co{i}", "Pune", f"https://x.com/{i}", description,
             posted, fetched or (datetime.now() - timedelta(days=3)).isoformat(timespec="seconds"),
             json.dumps(list(skills)), score, status, '{"name": "x"}' if tailored else None))
        conn.commit()
        return conn.execute("SELECT MAX(id) FROM jobs").fetchone()[0]
    finally:
        conn.close()


def test_new_user_with_unscored_jobs_gets_a_first_match_by_skills(client):
    few = add(client.uid, skills=["Python"])
    most = add(client.uid, skills=["Python", "SQL", "Django"])
    add(client.uid, skills=[])
    d = client.get("/api/dashboard").json()
    assert d["best"] == []  # nothing scored yet
    assert [j["id"] for j in d["keyword"]][:2] == [most, few]
    assert d["counts"]["unscored"] == 3 and d["counts"]["acted"] == 0


def test_best_is_by_score_and_scams_are_left_out(client):
    add(client.uid, score=70)
    top = add(client.uid, score=95, description=REAL + " Training fee applies")  # a scam: never shown
    good = add(client.uid, score=90)
    add(client.uid, score=40)  # under the threshold (60)
    d = client.get("/api/dashboard").json()
    assert [j["id"] for j in d["best"]][0] == good and top not in [j["id"] for j in d["best"]]
    assert all(j["score"] >= d["threshold"] for j in d["best"])
    assert d["counts"]["matched"] == 3  # the counts are SQL: a scam is still counted there


def test_ranked_is_one_list_from_best_to_weakest(client):
    weak = add(client.uid, score=35, skills=["Python", "SQL", "Django"])
    few, most = add(client.uid, skills=["Python"]), add(client.uid, skills=["Python", "SQL"])
    good, top = add(client.uid, score=71), add(client.uid, score=93)
    add(client.uid, score=99, status="applied")
    d = client.get("/api/dashboard").json()
    assert [j["id"] for j in d["ranked"]] == [top, good, most, few, weak]


def test_counts_have_no_300_cap_and_today_is_right(client):
    conn = db.connect()
    try:
        old = (datetime.now() - timedelta(days=5)).isoformat(timespec="seconds")
        conn.executemany(
            "INSERT INTO jobs (user_id, job_key, source, title, company, url, description, fetched_at, score, status) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            [(client.uid, f"old:{i}", "remotive", "Old", "Co", f"https://o/{i}", REAL, old, 80, "new")
             for i in range(320)])
        conn.commit()
    finally:
        conn.close()
    since = (datetime.now() - timedelta(hours=1)).isoformat(timespec="seconds")
    fresh = add(client.uid, fetched=datetime.now().isoformat(timespec="seconds"))  # unscored, found today
    add(client.uid, fetched=datetime.now().isoformat(timespec="seconds"), description=REAL + " Training fee applies")
    d = client.get("/api/dashboard", params={"since": since}).json()
    assert d["counts"]["total"] == 322 and d["counts"]["reviewable"] == 322
    assert d["today"] == {"count": 1, "new": 1, "scams": 1}  # past the 300 that /api/jobs would have sent
    assert d["counts"]["since_new"] == 2
    assert d["keyword"][0]["id"] == fresh and d["last_scam"]["title"].startswith("Engineer")


def test_saved_interview_and_latest_tailored(client):
    s1 = add(client.uid, status="shortlisted", score=88)
    add(client.uid, status="shortlisted")
    iv = add(client.uid, status="interview")
    add(client.uid, tailored=True)
    last = add(client.uid, tailored=True)
    d = client.get("/api/dashboard").json()
    assert d["saved"][0]["id"] == s1 and d["counts"]["saved"] == 2
    assert d["interview"]["id"] == iv and d["counts"]["interviews"] == 1
    assert d["last_tailored"]["id"] == last  # the newest, not the first in some list
    assert "description" not in d["saved"][0]  # list form: long fields stay on the server


def test_applications_by_stage_and_week(client):
    conn = db.connect()
    now = datetime.now()
    try:
        for days, replied, interview in ((0, None, None), (0, 1, 1), (7, 1, None), (60, None, None)):
            j = add(client.uid, status="applied")
            conn.execute("UPDATE jobs SET applied_at = ?, replied_at = ?, interview_at = ? WHERE id = ?",
                         ((now - timedelta(days=days)).isoformat(timespec="seconds"),
                          replied and now.isoformat(), interview and now.isoformat(), j))
        conn.commit()
    finally:
        conn.close()
    add(client.uid)  # not applied: in no stage
    a = client.get("/api/dashboard").json()["applications"]
    assert (a["applied"], a["replied"], a["interview"], a["offer"]) == (4, 2, 1, 0)
    assert [w["count"] for w in a["weeks"]] == [0, 0, 1, 2]
    assert a["weeks"][-1]["start"] == (now - timedelta(days=now.weekday())).date().isoformat()


def test_needs_login(tmp_path):
    assert TestClient(api.app).get("/api/dashboard").status_code == 401
