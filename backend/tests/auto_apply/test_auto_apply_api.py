"""Auto apply's API: setup, the job order, sessions, and who may use it."""
import pytest
from agent import coins, db, dedupe, platform_settings
from agent.api import app
from agent.apply_ready import rank, store
from fastapi.testclient import TestClient

SETUP = {"roles": [{"name": "React Developer"}, {"name": "MERN Stack Developer"}],
         "skills": [{"skill": "reactjs", "level": "strong"}, {"skill": "React", "level": "weak"}, {"skill": "nodejs", "level": "weak"},
                    {"skill": "Payload CMS", "level": "ok"}],
         "cities": ["Pune", " Pune ", ""], "years": 3}


def test_login_needed(conn):
    c = TestClient(app)
    for path in ("setup", "session", "jobs"):
        assert c.get(f"/api/ar/{path}").status_code == 401


def test_setup_is_suggested_from_the_resume_then_saved(login):
    c = login()
    r = c.get("/api/ar/setup").json()
    assert r["setup"] is None
    assert {"skill": "React", "level": "strong"} in r["suggested"]["skills"]
    assert r["suggested"]["years"] == 3 and r["suggested"]["cities"] == ["Bengaluru", "Pune"]
    s = c.put("/api/ar/setup", json=SETUP).json()["setup"]
    assert s["skills"] == [{"skill": "React", "level": "strong"}, {"skill": "Node.js", "level": "weak"}, {"skill": "Payload CMS", "level": "ok"}]
    assert s["cities"] == ["Pune"]
    assert "MERN Developer" in s["roles"][1]["aliases"]
    c.put("/api/ar/setup", json={**SETUP, "roles": [{"name": "UI/UX Designer"}]})
    assert [r["name"] for r in c.get("/api/ar/setup").json()["setup"]["roles"]] == ["UI/UX Designer"]


def test_no_resume_still_works(login):
    r = login(resume="", cfg={"search": {}, "profile": {}}).get("/api/ar/setup")
    assert r.status_code == 200 and r.json()["suggested"]["skills"] == [] and r.json()["suggested"]["has_resume"] is False


@pytest.mark.parametrize("bad", [{"roles": []}, {"skills": []}, {"daily_target": 500}, {"mode": "submit"}, {"years": -1}])
def test_bad_setup_is_refused(login, bad):
    assert login().put("/api/ar/setup", json={**SETUP, **bad}).status_code == 422


def test_check_orders_and_saves_nothing(login, conn):
    c = login()
    assert c.post("/api/ar/check", json={"jobs": []}).status_code == 409  # no setup yet
    c.put("/api/ar/setup", json=SETUP)
    r = c.post("/api/ar/check", json={"jobs": [{"title": "Angular Developer", "description": "Angular, TypeScript"},
                                               {"title": "React Developer", "location": "Pune", "description": "Requirements: React"}]}).json()
    assert [j["title"] for j in r["jobs"]] == ["React Developer", "Angular Developer"]
    assert "description" not in r["jobs"][0]
    assert conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 0


def test_applied_jobs_come_from_the_tracker_of_this_user_only(login, conn):
    from agent.sources import Job
    a, b = login(), login("ravi@x.com")
    for c in (a, b):
        c.put("/api/ar/setup", json=SETUP)
    jid = db.insert_job(conn, a.uid, Job("manual", "1", "React Developer", "Acme", "Pune", "https://x.com/1", "React"), [])
    db.set_status(conn, a.uid, jid, "applied")
    body = {"jobs": [{"title": "React Developer", "company": "Acme", "location": "Pune", "url": "https://x.com/2", "description": "React"}]}
    assert a.post("/api/ar/check", json=body).json()["removed"][0]["kind"] == "applied"
    assert b.post("/api/ar/check", json=body).json()["jobs"]


def test_my_jobs_are_ordered_and_old_ones_stay(login, conn):
    from agent.sources import Job
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    db.insert_job(conn, c.uid, Job("manual", "9", "React Developer", "Mine", "Pune", "https://x.com/9", "React", posted="2026-01-01"), [])
    db.insert_job(conn, c.uid, Job("manual", "8", "Angular Developer", "Other", "Pune", "https://x.com/8", "Requirements: Angular", posted=""), [])
    jobs = c.get("/api/ar/jobs").json()["jobs"]
    assert [j["company"] for j in jobs] == ["Mine", "Other"]
    assert jobs[0]["short"] is True and "description" not in jobs[0]


def test_my_jobs_follow_the_ai_scores_of_the_website_list(login, conn):
    from agent.sources import Job
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    for n, score in ((1, 30), (2, None), (3, 70), (4, 90)):
        db.insert_job(conn, c.uid, Job("manual", str(n), "React Developer", f"Co{n}", "Pune", f"https://x.com/{n}", "React", posted=""), [])
        conn.execute("UPDATE jobs SET score = ? WHERE user_id = ? AND url = ?", (score, c.uid, f"https://x.com/{n}"))
    conn.commit()
    assert [j["company"] for j in c.get("/api/ar/jobs").json()["jobs"]] == ["Co4", "Co3", "Co2", "Co1"]


def test_closed_until_switched_on_but_open_for_admins(login, conn):
    c, boss = login(), login("boss@x.com")
    conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (boss.uid,))
    conn.commit()
    platform_settings.save_settings(conn, {"apply_ready_enabled": False})
    assert c.get("/api/ar/setup").status_code == 404 and c.get("/api/auth/me").json()["apply_ready"] is False
    assert boss.get("/api/ar/setup").status_code == 200 and boss.get("/api/auth/me").json()["apply_ready"] is True


def test_start_without_setup_uses_the_resume_and_the_search_titles(login):
    c = login(cfg={"search": {"keywords": ["Frontend Developer"], "locations": ["Pune"], "remote_ok": True}, "profile": {"experience_years": 3}})
    r = c.post("/api/ar/sessions", json={}).json()
    assert r["session"]["role"] == "Frontend Developer" and r["session"]["portal"] == "web"
    assert r["session"]["max_sparks"] == c.get("/api/ar/session").json()["max_sparks"] > 0
    assert {"skill": "React", "level": "strong"} in r["setup"]["skills"]


def test_one_open_session_pause_and_done(login, conn):
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    first = c.post("/api/ar/sessions", json={"max_sparks": 60}).json()["session"]
    assert c.post("/api/ar/sessions", json={"max_sparks": 10}).json()["session"] == first
    assert first["role"] == "React Developer"
    assert c.patch(f"/api/ar/sessions/{first['id']}", json={"status": "paused", "role": "MERN Stack Developer"}).json()["session"]["status"] == "paused"
    assert c.patch(f"/api/ar/sessions/{first['id']}", json={"role": "Pilot"}).status_code == 400
    assert c.patch(f"/api/ar/sessions/{first['id']}", json={"status": "done"}).json()["session"]["ended_at"]
    assert c.patch(f"/api/ar/sessions/{first['id']}", json={"status": "running"}).json()["session"]["status"] == "done"
    assert c.post("/api/ar/sessions", json={"max_sparks": 10}).json()["session"]["id"] != first["id"]


def test_another_user_cant_see_or_change_a_session(login):
    a, b = login(), login("ravi@x.com")
    a.put("/api/ar/setup", json=SETUP)
    sid = a.post("/api/ar/sessions", json={"max_sparks": 60}).json()["session"]["id"]
    assert b.get(f"/api/ar/sessions/{sid}").status_code == 404
    assert b.patch(f"/api/ar/sessions/{sid}", json={"status": "done"}).status_code == 404
    assert a.get(f"/api/ar/sessions/{sid}").json()["session"]["status"] == "running"


def test_the_price_uses_the_live_rates(login, conn):
    c = login()
    c.put("/api/ar/setup", json={**SETUP, "daily_target": 10})
    want = sum(coins.rate(conn, k) for k in ("score", "resume", "cover_letter"))
    assert c.get("/api/ar/session").json()["max_sparks"] == want * 10
    c.put("/api/ar/setup", json={**SETUP, "daily_target": 10, "cover_letter": False})
    assert c.get("/api/ar/session").json()["per_job"] == want - coins.rate(conn, "cover_letter")


def test_deleting_the_account_deletes_everything(login, conn):
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    c.post("/api/ar/sessions", json={"max_sparks": 60})
    db.delete_user(conn, c.uid)
    for t in ("ar_prefs", "ar_roles", "ar_skills", "ar_sessions"):
        assert conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] == 0


def test_errors_are_calm(login, monkeypatch):
    c = login()
    monkeypatch.setattr(store, "setup", lambda *a: 1 / 0)
    r = c.get("/api/ar/setup")
    assert r.status_code == 500 and "heavy load" in r.json()["detail"] and "division" not in r.text


def test_same_company_rule_is_the_dedupe_rule():
    """rank._same_company copies a private function of agent.dedupe: they must keep agreeing."""
    for a, b in [("photon", "photon interactive uk"), ("photon", "photonics"), ("", ""), ("", "x"), ("a b", "a b")]:
        assert rank._same_company(a, b) == dedupe._same_company(a, b)
