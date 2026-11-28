"""What each plan includes: daily AI scores, applications, interview practice, recruiter searches, free job list.
No network, no AI: the AI client is faked."""
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from agent import api, db, plans, security
from agent.sources import Job


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    api.RUNS.clear()
    admin = TestClient(api.app)
    admin.post("/api/auth/signup", json={"name": "Boss", "email": "boss@x.com", "password": "password123"})
    user = TestClient(api.app)
    user.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    conn = db.connect()
    uid = db.user_by_email(conn, "u@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = 'React developer, 4 years' WHERE user_id = ?", (uid,))
    conn.commit()
    calls = []
    fake_ai = SimpleNamespace(llm=SimpleNamespace(cost=SimpleNamespace(usd=0.0, calls=1, input_tokens=1,
                                                                       output_tokens=1)),
                              scoring_model="m", writing_model="m", billing="platform", provider="claude")
    monkeypatch.setattr(api, "choose", lambda ctx: SimpleNamespace(provider="claude", billing="platform"))
    monkeypatch.setattr(api, "make_ai", lambda ctx: fake_ai)

    def fake_score(*a, **k):
        calls.append("score")
        return {"score": 70, "verdict": "good", "matching_skills": ["React"], "missing_skills": [],
                "reason": "Fits.", "red_flags": []}

    monkeypatch.setattr(api, "score_job", fake_score)
    return SimpleNamespace(admin=admin, user=user, uid=uid, calls=calls)


def jobs(uid, n, start=0):
    conn = db.connect()
    return [db.insert_job(conn, uid, Job("t", str(start + i), f"React Dev {start + i}", f"Co{start + i}", "Pune",
                                         "u", "react"), ["react"]) for i in range(n)]


def test_free_gets_one_ai_score_a_day(env):
    a, b = jobs(env.uid, 2)
    assert env.user.post(f"/api/jobs/{a}/score").json()["score"] == 70
    assert env.user.post(f"/api/jobs/{a}/score").status_code == 200       # already scored: free, no AI
    assert env.calls == ["score"]
    r = env.user.post(f"/api/jobs/{b}/score")
    assert r.status_code == 402 and "free AI score" in r.json()["detail"]
    assert env.calls == ["score"]


def test_free_score_comes_back_tomorrow(env):
    conn = db.connect()
    db.record_usage(conn, env.uid, "score", "platform", job_id=1)
    plans.check(conn, env.uid, "score", now=datetime.now() + timedelta(days=1))  # no error


def test_base_daily_scores_then_pack(env):
    conn = db.connect()
    p = plans.add_pass(conn, env.uid, "base")
    ids = jobs(env.uid, 7)
    for j in ids[:5]:
        assert env.user.post(f"/api/jobs/{j}/score").status_code == 200
    r = env.user.post(f"/api/jobs/{ids[5]}/score")
    assert r.status_code == 402 and "score pack" in r.json()["detail"]
    plans.add_pack(conn, env.uid, p["id"], "score10", None, 1900)
    assert env.user.post(f"/api/jobs/{ids[5]}/score").status_code == 200
    s = env.user.get("/api/stats").json()["limits"]["score"]
    assert (s["used_today"], s["per_day"], s["extra_left"]) == (6, 5, 9)


def test_free_application_is_lifetime_and_one_job(env):
    conn = db.connect()
    a, b = jobs(env.uid, 2)
    plans.check(conn, env.uid, "application", job_id=a)
    db.record_usage(conn, env.uid, "resume", "platform", job_id=a)
    plans.check(conn, env.uid, "application", job_id=a)           # cover letter, mail for the same job: included
    db.record_usage(conn, env.uid, "cover_letter", "platform", job_id=a)
    with pytest.raises(plans.QuotaError, match="free application"):
        plans.check(conn, env.uid, "application", job_id=b)
    with pytest.raises(plans.QuotaError):
        plans.check(conn, env.uid, "application")                 # resume review: also an application
    assert env.user.post(f"/api/jobs/{b}/kit").status_code == 402


def test_regenerating_one_job_is_capped(env):
    conn = db.connect()
    plans.add_pass(conn, env.uid, "max")
    (a,) = jobs(env.uid, 1)
    for _ in range(plans.MAX_DOCS_PER_JOB):
        db.record_usage(conn, env.uid, "resume", "platform", job_id=a)
    with pytest.raises(plans.QuotaError, match="already has"):
        plans.check(conn, env.uid, "application", job_id=a)


def test_applications_count_per_pass(env):
    conn = db.connect()
    plans.add_pass(conn, env.uid, "base")
    for j in range(7):
        plans.check(conn, env.uid, "application", job_id=100 + j)
        db.record_usage(conn, env.uid, "email", "platform", job_id=100 + j)
    with pytest.raises(plans.QuotaError, match="all the applications"):
        plans.check(conn, env.uid, "application", job_id=200)
    u = plans.usage(conn, env.uid)
    assert u["applications"] == {"used": 7, "limit": 7}


def test_practice_and_recruiter_are_locked_on_free(env):
    conn = db.connect()
    for feature in ("practice", "recruiter"):
        with pytest.raises(plans.QuotaError, match="paid plans"):
            plans.check(conn, env.uid, feature)
    (a,) = jobs(env.uid, 1)
    assert env.user.post(f"/api/jobs/{a}/interview-prep").status_code == 402


def test_practice_limit_on_base(env):
    conn = db.connect()
    plans.add_pass(conn, env.uid, "base")
    plans.check(conn, env.uid, "practice", job_id=1)
    db.record_usage(conn, env.uid, "interview_prep", "platform", job_id=1)
    with pytest.raises(plans.QuotaError):
        plans.check(conn, env.uid, "practice", job_id=2)


def test_mock_interview_answers_are_capped(env):
    conn = db.connect()
    plans.add_pass(conn, env.uid, "max")
    (a,) = jobs(env.uid, 1)
    body = {"action": "answer", "user_answer": "x", "history": [{"question": "q", "answer": ""}]}
    r = env.user.post(f"/api/jobs/{a}/mock-interview", json=body)
    assert r.status_code == 402 and "Start the mock interview" in r.json()["detail"]
    db.record_usage(conn, env.uid, "mock_interview", "platform", job_id=a)
    for _ in range(plans.MAX_MOCK_TURNS):
        db.record_usage(conn, env.uid, plans.MOCK_TURN, "platform", job_id=a)
    r = env.user.post(f"/api/jobs/{a}/mock-interview", json=body)
    assert r.status_code == 402 and "finished" in r.json()["detail"]


def test_free_job_list_shows_the_best_20_of_the_day(env):
    jobs(env.uid, 25)
    assert len(env.user.get("/api/jobs").json()) == 20
    assert env.user.get("/api/stats").json()["jobs_hidden"] == 5
    plans.add_pass(db.connect(), env.uid, "base")
    assert len(env.user.get("/api/jobs").json()) == 25
    assert env.user.get("/api/stats").json()["jobs_hidden"] == 0


def test_admin_is_never_limited(env):
    conn = db.connect()
    boss = db.user_by_email(conn, "boss@x.com")["id"]
    for feature in ("score", "application", "practice", "recruiter"):
        plans.check(conn, boss, feature, is_admin=True)
    assert env.admin.get("/api/stats").json()["limits"]["admin"] is True


def test_search_never_runs_ai(env, monkeypatch):
    seen = []
    monkeypatch.setattr(api.runs, "start_background", lambda ctx, use_ai: seen.append(use_ai))
    cfg = env.user.get("/api/config").json()
    cfg["search"]["keywords"] = ["react"]
    env.user.put("/api/config", json=cfg)
    assert env.user.post("/api/run", json={"use_ai": True}).status_code == 200
    assert seen == [False]


# ------------------------------------------------------------------ reminder emails
def test_reminder_two_days_before_and_at_the_end(env):
    from agent import mailer, scheduler
    conn = db.connect()
    start = datetime(2026, 12, 1, 10, 0)
    plans.add_pass(conn, env.uid, "sprint", amount_paise=59900, now=start)       # ends 15 Dec 10:00
    mailer.OUTBOX.clear()
    assert scheduler.send_plan_reminders(datetime(2026, 12, 12, 10, 0)) == 0     # 3 days left: too early
    assert scheduler.send_plan_reminders(datetime(2026, 12, 13, 8, 0)) == 0      # night/early morning: wait
    assert scheduler.send_plan_reminders(datetime(2026, 12, 13, 9, 30)) == 1
    msg = mailer.OUTBOX[-1]
    assert msg["To"] == "u@x.com" and msg["Subject"] == "Your Max Sprint pass ends in 2 days"
    body = msg.get_content()
    assert "50 applications" in body and "starts the day this one ends" in body and "/settings#billing" in body
    assert scheduler.send_plan_reminders(datetime(2026, 12, 14, 9, 30)) == 0     # once only
    assert scheduler.send_plan_reminders(datetime(2026, 12, 15, 11, 0)) == 1     # ended
    assert mailer.OUTBOX[-1]["Subject"] == "Your Max Sprint pass has ended"
    assert "free plan" in mailer.OUTBOX[-1].get_content()
    assert scheduler.send_plan_reminders(datetime(2026, 12, 16, 11, 0)) == 0


def test_no_reminder_when_the_next_pass_is_bought(env):
    from agent import mailer, scheduler
    conn = db.connect()
    start = datetime(2026, 12, 1, 10, 0)
    plans.add_pass(conn, env.uid, "max", now=start)
    plans.add_pass(conn, env.uid, "max", now=start)                              # queued after the first
    mailer.OUTBOX.clear()
    assert scheduler.send_plan_reminders(datetime(2026, 12, 7, 9, 30)) == 0      # first ends 8 Dec: followed
    assert scheduler.send_plan_reminders(datetime(2026, 12, 14, 9, 30)) == 1     # second ends 15 Dec: remind
    assert "ends tomorrow" in mailer.OUTBOX[-1]["Subject"]


def test_no_reminder_for_refunded_passes(env):
    from agent import scheduler
    conn = db.connect()
    p = plans.add_pass(conn, env.uid, "base", now=datetime(2026, 12, 1, 10, 0))
    conn.execute("UPDATE passes SET status = 'refunded' WHERE id = ?", (p["id"],))
    conn.commit()
    assert scheduler.send_plan_reminders(datetime(2026, 12, 7, 9, 30)) == 0
    assert scheduler.send_plan_reminders(datetime(2026, 12, 8, 11, 0)) == 0
