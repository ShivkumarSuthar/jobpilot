"""Fixes from the 2026-12-24 review of the soft gate, dashboard and admin email work."""
from fastapi.testclient import TestClient

from agent import api, auto_emails, db, mailer
from tests.test_auth_email import smtp  # noqa: F401 - fixture
from tests.test_mfa import env, signup  # noqa: F401 - env is a fixture
from tests.test_seo_jobs import pool  # noqa: F401 - fixture

ADMIN, USER = "boss@x.com", "u@x.com"


def _sent(monkeypatch):
    out = []
    monkeypatch.setattr(mailer, "general_configured", lambda: True)
    monkeypatch.setattr(mailer, "send_general_email", lambda to, subj, text, **kw: out.append((to, subj, kw)))
    return out


def _two_users():
    admin = TestClient(api.app)
    signup(admin, ADMIN)
    user = TestClient(api.app)
    uid = signup(user, USER)["id"]
    conn = db.connect()
    db.update_user(conn, uid, email_verified=1)
    conn.execute("UPDATE users SET last_city = 'Pune' WHERE id = ?", (uid,))
    conn.commit()
    conn.close()
    return admin, uid


# ------------------------------------------------------------------ admin direct email
def test_direct_email_and_preview_work_for_a_real_user(env, monkeypatch):
    sent = _sent(monkeypatch)
    admin, uid = _two_users()
    r = admin.post("/api/admin/email-templates/preview",
                   json={"user_id": uid, "subject": "Hi {name}", "body": "Jobs in {city}"})
    assert r.status_code == 200, r.text
    assert r.json()["vars"]["city"] == "Pune"
    conn = db.connect()
    auto_emails.set_consent(conn, uid, True, "test") if hasattr(auto_emails, "set_consent") else None
    conn.close()
    r = admin.post("/api/admin/users/send-email",
                   json={"user_ids": [uid], "subject": "Hi {name}", "body": "Jobs in {city}", "respect_consent": False})
    assert r.status_code == 200, r.text
    assert len(sent) == 1 and sent[0][0] == USER


def test_notice_mode_respects_a_no_and_is_capped(env, monkeypatch):
    sent = _sent(monkeypatch)
    admin, uid = _two_users()
    conn = db.connect()
    auto_emails.set_consent(conn, uid, False, "unsubscribe")
    conn.close()
    body = {"user_ids": [uid], "subject": "Hello", "body": "Message", "respect_consent": False}
    r = admin.post("/api/admin/users/send-email", json=body)
    assert r.status_code == 200 and r.json()["sent"] == 0 and not sent
    r = admin.post("/api/admin/users/send-email", json={**body, "user_ids": list(range(1, 8))})
    assert r.status_code == 400 and "at most 5" in r.json()["detail"]
    # opted-in mode sends only to a yes
    conn = db.connect()
    auto_emails.set_consent(conn, uid, True, "test")
    conn.close()
    r = admin.post("/api/admin/users/send-email", json={**body, "respect_consent": True})
    assert r.json()["sent"] == 1 and sent[0][2]["unsubscribe_user"] == uid


def test_unsubscribe_records_a_no_even_if_never_asked(env):
    from agent import security
    _, uid = _two_users()
    t = security.unsubscribe_token(uid)
    assert TestClient(api.app).post(f"/api/email/unsubscribe?u={uid}&t={t}").status_code == 200
    conn = db.connect()
    assert auto_emails.consent(conn, uid) is False
    conn.close()


def test_users_list_reads_everyone_once_a_minute(env, monkeypatch):
    from agent.admin import users as admin_users
    admin, uid = _two_users()
    calls = []
    real = auto_emails.facts
    monkeypatch.setattr(auto_emails, "facts", lambda conn: calls.append(1) or real(conn))
    first = admin.get("/api/admin/users").json()
    admin.get("/api/admin/users?offset=50")
    assert len(calls) == 1
    assert sum(first["stage_counts"][k] for k, _l, _t in auto_emails.STAGES) == 1  # admins aren't counted
    # a new sign-up shows at once
    signup(TestClient(api.app), "new@x.com")
    assert sum(admin.get("/api/admin/users").json()["stage_counts"][k] for k, _l, _t in auto_emails.STAGES) == 2
    assert len(calls) == 2
    admin_users.clear_stage_cache()


# ------------------------------------------------------------------ sessions
def test_logout_ends_the_renewed_and_the_old_cookie(env, monkeypatch):
    from agent import deps, security
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    monkeypatch.setattr(security, "SESSION_DAYS", 10)  # under the 15-day renewal line
    old = security.create_token(uid, 0)
    monkeypatch.setattr(security, "SESSION_DAYS", 30)
    a = TestClient(api.app)
    a.cookies.set(deps.COOKIE, old)
    r = a.get("/api/auth/me")
    assert r.status_code == 200
    renewed = r.cookies.get(deps.COOKIE)
    assert renewed and renewed != old and security.session_id(renewed) == security.session_id(old)
    b = TestClient(api.app)
    b.cookies.set(deps.COOKIE, renewed)
    assert b.post("/api/auth/logout").status_code == 200
    stolen = TestClient(api.app)
    stolen.cookies.set(deps.COOKIE, old)
    assert stolen.get("/api/auth/me").status_code == 401
    c2 = TestClient(api.app)
    c2.cookies.set(deps.COOKIE, renewed)
    assert c2.get("/api/auth/me").status_code == 401
    assert c.get("/api/auth/me").status_code == 200  # another login of the same person stays


# ------------------------------------------------------------------ soft gate: free pages open before the check
def test_resume_and_sources_pages_open_before_verification(env, smtp):  # noqa: F811
    from tests.test_auth_email import signup as email_signup
    email_signup("boss@x.com")
    user = email_signup("u@x.com")
    assert user.get("/api/auth/me").json()["next_step"] == "verify_email"
    for path in ("/api/resume/builder", "/api/resume/check", "/api/alerts", "/api/sources/status"):
        r = user.get(path)
        assert r.status_code != 403, (path, r.text)
    r = user.get("/api/resume/market-score")
    assert r.status_code == 400  # "Upload your resume first", not the verify wall
    assert user.post("/api/jobs/1/score").status_code == 403  # AI still waits


# ------------------------------------------------------------------ starter jobs from the sign-up preview
def _cfg(uid):
    from agent import account
    conn = db.connect()
    cfg = account.context(conn, uid).cfg
    conn.close()
    return cfg


def test_auto_picked_role_seeds_jobs_but_is_not_saved(env, pool):  # noqa: F811
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    r = u.post("/api/jobs/seed-from-preview", json={"role": "react-developer", "city": "bangalore"})
    assert r.json()["seeded"] > 0
    cfg = _cfg(uid)
    assert cfg["search"].get("keywords") != ["React Developer"] and not cfg.get("meta", {}).get("from_preview")


def test_clicked_role_is_saved_and_a_resume_can_still_fill_the_search(env, pool):  # noqa: F811
    from agent import personalize
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    u.post("/api/jobs/seed-from-preview",
           json={"role": "react-developer", "city": "bangalore", "chose_role": True, "chose_city": True})
    cfg = _cfg(uid)
    assert cfg["search"]["keywords"] == ["React Developer"] and cfg["search"]["locations"] == ["Bangalore"]
    assert personalize.may_personalize(cfg)  # not search_reviewed: a resume upload still fills it


# ------------------------------------------------------------------ dashboard
def test_expiring_sparks_leave_out_daily_sparks(env):
    from agent import coins
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    conn = db.connect()
    conn.execute("DELETE FROM coin_lots WHERE user_id = ?", (uid,))
    conn.commit()
    coins.grant(conn, uid, 5, "daily", days=7, note="daily")
    coins.grant(conn, uid, 20, "signup", days=3, note="welcome")
    conn.close()
    soon = u.get("/api/dashboard").json()["expiring_sparks"]
    assert [s["kind"] for s in soon] == ["signup"] and soon[0]["coins"] == 20


def test_recent_activity_names_daily_and_manual_searches(env):
    from agent import activity
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    activity.note(uid, "daily_search_done", client="web", detail="7 new jobs")
    activity.note(uid, "search_done", client="web", detail="2 new jobs, 1 sources failed")
    activity.flush()
    texts = [a["text"] for a in u.get("/api/dashboard").json()["recent_activity"]]
    assert "Daily job search found 7 new jobs" in texts and "Job search found 2 new jobs" in texts


def test_dashboard_daily_list_is_only_jobs_to_choose(env, monkeypatch):
    from datetime import datetime, timedelta
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    conn = db.connect()
    started = (datetime.now() - timedelta(hours=1)).isoformat(timespec="seconds")
    later = datetime.now().isoformat(timespec="seconds")
    for i, status in enumerate(("new", "shortlisted", "applied", "skipped", "new")):
        conn.execute("INSERT INTO jobs (user_id, job_key, title, company, url, status, fetched_at, description) "
                     "VALUES (?, ?, ?, 'Co', ?, ?, ?, ?)",
                     (uid, f"d{i}", f"Job {i}", f"https://x.com/{i}", status, later, "A normal job"))
    conn.execute("INSERT INTO daily_runs (user_id, run_date, status, started_at, finished_at) VALUES (?, ?, 'done', ?, ?)",
                 (uid, db.today(), started, later))
    conn.commit()
    conn.close()
    real = api._jobs_out

    def marked(conn, uid, rows):  # "Job 4" reads as a scam
        out = real(conn, uid, rows)
        for d in out:
            if d["title"] == "Job 4":
                d["trust"] = {"level": "scam", "reasons": []}
        return out
    monkeypatch.setattr(api, "_jobs_out", marked)
    dash = u.get("/api/dashboard").json()["daily_jobs"]
    assert sorted(j["title"] for j in dash["jobs"]) == ["Job 0", "Job 1"]  # no applied, skipped or scam
    assert dash["today"] is True


def test_starter_jobs_claim_no_skill_matches_the_user_never_gave(env, pool):  # noqa: F811
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    u.post("/api/jobs/seed-from-preview", json={"role": "react-developer", "city": "bangalore"})
    conn = db.connect()
    rows = conn.execute("SELECT skill_matches FROM jobs WHERE user_id = ?", (uid,)).fetchall()
    conn.close()
    assert rows and all(r["skill_matches"] in (None, "[]") for r in rows)


def test_templates_saved_at_once_both_stay(env):
    import threading
    admin, _ = _two_users()
    before = len(admin.get("/api/admin/email-templates").json()["templates"])
    errs = []

    def add(n):
        r = admin.post("/api/admin/email-templates", json={"name": f"T{n}", "subject": "Hello", "body": "Hi {name}"})
        if r.status_code != 200:
            errs.append(r.text)
    ts = [threading.Thread(target=add, args=(n,)) for n in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert not errs
    items = admin.get("/api/admin/email-templates").json()["templates"]
    assert len(items) == before + 4
    tid = next(t["id"] for t in items if t["name"] == "T0")
    assert admin.delete(f"/api/admin/email-templates/{tid}").status_code == 200
    assert len(admin.get("/api/admin/email-templates").json()["templates"]) == before + 3


def test_continue_keeps_an_older_tailored_draft(env):
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    conn = db.connect()
    rows = [("old", "new", "2026-11-01T00:00:00")] + [(f"a{i}", "applied", f"2026-12-2{i}T00:00:00") for i in range(4)]
    for key, status, at in rows:
        conn.execute("INSERT INTO jobs (user_id, job_key, title, company, url, status, fetched_at, status_at, "
                     "tailored_resume, tailor_audit) VALUES (?, ?, ?, 'Co', ?, ?, ?, ?, '{}', '{}')",
                     (uid, key, f"Job {key}", f"https://x.com/{key}", status, at, at))
    for i in range(30):  # newer plain jobs push the old draft out of every list the dashboard checks
        conn.execute("INSERT INTO jobs (user_id, job_key, title, company, url, status, fetched_at) "
                     "VALUES (?, ?, ?, 'Co', ?, 'new', '2026-12-23T00:00:00')", (uid, f"p{i}", f"P{i}", f"https://x.com/p{i}"))
    conn.commit()
    conn.close()
    items = u.get("/api/dashboard").json()["continue_items"]
    old = [i for i in items if i["title"] == "Job old"]
    assert old and old[0]["kind"] == "stale_score"  # tailored, never scored: "Check score"


# ------------------------------------------------------------------ email queue
def test_sent_email_is_marked_sent_when_the_first_save_fails(env, monkeypatch):
    from agent import pg
    monkeypatch.setattr(mailer.time, "sleep", lambda s: None)
    conn = db.connect()
    conn.execute("""INSERT INTO email_queue (channel, kind, to_email, subject, body_text, status, priority, send_after,
                    created_at, attempts) VALUES ('general', 'x', 'a@x.com', 'S', 'B', 'queued', 5, '2000-01-01',
                    '2026-12-24T00:00:00', 0)""")
    conn.commit()
    conn.close()
    monkeypatch.setattr(mailer, "transport", lambda ch: "brevo")
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    real = pg.Connection.execute
    fails = {"n": 0}

    def flaky(self, sql, *a, **k):
        if "SET status = 'sent'" in sql and fails["n"] == 0:
            fails["n"] += 1
            raise RuntimeError("pool timeout")
        return real(self, sql, *a, **k)
    monkeypatch.setattr(pg.Connection, "execute", flaky)
    assert mailer._flush_once(None) == 1
    monkeypatch.setattr(pg.Connection, "execute", real)
    conn = db.connect()
    assert conn.execute("SELECT status FROM email_queue").fetchone()["status"] == "sent"
    conn.close()


def test_signup_preview_counts_all_india_when_widened(env, pool):  # noqa: F811
    r = TestClient(api.app).get("/api/public/jobs-preview", params={"role": "react-developer", "city": "pune", "limit": 6})
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["selected"]["widened"] is True
    assert p["total"] == 24  # every India opening (as /jobs-in/india shows), not the few listed per city
    assert p["more_count"] == p["total"] - len(p["jobs"])
    assert all("url" not in j for j in p["jobs"])  # no apply links before sign-up
