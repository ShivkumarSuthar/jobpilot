import pytest
from fastapi.testclient import TestClient

from agent import api, db, errors, mailer, security


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    mailer.OUTBOX.clear()
    errors._sent_today.clear()
    monkeypatch.setattr(errors, "_spawn", lambda fn: fn())  # send alerts at once, not in a thread
    api.CLIENT_ERRORS.clear()
    c = TestClient(api.app, raise_server_exceptions=False)
    c.post("/api/auth/signup", json={"name": "Boss", "email": "admin@x.com", "password": "password123"})
    return c


def boom(job_id: int):
    raise RuntimeError("database exploded with api_key=sk-ant-abcdef123456789")


def test_unexpected_error_is_recorded_grouped_and_scrubbed(env, monkeypatch):
    monkeypatch.setattr(api.db, "get", lambda conn, uid, job_id: boom(job_id))
    for _ in range(3):
        r = env.get("/api/jobs/12")
        # The caller is the admin: the real (scrubbed) error, never the calm text users get.
        d = r.json()["detail"]
        assert r.status_code == 500 and d != api.CALM_ERROR and "RuntimeError" in d and "sk-ant-abcdef1234" not in d
    env.get("/api/jobs/99")  # same bug, other id: same group
    rows = env.get("/api/admin/errors").json()
    assert len(rows) == 1
    e = rows[0]
    assert (e["source"], e["place"], e["kind"], e["count"]) == ("api", "GET /api/jobs/{job_id}", "RuntimeError", 4)
    assert "sk-ant-abcdef1234" not in e["message"] + e["detail"] and "[hidden]" in e["message"]
    assert env.delete(f"/api/admin/errors/{e['fingerprint']}").json()["ok"]
    assert env.get("/api/admin/errors").json() == []


def alerts():
    out = [m for m in mailer.OUTBOX if m["Subject"].startswith("[ApplyAlter")]
    assert all(m.channel == mailer.AUTH for m in out)  # system alerts go on the no-reply channel
    return out


def test_admin_emailed_at_once_with_full_log_then_daily(env, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    for _ in range(3):
        errors.record("run", "agent run", ValueError("bad"))
    sent = alerts()
    assert len(sent) == 1 and sent[0]["To"] == "admin@x.com" and "agent run" in sent[0]["Subject"]
    assert "NEW" in sent[0]["Subject"]
    body = sent[0].get_content()
    assert "Full log" in body and "Traceback" in body and "ValueError: bad" in body
    errors.record("run", "agent run", KeyError("other"))  # a different error: its own email
    assert len(alerts()) == 2
    for _ in range(7):  # the 10th time: a reminder that it keeps happening
        errors.record("run", "agent run", ValueError("bad"))
    assert len(alerts()) == 3 and "10x" in alerts()[-1]["Subject"]


def test_log_says_who_and_where(env, monkeypatch):
    monkeypatch.setattr(api.db, "get", lambda conn, uid, job_id: boom(job_id))
    env.get("/api/jobs/12", headers={"User-Agent": "TestBrowser/1.0"})
    detail = env.get("/api/admin/errors").json()[0]["detail"]
    assert "User: #" in detail and "admin@x.com" not in detail  # id only: errors.log outlives deleted accounts
    assert "Request: GET /api/jobs/12" in detail and "TestBrowser/1.0" in detail and "Traceback" in detail


def test_report_problem_emails_admin_and_rewards_real_problems(env, monkeypatch):
    from agent import coins
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    u = TestClient(api.app, raise_server_exceptions=False)
    u.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    conn = db.connect()
    db.update_user(conn, db.user_by_email(conn, "u@x.com")["id"], email_verified=1)  # email is "set up" here
    start = u.get("/api/auth/me").json()["coins"]

    # nothing went wrong on the server for this user: thanks, but no coins
    r = u.post("/api/report-problem", json={"message": "It broke", "page": "/jobs/5", "note": "clicked score"})
    assert r.json() == {"ok": True, "coins": 0}
    mail = [m for m in alerts() if "User report" in m["Subject"]]
    assert mail and "u@x.com" in mail[-1].get_content() and "clicked score" in mail[-1].get_content()

    # a real server error for this user, then a report: bonus coins, once a day
    monkeypatch.setattr(api.db, "get", lambda conn, uid, job_id: boom(job_id))
    assert u.get("/api/jobs/5").status_code == 500
    assert u.post("/api/report-problem", json={"message": "x", "page": "/jobs/5"}).json()["coins"] == coins.REPORT_REWARD
    assert u.get("/api/auth/me").json()["coins"] == start + coins.REPORT_REWARD
    assert u.post("/api/report-problem", json={"message": "x", "page": "/jobs/5"}).json()["coins"] == 0
    assert len([m for m in alerts() if "User report" in m["Subject"]]) == 3  # every report reaches the admin

    # a logged-out visitor can report too (no coins)
    assert TestClient(api.app).post("/api/report-problem", json={"message": "x"}).json() == {"ok": True, "coins": 0}


def test_no_email_without_smtp(env):
    errors.record("run", "agent run", ValueError("bad"))
    assert not alerts()


def test_browser_errors_and_rate_limit(env):
    for _ in range(25):
        assert env.post("/api/client-error", json={"message": "x is undefined", "stack": "at Page", "page": "/jobs/42?tab=mail"}).status_code == 204
    rows = env.get("/api/admin/errors").json()
    assert rows[0]["place"] == "/jobs/{id}" and rows[0]["count"] == 20  # capped per address per hour


def test_errors_admin_only(env):
    u = TestClient(api.app)
    u.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    assert u.get("/api/admin/errors").status_code == 403


def test_health(env, monkeypatch):
    assert env.get("/api/health").json() == {"ok": True, "db": True, "version": api.app.version}
    monkeypatch.setattr(api.db, "connect", lambda: (_ for _ in ()).throw(OSError("disk")))
    assert env.get("/api/health").status_code == 503


def test_record_never_raises(monkeypatch):
    monkeypatch.setattr(errors.db, "connect", lambda: (_ for _ in ()).throw(OSError("no db")))
    errors.record("api", "x", ValueError("y"))  # must not raise


def test_ping_works_without_the_database(env, monkeypatch):
    monkeypatch.setattr(api.db, "connect", lambda: (_ for _ in ()).throw(OSError("disk")))
    assert env.get("/api/ping").json() == {"ok": True}


class _Resp:
    def __init__(self, code, body=None):
        self.status_code, self._body = code, body or {}

    def json(self):
        return self._body


def test_autofix_opens_one_issue_per_new_error_without_personal_data(env, monkeypatch):
    from agent import autofix, platform_settings
    calls = []

    def fake_post(url, headers=None, json=None, timeout=None):
        calls.append((url, json))
        if url.endswith("/labels"):
            return _Resp(422)
        return _Resp(201, {"html_url": "https://github.com/o/r/issues/1"})

    monkeypatch.setattr(autofix.requests, "post", fake_post)
    conn = db.connect()
    try:
        errors.record("run", "while off", ValueError("off"))  # auto-fix off: nothing sent
        assert calls == []
        platform_settings.save_settings(conn, {"autofix_enabled": True, "autofix_repo": "https://github.com/o/r",
                                               "autofix_agent": "gemini", "autofix_daily_limit": 1})
        platform_settings.set_key(conn, "github_autofix_token", "ghp_test")
        errors.record("run", "agent run", ValueError("bad for someone@mail.com"))
        errors.record("run", "agent run", ValueError("bad for someone@mail.com"))  # same error again: no 2nd issue
        issues = [j for u, j in calls if u.endswith("/issues")]
        assert len(issues) == 1 and issues[0]["labels"] == ["auto-fix", "agent:gemini"]
        assert "someone@mail.com" not in issues[0]["body"] and calls[0][0].startswith("https://api.github.com/repos/o/r/")
        errors.record("run", "other place", KeyError("x"))  # over the daily limit of 1: waits for the admin
        assert len([u for u, _ in calls if u.endswith("/issues")]) == 1
        fp = conn.execute("SELECT fingerprint FROM app_errors WHERE place = 'other place'").fetchone()["fingerprint"]
        r = env.post(f"/api/admin/errors/{fp}/autofix")  # the admin's button skips the limit
        assert r.status_code == 200 and r.json()["issue_url"].endswith("/issues/1")
        with pytest.raises(platform_settings.SettingsError):
            platform_settings.save_settings(conn, {"autofix_agent": "someone-else"})
    finally:
        conn.close()


def test_error_list_shows_autofix_status_and_merged_fix_marks_it_fixed(env, monkeypatch):
    from agent import autofix, platform_settings
    autofix._cache.clear()
    monkeypatch.setattr(autofix.requests, "post", lambda url, **kw: _Resp(422) if url.endswith("/labels")
                        else _Resp(201, {"html_url": f"https://github.com/o/r/issues/{len(url)}"}))
    pr = {"open": {"html_url": "https://github.com/o/r/pull/9", "state": "open", "merged_at": None,
                   "body": "Fixes #1\n\nWritten by **gemini** (auto-fix)."}}

    def fake_get(url, headers=None, params=None, timeout=None):
        if "/pulls" in url:
            return _Resp(200, [pr["open"]] if pr["open"] else [])
        return _Resp(200, {"state": "open", "labels": []})

    monkeypatch.setattr(_Resp, "raise_for_status", lambda self: None, raising=False)
    monkeypatch.setattr(autofix.requests, "get", fake_get)
    conn = db.connect()
    try:
        platform_settings.save_settings(conn, {"autofix_enabled": True, "autofix_repo": "o/r", "autofix_daily_limit": 5})
        platform_settings.set_key(conn, "github_autofix_token", "ghp_test")
        errors.record("run", "status place", ValueError("boom"))
        row = env.get("/api/admin/errors").json()[0]
        assert row["autofix_status"] == "pr_open" and row["autofix_agent"] == "gemini"
        assert row["autofix_pr_url"].endswith("/pull/9")
        pr["open"] = {**pr["open"], "state": "closed", "merged_at": "2026-12-21T10:00:00Z"}
        autofix._cache.clear()
        assert env.get("/api/admin/errors").json() == []  # merged: marked fixed by itself
        errors.record("run", "status place", ValueError("boom"))  # back before the deploy: no 2nd issue
        row = env.get("/api/admin/errors").json()[0]
        assert row["autofix_status"] == "came_back" and not row.get("issue_url")
    finally:
        conn.close()
