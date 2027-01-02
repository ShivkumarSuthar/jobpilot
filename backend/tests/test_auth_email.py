"""Password reset, email verification and the daily automatic run. No network, no real email."""
import re
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from agent import account, api, db, email_otp, mailer, pipeline, platform_settings, scheduler, security
from agent.sources import Job, Query


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)  # never talk to a real SMTP server
    mailer.OUTBOX.clear()
    email_otp.OUTBOX.clear()
    api.LIMITER.fails.clear()
    api.EMAIL_LIMITER.fails.clear()
    api.RUNS.clear()
    return tmp_path


@pytest.fixture()
def smtp(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")


def _signup_otp_code() -> str:
    if mailer.OUTBOX:
        body = mailer.OUTBOX[-1].get_content()
        m = re.search(r"\b(\d{6})\b", body)
        if m:
            return m.group(1)
    if email_otp.OUTBOX:
        return email_otp.OUTBOX[-1][1]
    raise AssertionError("No 6-digit verification OTP found in mailer.OUTBOX or email_otp.OUTBOX")


def signup(email: str, name: str = "T", confirm_owner: bool = True) -> TestClient:
    c = TestClient(api.app)
    sent = len(mailer.OUTBOX)
    otp_sent = len(email_otp.OUTBOX)
    r = c.post("/api/auth/signup", json={"name": name, "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    # With email set up, an ADMIN_EMAILS address becomes admin only after confirming its 6-digit OTP (the
    # owner does that once). Do it here, and drop that email so tests see only their own mail.
    if confirm_owner and email in account.admin_emails() and (len(mailer.OUTBOX) > sent or len(email_otp.OUTBOX) > otp_sent):
        code = _signup_otp_code()
        if len(mailer.OUTBOX) > sent:
            mailer.OUTBOX.pop()
        if len(email_otp.OUTBOX) > otp_sent:
            email_otp.OUTBOX.pop()
        assert c.post("/api/auth/email-otp/verify", json={"code": code}).status_code == 200
    return c


def link_token(path: str) -> str:
    body = mailer.OUTBOX[-1].get_content()
    return re.search(rf"/{path}\?token=([\w-]+)", body).group(1)


# ------------------------------------------------------------------ one form: email first
def test_email_first_says_what_comes_next(env):
    signup("asha@x.com")
    c = TestClient(api.app)
    ask = lambda email, **more: c.post("/api/auth/email-check", json={"email": email, **more})  # noqa: E731
    assert ask(" Asha@X.com ").json() == {"account": "password"}
    assert ask("new@x.com").json() == {"account": "new"}
    conn = db.connect()
    try:
        account.oauth_login(conn, "g@x.com", "G")
    finally:
        conn.close()
    assert ask("g@x.com").json() == {"account": "google"}
    assert ask("nope").status_code == 400
    slip = ask("asha@gmial.com", email_sure=False)
    assert slip.status_code == 400 and "asha@gmail.com" in slip.json()["detail"]
    assert ask("asha@gmial.com", email_sure=True).json() == {"account": "new"}


def test_email_first_is_limited_and_says_when_signups_are_closed(env):
    c = TestClient(api.app)
    conn = db.connect()
    try:
        platform_settings.save_settings(conn, {"signup_open": False})
    finally:
        conn.close()
    r = c.post("/api/auth/email-check", json={"email": "new@x.com"})
    assert r.status_code == 400 and "closed" in r.json()["detail"]
    codes = [c.post("/api/auth/email-check", json={"email": "new@x.com"}).status_code for _ in range(api.EMAIL_CHECK_LIMITER.MAX_FAILS)]
    assert codes[-1] == 429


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
    stored = db.connect().execute("SELECT token_hash FROM auth_tokens WHERE purpose = 'reset'").fetchone()[0]
    assert token not in stored and stored == security.hash_one_time_token(token)


def test_owner_address_becomes_admin_only_after_confirming(env, smtp):
    """With email set up, signing up with an ADMIN_EMAILS address proves nothing: whoever got there first
    must not become admin. The role comes once the confirmation link is opened."""
    squatter = signup("boss@x.com", confirm_owner=False)
    me = squatter.get("/api/auth/me").json()
    assert me["role"] == "user" and me["email_verified"] is False
    assert squatter.get("/api/admin/overview").status_code in (401, 403)
    code = _signup_otp_code()
    squatter.post("/api/auth/email-otp/verify", json={"code": code})
    assert squatter.get("/api/auth/me").json()["role"] == "admin"


# ------------------------------------------------------------------ email verification
def test_first_user_verified_others_get_link(env):
    admin = signup("boss@x.com")
    assert admin.get("/api/auth/me").json()["email_verified"] is True
    mailer.OUTBOX.clear()
    email_otp.OUTBOX.clear()
    user = signup("u@x.com")
    assert user.get("/api/auth/me").json()["email_verified"] is False
    code = _signup_otp_code()
    assert user.post("/api/auth/email-otp/verify", json={"code": code}).json()["ok"] is True
    assert user.get("/api/auth/me").json()["email_verified"] is True


def test_unverified_user_cannot_spend_platform_ai(env, smtp):
    admin = signup("boss@x.com")
    admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    user = signup("u@x.com")
    # until the email is confirmed, browsing is open (soft_user: real jobs before the check) but AI is not
    assert user.get("/api/auth/me").json()["next_step"] == "verify_email"
    assert user.get("/api/stats").status_code == 200
    r = user.post("/api/jobs/1/score")
    assert r.status_code == 403 and "Confirm your email" in r.json()["detail"]
    user.post("/api/auth/email-otp/verify", json={"code": _signup_otp_code()})
    assert user.get("/api/stats").json()["ai_billing"] == "platform"


def test_verification_not_required_without_smtp(env):
    admin = signup("boss@x.com")
    admin.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    user = signup("u@x.com")
    stats = user.get("/api/stats").json()
    assert stats["email_verified"] is False and stats["ai_billing"] == "platform"


def test_local_dev_skips_email_verification(env, smtp, monkeypatch):
    db.connect().close()  # wipe applyalter_test for this test before clearing TEST_SCOPE
    monkeypatch.setattr(db, "TEST_SCOPE", None)
    monkeypatch.setenv("APP_URL", "http://localhost:3000")
    mailer.reset_cache()

    local_user = signup("local@x.com")
    me = local_user.get("/api/auth/me").json()
    # With email configured, even local dev verifies email via 6-digit OTP so the flow matches production.
    assert me["email_verified"] is False and me["next_step"] == "verify_email"
    code = _signup_otp_code()
    assert local_user.post("/api/auth/email-otp/verify", json={"code": code}).status_code == 200
    assert local_user.get("/api/auth/me").json()["email_verified"] is True
    assert len(mailer.OUTBOX) >= 1
    mailer.OUTBOX.clear()

    monkeypatch.setattr(account, "APP_ENV", "production")
    prod_user = signup("prod@x.com")
    me_prod = prod_user.get("/api/auth/me").json()
    assert me_prod["email_verified"] is False and me_prod["next_step"] == "verify_email"
    assert len(mailer.OUTBOX) == 1


def test_resend_verification(env, smtp):
    signup("boss@x.com")
    user = signup("u@x.com")
    mailer.OUTBOX.clear()
    assert user.post("/api/auth/resend-verification").status_code == 200
    assert len(mailer.OUTBOX) == 1


def test_existing_users_count_as_verified(old_database):
    old_database("""
        CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL,
                            name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL,
                            role TEXT NOT NULL DEFAULT 'user');
        INSERT INTO users (email, name, password_hash, created_at) VALUES ('a@x.com','A','h','t');
    """)
    assert db.connect().execute("SELECT email_verified FROM users").fetchone()[0] == 1


# ------------------------------------------------------------------ daily automatic run
@pytest.fixture()
def fake_jobs(monkeypatch):
    recent = datetime.now(timezone.utc).isoformat()
    jobs = [Job("t", "1", "React Developer", "Acme", "Pune", "u", "react javascript typescript", posted=recent)]
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:react", "t", lambda: jobs)], []))


def test_tick_runs_each_user_once_a_day_in_their_slot(env, fake_jobs, monkeypatch):
    signup("boss@x.com")
    signup("u@x.com")
    calls = []
    monkeypatch.setattr(scheduler, "_run_one", lambda uid, force, report, lock: calls.append(uid))

    class Now:  # run submitted work at once, so the test sees it
        def submit(self, fn, *a):
            fn(*a)
    monkeypatch.setattr(scheduler, "_executor", lambda size: Now())
    monkeypatch.setattr(scheduler, "_sweep_catalog", lambda: None)
    day = datetime.now().replace(minute=0, second=0, microsecond=0)
    assert scheduler.tick(day.replace(hour=4, minute=59)) is False   # default list by 6:00 -> searches from 5:00
    assert scheduler.tick(day.replace(hour=6)) is True
    assert scheduler.tick(day.replace(hour=9)) is False              # already ran today
    assert sorted(calls) == sorted(r[0] for r in db.connect().execute("SELECT id FROM users").fetchall())


def test_tick_respects_admin_switch(env, monkeypatch):
    admin = signup("boss@x.com")
    admin.put("/api/admin/settings", json={"auto_run_enabled": False})
    monkeypatch.setattr(scheduler, "_run_one", lambda *a: pytest.fail("must not run"))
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
    assert mailer.OUTBOX[-1].channel == mailer.GENERAL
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
    # The default hour lives in platform settings (6 AM India time today); the test follows it.
    assert status["hour"] == platform_settings.DEFAULTS["auto_run_hour"] and status["email_configured"] is False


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


# ------------------------------------------------------------------ two channels: Resend (auth) and Brevo (general)
@pytest.fixture()
def providers(tmp_path, monkeypatch):
    """Both API providers set up from the environment, every HTTPS call recorded instead of sent."""
    import requests
    from types import SimpleNamespace

    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.setenv("RESEND_API_KEY", "re_test_123")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "no-reply@applyalter.in")
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-test-123")
    monkeypatch.setenv("BREVO_FROM_EMAIL", "hello@applyalter.in")
    monkeypatch.setattr(mailer.time, "sleep", lambda s: None)
    monkeypatch.setattr(mailer, "_flush_soon", lambda: None)  # tests flush the queue themselves
    mailer.reset_cache()
    calls, answers = [], []

    def fake_post(url, json=None, headers=None, timeout=None):
        calls.append({"url": url, "json": json, "headers": headers})
        status, body = answers.pop(0) if answers else (200, {"id": "abc", "messageId": "<1>"})
        return SimpleNamespace(status_code=status, text=str(body), json=lambda: body)

    monkeypatch.setattr(requests, "post", fake_post)
    yield SimpleNamespace(calls=calls, answers=answers)
    mailer.reset_cache()


def test_auth_email_goes_through_resend_only(providers):
    assert mailer.send_test("user@example.com", mailer.AUTH) is None
    assert len(providers.calls) == 1
    call = providers.calls[0]
    assert call["url"] == mailer.RESEND_URL
    assert call["headers"]["Authorization"] == "Bearer re_test_123" and call["headers"]["Idempotency-Key"]
    assert call["json"]["from"] == "ApplyAlter <no-reply@applyalter.in>"
    assert call["json"]["to"] == ["user@example.com"]
    assert "reply_to" not in call["json"]  # nobody reads the no-reply address


def test_general_email_goes_through_brevo_only_with_reply_to(providers, monkeypatch):
    monkeypatch.setenv("SUPPORT_REPLY_TO", "support@applyalter.in")
    mailer.reset_cache()
    assert mailer.send_test("user@example.com", mailer.GENERAL) is None
    assert len(providers.calls) == 1
    call = providers.calls[0]
    assert call["url"] == mailer.BREVO_URL and call["headers"]["api-key"] == "xkeysib-test-123"
    assert call["json"]["sender"] == {"email": "hello@applyalter.in", "name": "ApplyAlter"}
    assert call["json"]["to"] == [{"email": "user@example.com"}]
    assert call["json"]["replyTo"] == {"email": "support@applyalter.in"}
    # without a support inbox, replies go to the general sender itself
    monkeypatch.delenv("SUPPORT_REPLY_TO")
    mailer.reset_cache()
    mailer.send_test("user@example.com", mailer.GENERAL)
    assert providers.calls[1]["json"]["replyTo"] == {"email": "hello@applyalter.in"}


def test_resend_retries_once_with_the_same_idempotency_key(providers):
    providers.answers[:] = [(500, {"message": "boom"}), (200, {"id": "x"})]
    assert mailer.send_test("user@example.com", mailer.AUTH) is None
    assert len(providers.calls) == 2
    assert providers.calls[0]["headers"]["Idempotency-Key"] == providers.calls[1]["headers"]["Idempotency-Key"]
    # a bad request is not retried, and nothing falls over to Brevo
    providers.calls.clear()
    providers.answers[:] = [(422, {"message": "Invalid `from` field"})]
    assert mailer.send_test("user@example.com", mailer.AUTH) == "Resend API (422): Invalid `from` field"
    assert [c["url"] for c in providers.calls] == [mailer.RESEND_URL]


def test_brevo_failure_is_not_retried_or_sent_through_resend(providers):
    providers.answers[:] = [(500, {"message": "down"})]
    assert mailer.send_test("user@example.com", mailer.GENERAL) == "Brevo API (500): down"
    assert [c["url"] for c in providers.calls] == [mailer.BREVO_URL]


def test_brevo_key_alone_never_sends_auth_email(providers, monkeypatch):
    """Without Resend, confirmation and reset emails are not sent at all (not through Brevo), and the app says so."""
    monkeypatch.delenv("RESEND_API_KEY")
    mailer.reset_cache()
    assert not mailer.auth_configured() and mailer.general_configured()
    assert mailer.send_test("user@example.com", mailer.AUTH).startswith("No Resend API key")
    mailer.send_auth_email("user@example.com", "Reset", "link", kind="reset", wait=True)
    assert providers.calls == []
    r = TestClient(api.app).post("/api/auth/forgot", json={"email": "user@example.com"})
    assert r.status_code == 503


def test_resend_key_alone_never_sends_general_email(providers, monkeypatch):
    monkeypatch.delenv("BREVO_API_KEY")
    mailer.reset_cache()
    assert mailer.auth_configured() and not mailer.general_configured()
    mailer.send_general_email("user@example.com", "News", "hello", kind="announcement", wait=True)
    assert providers.calls == []


def test_admin_keys_and_settings_for_both_providers(providers, monkeypatch):
    for var in ("RESEND_API_KEY", "RESEND_FROM_EMAIL", "BREVO_API_KEY", "BREVO_FROM_EMAIL"):
        monkeypatch.delenv(var)
    mailer.reset_cache()
    admin = signup("boss@x.com")
    assert admin.put("/api/admin/keys", json={"resend_api_key": "xkeysib-wrong"}).status_code == 400
    assert admin.put("/api/admin/keys", json={"brevo_api_key": "re_wrong"}).status_code == 400
    assert admin.put("/api/admin/keys", json={"resend_api_key": "re_admin", "brevo_api_key": "xkeysib-admin"}
                     ).status_code == 200
    assert admin.put("/api/admin/settings", json={"auth_from_email": "not an email"}).status_code == 400
    assert admin.put("/api/admin/settings", json={"general_from_name": "Evil <x@y.z>"}).status_code == 400
    r = admin.put("/api/admin/settings", json={"auth_from_email": "No-Reply@ApplyAlter.in", "auth_from_name": "ApplyAlter",
                                               "general_from_email": "hello@applyalter.in",
                                               "general_from_name": "ApplyAlter Team",
                                               "support_reply_to": "support@applyalter.in"})
    assert r.status_code == 200 and r.json()["auth_from_email"] == "no-reply@applyalter.in"
    st = admin.get("/api/admin/email/status").json()
    assert st["auth"]["transport"] == "resend" and st["auth"]["from"] == "ApplyAlter <no-reply@applyalter.in>"
    assert st["general"]["transport"] == "brevo" and st["general"]["from"] == "ApplyAlter Team <hello@applyalter.in>"
    assert st["general"]["reply_to"] == "support@applyalter.in"
    r = admin.post("/api/admin/email/test", json={"channel": "general"})
    assert r.status_code == 200 and r.json()["transport"] == "brevo"
    assert providers.calls[-1]["url"] == mailer.BREVO_URL and providers.calls[-1]["headers"]["api-key"] == "xkeysib-admin"
    r = admin.post("/api/admin/email/test", json={"channel": "auth"})
    assert r.status_code == 200 and providers.calls[-1]["headers"]["Authorization"] == "Bearer re_admin"
    assert "re_admin" not in str(admin.get("/api/admin/keys").json())


def test_each_email_uses_its_channel(env, smtp):
    """Confirmation and reset are auth emails; the daily digest is a general one."""
    signup("boss@x.com")
    signup("u@x.com")
    assert mailer.OUTBOX[-1].channel == mailer.AUTH and "verification code" in mailer.OUTBOX[-1]["Subject"]
    assert "Reply-To" not in mailer.OUTBOX[-1]
    TestClient(api.app).post("/api/auth/forgot", json={"email": "u@x.com"})
    assert mailer.OUTBOX[-1].channel == mailer.AUTH and "Reset" in mailer.OUTBOX[-1]["Subject"]
    mailer.send_general_email("u@x.com", "Hello", "body", kind="announcement")
    assert mailer.OUTBOX[-1].channel == mailer.GENERAL


def test_header_injection_is_refused(env, smtp):
    with pytest.raises(ValueError):
        mailer.send_general_email("u@x.com", "Hi\r\nBcc: everyone@x.com", "body", kind="announcement")


def test_one_time_links_never_reach_a_production_log(env, monkeypatch, caplog):
    monkeypatch.setenv("APP_URL", "https://applyalter.in")
    mailer.reset_cache()
    with caplog.at_level("WARNING", logger="agent.mailer"):
        mailer.send_auth_email("u@x.com", "Reset your ApplyAlter password", "https://applyalter.in/reset?token=SECRET",
                               kind="reset")
    assert "SECRET" not in caplog.text and "u@x.com" not in caplog.text and "not-configured" in caplog.text
    mailer.reset_cache()


# ------------------------------------------------------------------ queue, daily limits, HTML, unsubscribe, contact
def _rows(**where):
    conn = db.connect()
    try:
        sql = "SELECT * FROM email_queue" + (" WHERE " + " AND ".join(f"{k} = ?" for k in where) if where else "")
        return [dict(r) for r in conn.execute(sql + " ORDER BY id", tuple(where.values())).fetchall()]
    finally:
        conn.close()


def test_general_emails_wait_for_the_daily_limit(providers, monkeypatch):
    conn = db.connect()
    platform_settings.save_settings(conn, {"general_daily_limit": 2})
    conn.close()
    for i in range(3):
        mailer.send_general_email(f"u{i}@x.com", f"News {i}", "hello", kind="announcement")
    mailer.flush_queue()
    assert [c["url"] for c in providers.calls] == [mailer.BREVO_URL] * 2
    assert [r["status"] for r in _rows()] == ["sent", "sent", "queued"]
    st = mailer.status()["general"]
    assert st["sent_today"] == 2 and st["queued"] == 1 and st["limit"] == 2
    # sent bodies are cleared; the waiting one keeps its body for tomorrow
    assert [bool(r["body_text"]) for r in _rows()] == [False, False, True]
    # the next provider day (midnight UTC) it goes out
    mailer.flush_queue(now=datetime.now() + timedelta(days=1))
    assert len(providers.calls) == 3 and _rows()[-1]["status"] == "sent"


def test_urgent_emails_go_first_and_stale_ones_expire(providers):
    conn = db.connect()
    platform_settings.save_settings(conn, {"general_daily_limit": 1})
    conn.close()
    mailer.send_general_email("a@x.com", "News", "hello", kind="announcement")
    mailer.send_general_email("b@x.com", "Your matches", "jobs", kind="digest")
    mailer.flush_queue()
    assert [c["json"]["to"][0]["email"] for c in providers.calls] == ["b@x.com"]  # the digest before the news
    providers.calls.clear()
    conn = db.connect()
    conn.execute("DELETE FROM email_queue")
    conn.commit()
    conn.close()
    mailer.send_general_email("old@x.com", "Your matches", "jobs", kind="digest")
    mailer.send_general_email("new@x.com", "Contact", "hi", kind="contact")
    mailer.flush_queue(now=datetime.now() + timedelta(days=1))   # limit 1: contact first; the digest is stale
    assert [c["json"]["to"][0]["email"] for c in providers.calls] == ["new@x.com"]
    assert {r["to_email"]: r["status"] for r in _rows()} == {"old@x.com": "expired", "new@x.com": "sent"}


def test_queue_retries_only_when_the_provider_did_not_take_it(providers):
    providers.answers[:] = [(500, {"message": "down"})]
    mailer.send_general_email("a@x.com", "News", "hello", kind="announcement", wait=True)
    row = _rows()[0]
    assert row["status"] == "queued" and row["attempts"] == 1 and "500" in row["last_error"]
    mailer.flush_queue(now=datetime.now() + timedelta(minutes=6))
    assert _rows()[0]["status"] == "sent" and len(providers.calls) == 2
    providers.answers[:] = [(400, {"message": "invalid email"})]
    mailer.send_general_email("bad@x.com", "News", "hello", kind="announcement", wait=True)
    assert _rows()[-1]["status"] == "failed" and len(providers.calls) == 3
    # a send cut off by a restart is never repeated
    conn = db.connect()
    conn.execute("""INSERT INTO email_queue (channel, kind, to_email, subject, body_text, status, created_at, send_after,
                        claimed_at) VALUES ('general', 'announcement', 'cut@x.com', 's', 'b', 'sending', ?, ?, ?)""",
                 ((datetime.now() - timedelta(hours=1)).isoformat(),) * 3)
    conn.commit()
    conn.close()
    mailer.flush_queue()
    assert _rows(to_email="cut@x.com")[0]["status"] == "failed" and len(providers.calls) == 3


def test_auth_emails_are_counted_but_their_body_is_never_stored(providers):
    mailer.send_auth_email("u@x.com", "Reset your ApplyAlter password", "https://x/reset?token=SECRET",
                           kind="reset", wait=True)
    row = _rows()[0]
    assert row["channel"] == "auth" and row["status"] == "sent" and row["transport"] == "resend"
    assert row["body_text"] == "" and row["body_html"] is None and "SECRET" not in str(row)
    assert mailer.status()["auth"]["sent_today"] == 1


def test_html_version_and_one_click_unsubscribe(providers, monkeypatch):
    monkeypatch.setenv("APP_URL", "https://applyalter.in")
    mailer.reset_cache()
    mailer.send_general_email("u@x.com", "Your matches", "Hi <Asha> & co\n\nhttps://applyalter.in/jobs",
                              kind="digest", button=("See my matches", "https://applyalter.in/jobs"),
                              unsubscribe_user=42, wait=True)
    payload = providers.calls[-1]["json"]
    page = f"https://applyalter.in/unsubscribe?u=42&t={security.unsubscribe_token(42)}"
    assert payload["headers"] == {
        "List-Unsubscribe": f"<https://applyalter.in/api/email/unsubscribe?u=42&t={security.unsubscribe_token(42)}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    assert page in payload["textContent"]
    page_in_html = page.replace("&", "&amp;")
    assert "&lt;Asha&gt; &amp; co" in payload["htmlContent"] and "<Asha>" not in payload["htmlContent"]
    assert "See my matches" in payload["htmlContent"] and page_in_html in payload["htmlContent"]
    # account emails: HTML too, but no unsubscribe and nothing to reply to
    mailer.send_auth_email("u@x.com", "Confirm", "Confirm:\n\nhttps://applyalter.in/verify-email?token=t",
                           kind="verify", button=("Confirm my email", "https://applyalter.in/verify-email?token=t"),
                           wait=True)
    auth = providers.calls[-1]["json"]
    assert "Confirm my email" in auth["html"] and "headers" not in auth and "Unsubscribe" not in auth["html"]


def test_unsubscribe_link_turns_job_emails_off(env, smtp):
    c = signup("boss@x.com")
    uid = db.user_by_email(db.connect(), "boss@x.com")["id"]
    anon = TestClient(api.app)
    assert anon.post(f"/api/email/unsubscribe?u={uid}&t=wrong").status_code == 400
    assert anon.post(f"/api/email/unsubscribe?u={uid + 1}&t={security.unsubscribe_token(uid)}").status_code == 400
    good = f"u={uid}&t={security.unsubscribe_token(uid)}"
    assert anon.get(f"/api/email/unsubscribe?{good}").json()["subscribed"] is True
    r = anon.post(f"/api/email/unsubscribe?{good}", content=b"List-Unsubscribe=One-Click",
                  headers={"content-type": "application/x-www-form-urlencoded"})
    assert r.status_code == 200 and r.json()["subscribed"] is False and "boss@x.com" not in r.text
    assert c.get("/api/config").json()["schedule"]["email_digest"] is False
    assert anon.get(f"/api/email/unsubscribe?{good}").json()["subscribed"] is False


def test_contact_form(providers, monkeypatch):
    monkeypatch.setenv("SUPPORT_REPLY_TO", "support@applyalter.in")
    mailer.reset_cache()
    api.CONTACT_LIMITER.fails.clear()
    c = TestClient(api.app)
    good = {"name": "Asha", "email": "asha@example.com", "topic": "coins", "message": "My coins didn't arrive."}
    assert c.get("/api/public/legal").json()["contact_form"] is True
    assert c.post("/api/contact", json={**good, "email": "nope"}).status_code == 400
    assert c.post("/api/contact", json={**good, "message": "short"}).status_code == 422
    assert c.post("/api/contact", json={**good, "website": "spam.example"}).json() == {"ok": True}  # honeypot
    assert providers.calls == []
    assert c.post("/api/contact", json=good).status_code == 200
    mailer.flush_queue()
    call = providers.calls[-1]["json"]
    assert call["to"] == [{"email": "support@applyalter.in"}] and call["replyTo"] == {"email": "asha@example.com"}
    assert call["subject"] == "[Contact] Sparks and payments - Asha" and "My coins didn't arrive." in call["textContent"]
    assert c.post("/api/contact", json=good).status_code == 200
    assert c.post("/api/contact", json=good).status_code == 200
    assert c.post("/api/contact", json=good).status_code == 429  # 3 per visitor per hour
    monkeypatch.delenv("BREVO_API_KEY")
    mailer.reset_cache()
    api.CONTACT_LIMITER.fails.clear()
    assert c.get("/api/public/legal").json()["contact_form"] is False
    assert c.post("/api/contact", json=good).status_code == 503  # never through Resend


def test_admin_contact_management_and_inbox(providers, monkeypatch):
    monkeypatch.setenv("SUPPORT_REPLY_TO", "support@applyalter.in")
    mailer.reset_cache()
    api.CONTACT_LIMITER.fails.clear()
    admin = signup("boss@x.com")
    r = admin.put("/api/admin/settings", json={
        "admin_mfa_required": False,
        "operator_name": "ApplyAlter Labs",
        "contact_email": "help@applyalter.in",
        "contact_whatsapp": "+91 98765 11111",
        "contact_hours": "Mon-Fri, 9 AM - 6 PM IST",
        "contact_response_time": "Reply in 24 hours",
        "contact_intro": "Custom intro from admin.",
        "contact_form_title": "Write to support",
        "contact_topics": [{"id": "partnerships", "label": "Partnerships"}, {"id": "other", "label": "Other"}],
        "contact_form_enabled": True,
    })
    assert r.status_code == 200, r.text

    pub = TestClient(api.app)
    legal = pub.get("/api/public/legal").json()
    assert legal["contact_whatsapp"] == "+91 98765 11111"
    assert legal["contact_hours"] == "Mon-Fri, 9 AM - 6 PM IST"
    assert legal["contact_response_time"] == "Reply in 24 hours"
    assert legal["contact_form_title"] == "Write to support"
    assert legal["contact_topics"] == [{"id": "partnerships", "label": "Partnerships"}, {"id": "other", "label": "Other"}]
    assert legal["contact_form"] is True

    # Submission succeeds, forwards via Brevo, and appears in Admin Contact Inbox
    sub = pub.post("/api/contact", json={
        "name": "Priya",
        "email": "priya@example.com",
        "topic": "partnerships",
        "message": "We would like to discuss campus placement partnerships.",
    })
    assert sub.status_code == 200
    inbox = admin.get("/api/admin/contact-messages").json()
    assert inbox["counts"]["new"] == 1 and inbox["counts"]["all"] == 1
    msg = inbox["items"][0]
    assert msg["name"] == "Priya" and msg["topic_label"] == "Partnerships" and msg["status"] == "new"

    upd = admin.patch(f"/api/admin/contact-messages/{msg['id']}", json={"status": "replied", "admin_note": "Emailed back"})
    assert upd.status_code == 200 and upd.json()["status"] == "replied" and upd.json()["admin_note"] == "Emailed back"

    # Admin can toggle the contact form OFF
    assert admin.put("/api/admin/settings", json={"contact_form_enabled": False}).status_code == 200
    assert pub.get("/api/public/legal").json()["contact_form"] is False
    assert pub.post("/api/contact", json={
        "name": "Priya",
        "email": "priya@example.com",
        "topic": "partnerships",
        "message": "Testing disabled contact form behavior now.",
    }).status_code == 503

    # Admin can delete a message
    assert admin.delete(f"/api/admin/contact-messages/{msg['id']}").status_code == 200
    assert admin.get("/api/admin/contact-messages").json()["counts"]["all"] == 0

    # Admin can manage team members (Founder, Co-founder, etc.) exposed in /api/public/legal
    team_res = admin.put("/api/admin/settings", json={
        "team_members": [
            {"id": "shiv", "name": "Shivkumar Suthar", "role": "Founder", "bio": "Product & engineering",
             "linkedin_url": "https://www.linkedin.com/in/shiv", "x_url": "https://x.com/applyalter"},
            {"id": "asha", "name": "Asha Rao", "role": "Co-founder", "bio": "Growth & partnerships",
             "email": "asha@applyalter.in"},
        ],
    })
    assert team_res.status_code == 200, team_res.text
    pub_team = pub.get("/api/public/legal").json()["team_members"]
    assert [(m["name"], m["role"]) for m in pub_team] == [("Shivkumar Suthar", "Founder"), ("Asha Rao", "Co-founder")]

    # Invalid team LinkedIn URL is rejected
    assert admin.put("/api/admin/settings", json={
        "team_members": [{"name": "Test", "role": "Co-founder", "linkedin_url": "not-a-url"}],
    }).status_code == 400


def test_admin_sees_todays_email_figures(providers):
    admin = signup("boss@x.com")
    conn = db.connect()
    platform_settings.save_settings(conn, {"general_daily_limit": 2, "app_url": "https://applyalter.in",
                                          "admin_mfa_required": False})
    conn.close()
    mailer.reset_cache()
    for i in range(2):
        mailer.send_general_email(f"u{i}@x.com", "News", "hello", kind="announcement", wait=True)
    providers.answers[:] = [(400, {"message": "invalid email"})]
    mailer.send_auth_email("bad@x.com", "Reset", "x", kind="reset", wait=True)
    st = admin.get("/api/admin/email/status").json()
    assert st["general"]["sent_today"] == 2 and st["general"]["limit"] == 2
    assert st["auth"]["failed_today"] == 1 and st["recent_failures"][0]["to"] == "b***@x.com"
    warnings = " ".join(admin.get("/api/admin/overview").json()["setup_warnings"])
    assert "Brevo has sent 2 of its 2 emails today" in warnings


# ------------------------------------------------------------------ password change with an emailed code
def emailed_code() -> str:
    return re.match(r"(\d{6}) is your ApplyAlter code", mailer.OUTBOX[-1]["Subject"]).group(1)


def test_change_password_with_emailed_code(env, smtp):
    old_device = signup("boss@x.com")
    me = signup("boss2@x.com")
    other = TestClient(api.app)
    assert other.post("/api/auth/login", json={"email": "boss2@x.com", "password": "password123"}).status_code == 200
    mailer.OUTBOX.clear()
    r = me.post("/api/account/password/code")
    assert r.status_code == 200 and r.json()["email"] == "boss2@x.com"
    assert mailer.OUTBOX[-1]["To"] == "boss2@x.com"
    code = emailed_code()
    wrong = "000000" if code != "000000" else "111111"
    assert me.post("/api/account/password", json={"code": wrong, "new_password": "brand-new-pass"}).status_code == 400
    assert me.post("/api/account/password", json={"code": code, "new_password": "short"}).status_code == 400
    ok = me.post("/api/account/password", json={"code": code, "new_password": "brand-new-pass"})
    assert ok.status_code == 200
    assert me.get("/api/auth/me").status_code == 200       # this device stays logged in
    assert other.get("/api/auth/me").status_code == 401    # other sessions of this account are logged out
    assert old_device.get("/api/auth/me").status_code == 200  # a different account is untouched
    # one use only
    assert me.post("/api/account/password", json={"code": code, "new_password": "another-pass1"}).status_code == 400
    login = TestClient(api.app).post("/api/auth/login", json={"email": "boss2@x.com", "password": "brand-new-pass"})
    assert login.status_code == 200


def test_password_code_is_per_user_and_guesses_are_limited(env, smtp):
    a = signup("a@x.com")
    b = signup("b@x.com")
    a.post("/api/account/password/code")
    code_a = emailed_code()
    # A's code does not work for B
    assert b.post("/api/account/password", json={"code": code_a, "new_password": "brand-new-pass"}).status_code == 400
    for _ in range(5):
        a.post("/api/account/password", json={"code": "999999" if code_a != "999999" else "888888", "new_password": "brand-new-pass"})
    # locked after 5 wrong codes, even the right one waits
    assert a.post("/api/account/password", json={"code": code_a, "new_password": "brand-new-pass"}).status_code == 429


# ------------------------------------------------------------------ welcome email
def _welcomes(to):
    return [m for m in mailer.OUTBOX if m.kind == "welcome" and m["To"] == to]


def test_welcome_email_once_after_confirming(env, smtp):
    user = signup("new@x.com", name="Asha")
    code = _signup_otp_code()
    assert _welcomes("new@x.com") == []  # not before the address is proven
    c = TestClient(api.app)
    assert user.post("/api/auth/email-otp/verify", json={"code": code}).status_code == 200
    [msg] = _welcomes("new@x.com")
    assert msg.channel == mailer.GENERAL
    assert "Hi Asha" in msg.get_content() and "/score" in msg.get_content()
    assert "Welcome, Asha" in msg.html and "/icon-192.png" in msg.html and "100 free sparks" in msg.html
    user.post("/api/auth/email-otp/verify", json={"code": code})  # already verified: sends nothing
    c.post("/api/auth/forgot", json={"email": "new@x.com"})  # a reset later proves nothing new
    c.post("/api/auth/reset", json={"token": link_token("reset-password"), "password": "password456"})
    assert len(_welcomes("new@x.com")) == 1


def test_welcome_email_for_provider_signup_only_the_first_time(env, smtp):
    conn = db.connect()
    try:
        assert account.oauth_login(conn, "g@x.com", "Gia")[1] is True
        assert account.oauth_login(conn, "g@x.com", "Gia")[1] is False
    finally:
        conn.close()
    assert len(_welcomes("g@x.com")) == 1


def test_welcome_email_escapes_the_name(env, smtp):
    conn = db.connect()
    try:
        account.oauth_login(conn, "h@x.com", "<img src=x>")
    finally:
        conn.close()
    [msg] = _welcomes("h@x.com")
    assert "<img src=x>" not in msg.html and "&lt;img src=x&gt;" in msg.html


def test_welcome_email_failure_does_not_break_confirming(env, smtp, monkeypatch):
    user = signup("new@x.com")
    code = _signup_otp_code()

    def boom(*a, **k):
        raise RuntimeError("mail down")
    monkeypatch.setattr(mailer, "send_general_email", boom)
    assert user.post("/api/auth/email-otp/verify", json={"code": code}).status_code == 200


# ------------------------------------------------------------------ the look
def test_every_email_uses_the_brand_shell_and_colours(env, smtp):
    mailer.send_general_email("u@x.com", "News", "Hi <Asha>\n\nhttps://applyalter.in", kind="announcement",
                              button=("Open", "https://applyalter.in"))
    page = mailer.OUTBOX[-1].html
    assert "/icon-192.png" in page and "#4f46e5" in page and "Hi &lt;Asha&gt;" in page
    conn = db.connect()
    try:
        platform_settings.save_settings(conn, {"brand_palette": "forest"})
    finally:
        conn.close()
    mailer.reset_cache()
    mailer.send_general_email("u@x.com", "News", "https://applyalter.in", kind="announcement",
                              button=("Open", "https://applyalter.in"))
    page = mailer.OUTBOX[-1].html
    assert "#1f7a4d" in page and "#4f46e5" not in page


def test_only_one_time_codes_are_drawn_as_big_digits():
    render = mailer.email_templates.render_email_html
    otp = render("s", "", template={"blocks": [{"type": "otp", "text": "123456"}]})
    log_ = render("s", "", template={"blocks": [{"type": "code", "text": "Traceback"}]})
    assert "letter-spacing:10px" in otp and "letter-spacing:10px" not in log_ and "<pre" in log_
