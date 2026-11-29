"""Password reset, email verification and the daily automatic run. No network, no real email."""
import re
import sqlite3
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from agent import account, api, db, mailer, pipeline, scheduler, security
from agent.sources import Job, Query


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)  # never talk to a real SMTP server
    mailer.OUTBOX.clear()
    api.LIMITER.fails.clear()
    api.EMAIL_LIMITER.fails.clear()
    api.RUNS.clear()
    return tmp_path


@pytest.fixture()
def smtp(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")


def signup(email: str, name: str = "T") -> TestClient:
    c = TestClient(api.app)
    r = c.post("/api/auth/signup", json={"name": name, "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return c


def link_token(path: str) -> str:
    body = mailer.OUTBOX[-1].get_content()
    return re.search(rf"/{path}\?token=([\w-]+)", body).group(1)


# ------------------------------------------------------------------ password reset
def test_forgot_password_does_not_reveal_accounts(env, smtp):
    signup("boss@x.com")
    mailer.OUTBOX.clear()
    c = TestClient(api.app)
    a = c.post("/api/auth/forgot", json={"email": "nobody@x.com"}).json()
    b = c.post("/api/auth/forgot", json={"email": "boss@x.com"}).json()
    assert a == b
    assert len(mailer.OUTBOX) == 1 and mailer.OUTBOX[0]["To"] == "boss@x.com"


def test_reset_password_flow_logs_out_old_sessions(env, smtp):
    old_device = signup("boss@x.com")
    TestClient(api.app).post("/api/auth/forgot", json={"email": "boss@x.com"})
    token = link_token("reset-password")
    c = TestClient(api.app)
    assert c.post("/api/auth/reset", json={"token": token, "password": "short"}).status_code == 400
    r = c.post("/api/auth/reset", json={"token": token, "password": "brand-new-pass"})
    assert r.status_code == 200 and r.json()["email"] == "boss@x.com"
    assert c.get("/api/auth/me").status_code == 200           # logged in with the new session
    assert old_device.get("/api/auth/me").status_code == 401  # old session revoked
    assert c.post("/api/auth/reset", json={"token": token, "password": "another-pass1"}).status_code == 400  # one use
    login = TestClient(api.app).post("/api/auth/login", json={"email": "boss@x.com", "password": "brand-new-pass"})
    assert login.status_code == 200


def test_reset_token_expires(env, smtp):
    signup("boss@x.com")
    TestClient(api.app).post("/api/auth/forgot", json={"email": "boss@x.com"})
    token = link_token("reset-password")
    conn = db.connect()
    conn.execute("UPDATE auth_tokens SET expires_at = ?", ((datetime.now() - timedelta(minutes=1)).isoformat(),))
    conn.commit()
    r = TestClient(api.app).post("/api/auth/reset", json={"token": token, "password": "brand-new-pass"})
    assert r.status_code == 400 and "expired" in r.json()["detail"]


def test_forgot_is_rate_limited(env, smtp):
    c = TestClient(api.app)
    for _ in range(3):
        assert c.post("/api/auth/forgot", json={"email": "a@x.com"}).status_code == 200
    assert c.post("/api/auth/forgot", json={"email": "a@x.com"}).status_code == 429


def test_tokens_are_stored_hashed(env, smtp):
    signup("boss@x.com")
    TestClient(api.app).post("/api/auth/forgot", json={"email": "boss@x.com"})
    token = link_token("reset-password")
    stored = db.connect().execute("SELECT token_hash FROM auth_tokens").fetchone()[0]
    assert token not in stored and stored == security.hash_one_time_token(token)


# ------------------------------------------------------------------ email verification
def test_first_user_verified_others_get_link(env):
    admin = signup("boss@x.com")
    assert admin.get("/api/auth/me").json()["email_verified"] is True
    mailer.OUTBOX.clear()
    user = signup("u@x.com")
    assert user.get("/api/auth/me").json()["email_verified"] is False
    token = link_token("verify-email")
    assert TestClient(api.app).post("/api/auth/verify", json={"token": token}).json()["email"] == "u@x.com"
    assert user.get("/api/auth/me").json()["email_verified"] is True


def test_unverified_user_cannot_spend_platform_ai(env, smtp):
    admin = signup("boss@x.com")
    admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    user = signup("u@x.com")
    # until the email is confirmed, the app itself stays closed (account.gate), AI included
    assert user.get("/api/auth/me").json()["next_step"] == "verify_email"
    r = user.get("/api/stats")
    assert r.status_code == 403 and "Confirm your email" in r.json()["detail"]
    assert user.post("/api/jobs/1/score").status_code == 403
    TestClient(api.app).post("/api/auth/verify", json={"token": link_token("verify-email")})
    assert user.get("/api/stats").json()["ai_billing"] == "platform"


def test_verification_not_required_without_smtp(env):
    admin = signup("boss@x.com")
    admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    user = signup("u@x.com")
    stats = user.get("/api/stats").json()
    assert stats["email_verified"] is False and stats["ai_billing"] == "platform"


def test_resend_verification(env, smtp):
    signup("boss@x.com")
    user = signup("u@x.com")
    mailer.OUTBOX.clear()
    assert user.post("/api/auth/resend-verification").status_code == 200
    assert len(mailer.OUTBOX) == 1


def test_existing_users_count_as_verified(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.executescript("""
        CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL,
                            name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL,
                            role TEXT NOT NULL DEFAULT 'user');
        INSERT INTO users (email, name, password_hash, created_at) VALUES ('a@x.com','A','h','t');
    """)
    old.close()
    monkeypatch.setattr(db, "DB_PATH", path)
    assert db.connect().execute("SELECT email_verified FROM users").fetchone()[0] == 1


# ------------------------------------------------------------------ daily automatic run
@pytest.fixture()
def fake_jobs(monkeypatch):
    recent = datetime.now(timezone.utc).isoformat()
    jobs = [Job("t", "1", "React Developer", "Acme", "Pune", "u", "react javascript typescript", posted=recent)]
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:react", "t", lambda: jobs)], []))


def test_tick_runs_once_per_day_after_the_hour(env, fake_jobs, monkeypatch):
    signup("boss@x.com")
    signup("u@x.com")
    calls = []
    monkeypatch.setattr(scheduler, "run_pass", lambda force=False: calls.append(1))
    morning = datetime.now().replace(hour=6, minute=0)
    assert scheduler.tick(morning) is False                    # before 7:00
    assert scheduler.tick(morning.replace(hour=7)) is True
    assert scheduler.tick(morning.replace(hour=9)) is False    # already ran today
    assert calls == [1]


def test_tick_respects_admin_switch(env, monkeypatch):
    admin = signup("boss@x.com")
    admin.put("/api/admin/settings", json={"auto_run_enabled": False})
    monkeypatch.setattr(scheduler, "run_pass", lambda force=False: pytest.fail("must not run"))
    assert scheduler.tick(datetime.now().replace(hour=23)) is False


def test_daily_pass_runs_active_users_only(env, fake_jobs):
    signup("boss@x.com")
    signup("u@x.com")
    signup("off@x.com")
    signup("gone@x.com")
    conn = db.connect()
    off = db.user_by_email(conn, "off@x.com")["id"]
    ctx = account.context(conn, off)
    ctx.cfg["schedule"]["daily_run"] = False
    account.save_config(conn, off, ctx.cfg)
    long_ago = (datetime.now() - timedelta(days=30)).isoformat(timespec="seconds")
    conn.execute("UPDATE users SET last_seen_at = ? WHERE email = 'gone@x.com'", (long_ago,))
    conn.commit()

    report = scheduler.run_pass()
    assert report.users_run == 2 and report.users_skipped == 1 and report.with_ai == 0
    counts = dict(conn.execute(
        "SELECT u.email, COUNT(j.id) FROM users u LEFT JOIN jobs j ON j.user_id = u.id GROUP BY u.email").fetchall())
    assert counts == {"boss@x.com": 1, "u@x.com": 1, "off@x.com": 0, "gone@x.com": 0}
    assert api.RUNS[db.user_by_email(conn, "u@x.com")["id"]].trigger == "auto"


def test_digest_email_lists_new_matches(env, smtp):
    signup("boss@x.com")
    conn = db.connect()
    uid = db.user_by_email(conn, "boss@x.com")["id"]
    since = datetime.now().isoformat(timespec="seconds")
    db.insert_job(conn, uid, Job("t", "9", "React Developer", "Acme", "Pune", "u", "react"), ["react", "node.js"])
    db.insert_job(conn, uid, Job("t", "10", "Painter", "Brush Co", "Pune", "u", "walls"), [])  # no skill match
    mailer.OUTBOX.clear()
    scheduler._digest(conn, account.context(conn, uid), since)
    body = mailer.OUTBOX[-1].get_content()
    assert "React Developer at Acme" in body and "react, node.js" in body and "Painter" not in body


def test_admin_can_trigger_daily_run(env, fake_jobs):
    admin = signup("boss@x.com")
    assert admin.post("/api/admin/auto-run").status_code == 200
    import time

    for _ in range(100):  # the pass runs on a background thread; let it finish inside this test
        if not scheduler.is_running() and scheduler.LAST_REPORT:
            break
        time.sleep(0.05)
    assert scheduler.LAST_REPORT.users_run == 1
    status = admin.get("/api/admin/overview").json()["auto_run"]
    assert status["hour"] == 7 and status["email_configured"] is False


def test_digest_includes_follow_ups(env, smtp):
    signup("boss@x.com")
    conn = db.connect()
    uid = db.user_by_email(conn, "boss@x.com")["id"]
    jid = db.insert_job(conn, uid, Job("t", "5", "Frontend Engineer", "Zeta", "Pune", "u", "react"), [])
    db.set_status(conn, uid, jid, "applied")
    conn.execute("UPDATE jobs SET applied_at = ? WHERE id = ?", ((datetime.now() - timedelta(days=8)).isoformat(), jid))
    conn.commit()
    mailer.OUTBOX.clear()
    scheduler._digest(conn, account.context(conn, uid), datetime.now().isoformat(timespec="seconds"))
    msg = mailer.OUTBOX[-1]
    assert msg["Subject"] == "1 application to follow up on"
    assert "Frontend Engineer at Zeta" in msg.get_content() and "/tracker" in msg.get_content()


def test_daily_pass_runs_users_in_parallel(env, monkeypatch):
    import threading
    import time as _t
    conn = db.connect()
    for i in range(12):
        account.signup(conn, f"p{i}@x.com", f"P{i}", "password123")
    active, peak, done = [0], [0], []
    lock = threading.Lock()

    def slow_run(ctx, use_ai):
        with lock:
            active[0] += 1
            peak[0] = max(peak[0], active[0])
        _t.sleep(0.5)
        with lock:
            active[0] -= 1
            done.append(ctx.user_id)
        runs_state = api.RUNS[ctx.user_id]
        runs_state.running = False

    monkeypatch.setattr(scheduler.runs, "execute", slow_run)
    start = _t.time()
    report = scheduler.run_pass(force=True)
    took = _t.time() - start
    assert report.users_run == 12 and len(set(done)) == 12 and not report.errors
    assert peak[0] == scheduler.PARALLEL_USERS and took < 3.5  # one by one would take 6 s


# ------------------------------------------------------------------ Brevo HTTPS email API
def test_brevo_api_delivery(tmp_path, monkeypatch):
    import requests
    from types import SimpleNamespace
    from agent import platform_settings

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-test-123")
    monkeypatch.setenv("SMTP_FROM", "ApplyAlter <noreply@applyalter.in>")
    mailer.reset_cache()

    assert mailer.is_configured() is True
    calls = []

    def fake_post(url, json=None, headers=None, timeout=None):
        calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
        return SimpleNamespace(status_code=201, text='{"messageId":"<1>"}', json=lambda: {"messageId": "<1>"})

    monkeypatch.setattr(requests, "post", fake_post)
    assert mailer.send_test("user@example.com") is None
    assert len(calls) == 1
    assert calls[0]["url"] == "https://api.brevo.com/v3/smtp/email"
    assert calls[0]["headers"]["api-key"] == "xkeysib-test-123"
    assert calls[0]["json"]["sender"] == {"email": "noreply@applyalter.in", "name": "ApplyAlter"}
    assert calls[0]["json"]["to"] == [{"email": "user@example.com"}]
    assert calls[0]["json"]["subject"] == "ApplyAlter test email"

    # Admin key storage and HTTP error propagation
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    conn = db.connect()
    platform_settings.set_key(conn, "brevo_api_key", "xkeysib-admin-456")
    monkeypatch.setattr(
        requests,
        "post",
        lambda *a, **k: SimpleNamespace(status_code=401, text='{"message":"Key not found"}',
                                        json=lambda: {"message": "Key not found"}),
    )
    err = mailer.send_test("user@example.com")
    assert err == "Brevo API (401): Key not found"
    mailer.reset_cache()
