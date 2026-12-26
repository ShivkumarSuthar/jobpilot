"""Mobile number check by SMS code (agent/sms_otp.py): the gate before the app opens once SMS codes are set up,
the grace period for people who joined before, and email only for the daily search. No network, no real SMS."""
from datetime import datetime, timedelta

import requests
import pytest
from fastapi.testclient import TestClient

from agent import account, api, db, mailer, platform_settings, security, sms_otp


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    mailer.OUTBOX.clear()
    sms_otp.OUTBOX.clear()
    return tmp_path


@pytest.fixture()
def sms(monkeypatch):
    """SMS codes on, in dev mode: codes land in sms_otp.OUTBOX instead of MSG91."""
    monkeypatch.setenv("SMS_OTP_DEV", "1")


@pytest.fixture()
def smtp(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")


def signup(email: str) -> TestClient:
    c = TestClient(api.app)
    r = c.post("/api/auth/signup", json={"name": "T", "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return c


def last_code() -> str:
    return sms_otp.OUTBOX[-1][1]


def age_codes(seconds: int = 31) -> None:
    """Move every sent code back in time, past the resend wait."""
    conn = db.connect()
    then = (datetime.now() - timedelta(seconds=seconds)).isoformat(timespec="seconds")
    conn.execute("UPDATE phone_otps SET created_at = ?", (then,))
    conn.commit()


def verify(c: TestClient, phone: str = "9876543210") -> None:
    assert c.post("/api/auth/phone/send", json={"phone": phone}).status_code == 200
    r = c.post("/api/auth/phone/verify", json={"code": last_code()})
    assert r.status_code == 200, r.text


# ------------------------------------------------------------------ the gate
def test_new_user_must_verify_phone_before_the_app_opens(env, sms):
    signup("boss@x.com")
    user = signup("u@x.com")
    me = user.get("/api/auth/me").json()
    assert me["next_step"] == "verify_phone" and me["phone_verified"] is False
    # Soft gate: free browsing works so users see real jobs first (with 0 welcome Sparks until verified).
    st = user.get("/api/stats")
    assert st.status_code == 200 and st.json()["coins"]["balance"] == 0
    # Protected actions (daily Sparks, AI, live runs) stay strictly blocked until OTP is completed.
    r = user.post("/api/coins/daily")
    assert r.status_code == 403 and "mobile number" in r.json()["detail"]
    assert r.headers["X-Next-Step"] == "verify_phone"

    r = user.post("/api/auth/phone/send", json={"phone": "+91 98765 43210"})
    assert r.status_code == 200 and r.json()["phone"] == "+91 ******3210"
    assert sms_otp.OUTBOX[-1][0] == "+919876543210"
    wrong = "000000" if last_code() != "000000" else "111111"
    r = user.post("/api/auth/phone/verify", json={"code": wrong})
    assert r.status_code == 400 and "4 tries left" in r.json()["detail"]
    me = user.post("/api/auth/phone/verify", json={"code": last_code()}).json()
    assert me["next_step"] is None and me["phone_verified"] is True and me["phone"] == "+91 ******3210"
    assert user.get("/api/stats").status_code == 200


def test_admin_is_never_stopped(env, sms):
    admin = signup("boss@x.com")
    assert admin.get("/api/auth/me").json()["next_step"] is None


def test_without_sms_setup_the_email_check_stays(env, smtp):
    signup("boss@x.com")
    user = signup("u@x.com")
    assert user.get("/api/auth/me").json()["next_step"] == "verify_email"


def test_admin_can_turn_the_phone_check_off(env, sms):
    signup("boss@x.com")
    platform_settings.save_settings(db.connect(), {"require_phone_verification": False})
    assert signup("u@x.com").get("/api/auth/me").json()["next_step"] is None


def test_oauth_signup_also_needs_a_phone(env, sms):
    signup("boss@x.com")
    conn = db.connect()
    uid, new = account.oauth_login(conn, "g@x.com", "G")
    assert new and account.gate(conn, db.user_by_id(conn, uid)) == "verify_phone"


# ------------------------------------------------------------------ email only for the daily search
def test_email_no_longer_blocks_but_daily_search_waits_for_it(env, sms, smtp):
    signup("boss@x.com")
    user = signup("u@x.com")
    me = user.get("/api/auth/me").json()
    assert me["next_step"] == "verify_email"  # email 6-digit OTP always runs first when email is configured
    assert me["email_verified"] is False
    assert me["daily_needs_email"] is True
    import re
    code = re.search(r"\b(\d{6})\b", mailer.OUTBOX[-1].get_content()).group(1)
    assert user.post("/api/auth/email-otp/verify", json={"code": code}).status_code == 200
    assert user.get("/api/auth/me").json()["next_step"] == "verify_phone"
    verify(user)
    me = user.get("/api/auth/me").json()
    assert me["next_step"] is None and me["email_verified"] is True
    assert me["daily_needs_email"] is False
    items = {i["key"]: i["done"] for i in me["profile"]["items"]}
    assert items["phone"] is True and items["email"] is True
    daily = user.get("/api/stats").json()["daily_search"]
    assert daily["needs_email"] is False
    ctx = account.context(db.connect(), me["id"])
    assert ctx.identity_verified and ctx.email_verified


def test_unverified_number_gets_no_platform_ai(env, sms):
    from agent import providers

    signup("boss@x.com")
    platform_settings.set_key(db.connect(), "anthropic_key", "sk-ant-platform")
    signup("u@x.com")
    conn = db.connect()
    ctx = account.context(conn, db.user_by_email(conn, "u@x.com")["id"])
    assert ctx.verification_required and not ctx.identity_verified
    assert providers.choose(ctx) is None


# ------------------------------------------------------------------ the code
def test_codes_are_stored_hashed_and_expire(env, sms):
    signup("boss@x.com")
    user = signup("u@x.com")
    user.post("/api/auth/phone/send", json={"phone": "9876543210"})
    stored = db.connect().execute("SELECT code_hash FROM phone_otps").fetchone()[0]
    assert last_code() not in stored
    conn = db.connect()
    conn.execute("UPDATE phone_otps SET expires_at = ?", ((datetime.now() - timedelta(seconds=1)).isoformat(),))
    conn.commit()
    r = user.post("/api/auth/phone/verify", json={"code": last_code()})
    assert r.status_code == 400 and "expired" in r.json()["detail"]


def test_five_wrong_tries_end_a_code(env, sms):
    signup("boss@x.com")
    user = signup("u@x.com")
    user.post("/api/auth/phone/send", json={"phone": "9876543210"})
    good = last_code()
    wrong = "000000" if good != "000000" else "111111"
    for _ in range(5):
        assert user.post("/api/auth/phone/verify", json={"code": wrong}).status_code == 400
    assert user.post("/api/auth/phone/verify", json={"code": good}).status_code == 429


def test_resend_wait_and_only_the_newest_code_works(env, sms):
    signup("boss@x.com")
    user = signup("u@x.com")
    user.post("/api/auth/phone/send", json={"phone": "9876543210"})
    first = last_code()
    r = user.post("/api/auth/phone/send", json={"phone": "9876543210"})
    assert r.status_code == 429 and "wait" in r.json()["detail"]
    age_codes()
    assert user.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 200
    if first != last_code():
        assert user.post("/api/auth/phone/verify", json={"code": first}).status_code == 400
    assert user.post("/api/auth/phone/verify", json={"code": last_code()}).status_code == 200


def test_hourly_limit_per_account(env, sms):
    signup("boss@x.com")
    user = signup("u@x.com")
    for _ in range(sms_otp.MAX_PER_HOUR):
        assert user.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 200
        age_codes()
    assert user.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 429


def test_only_indian_mobile_numbers(env, sms):
    signup("boss@x.com")
    user = signup("u@x.com")
    for bad in ("+1 415 555 0100", "12345", "5876543210"):
        r = user.post("/api/auth/phone/send", json={"phone": bad})
        assert r.status_code == 400 and "Indian mobile" in r.json()["detail"]
    assert sms_otp.OUTBOX == []


def test_one_number_one_account(env, sms):
    signup("boss@x.com")
    verify(signup("a1@x.com"))
    other = signup("a2@x.com")
    r = other.post("/api/auth/phone/send", json={"phone": "98765 43210"})
    assert r.status_code == 400 and "another ApplyAlter account" in r.json()["detail"]


# ------------------------------------------------------------------ people who joined before
def make_legacy(email: str) -> None:
    conn = db.connect()
    conn.execute("UPDATE users SET phone_legacy = 1, email_verified = 1 WHERE email = ?", (email,))
    conn.commit()


def test_joined_before_may_skip_until_the_deadline(env, sms):
    admin = signup("boss@x.com")
    old = signup("old@x.com")
    make_legacy("old@x.com")
    me = old.get("/api/auth/me").json()
    assert me["next_step"] is None and me["phone_prompt"] == {"deadline": None}
    assert old.get("/api/stats").status_code == 200

    r = admin.post("/api/admin/phone-rollout", json={"email": False})
    assert r.status_code == 200
    me = old.get("/api/auth/me").json()
    assert me["next_step"] is None and me["phone_prompt"]["deadline"] == r.json()["deadline"]

    conn = db.connect()
    db.set_setting(conn, account.PHONE_ROLLOUT_KEY, {"deadline": (datetime.now() - timedelta(minutes=1)).isoformat(
        timespec="seconds"), "started_at": "x"})
    me = old.get("/api/auth/me").json()
    assert me["next_step"] == "verify_phone" and me["phone_prompt"] is None
    verify(old)
    assert old.get("/api/auth/me").json()["next_step"] is None


def test_rollout_email_goes_to_existing_users_without_a_number(env, sms, monkeypatch):
    sent = []
    monkeypatch.setattr(mailer, "send_general_email", lambda to, subject, *a, **k: sent.append((to, subject)))
    admin = signup("boss@x.com")
    signup("old@x.com")
    make_legacy("old@x.com")
    done = signup("done@x.com")
    make_legacy("done@x.com")
    verify(done)
    signup("new@x.com")  # joined after: not legacy, asked at once instead
    r = admin.post("/api/admin/phone-rollout", json={"email": True}).json()
    import threading
    for t in threading.enumerate():
        if t.name == "phone-rollout":
            t.join(5)
    assert r["emails"] == 1 and sent == [("old@x.com", "Verify your mobile number on ApplyAlter")]
    status = admin.get("/api/admin/phone-rollout").json()
    assert status["active"] and status["pending_existing"] == 1 and status["verified_users"] == 1


def test_rollout_needs_sms_set_up(env):
    admin = signup("boss@x.com")
    assert admin.post("/api/admin/phone-rollout", json={"email": False}).status_code == 400


def test_email_confirmed_before_sms_counts_as_joined_before(env, smtp, monkeypatch):
    signup("boss@x.com")
    user = signup("u@x.com")
    import re
    code = re.search(r"\b(\d{6})\b", mailer.OUTBOX[-1].get_content()).group(1)
    assert user.post("/api/auth/email-otp/verify", json={"code": code}).status_code == 200
    monkeypatch.setenv("SMS_OTP_DEV", "1")  # MSG91 goes live later
    assert user.get("/api/auth/me").json()["phone_prompt"] == {"deadline": None}


def test_migration_marks_existing_verified_users(old_database):
    old_database("""
        CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
                            password_hash TEXT NOT NULL, created_at TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
                            email_verified INTEGER NOT NULL DEFAULT 0);
        INSERT INTO users (email, name, password_hash, created_at, email_verified) VALUES ('a@x.com','A','h','t',1);
        INSERT INTO users (email, name, password_hash, created_at, email_verified) VALUES ('b@x.com','B','h','t',0);
    """)
    rows = dict(db.connect().execute("SELECT email, phone_legacy FROM users").fetchall())
    assert rows == {"a@x.com": 1, "b@x.com": 0}


# ------------------------------------------------------------------ admin
def test_admin_clears_a_number(env, sms):
    admin = signup("boss@x.com")
    user = signup("u@x.com")
    verify(user)
    uid = user.get("/api/auth/me").json()["id"]
    row = admin.post(f"/api/admin/users/{uid}/clear-phone").json()
    assert row["phone"] is None and row["phone_verified"] is False
    again = TestClient(api.app)
    again.post("/api/auth/login", json={"email": "u@x.com", "password": "password123"})
    assert again.get("/api/auth/me").json()["next_step"] == "verify_phone"


# ------------------------------------------------------------------ testing without paying for SMS
def test_admin_dev_mode_shows_codes_in_the_panel(env):
    admin = signup("boss@x.com")
    user = signup("u@x.com")
    assert user.get("/api/auth/me").json()["next_step"] is None  # no MSG91, no dev mode: no phone check
    assert admin.put("/api/admin/settings", json={"sms_otp_dev": True}).status_code == 200
    assert user.get("/api/auth/me").json()["next_step"] == "verify_phone"
    assert user.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 200
    status = admin.get("/api/admin/phone-rollout").json()
    assert status["dev_mode"] and status["dev_allowed"]
    code = status["outbox"][0]["code"]
    assert status["outbox"][0]["phone"] == "+919876543210" and code == last_code()
    assert user.post("/api/auth/phone/verify", json={"code": code}).json()["phone_verified"] is True


def test_dev_mode_never_runs_on_the_public_site(env, monkeypatch):
    conn = db.connect()
    platform_settings.save_settings(conn, {"sms_otp_dev": True})
    assert sms_otp.dev_mode(conn)
    monkeypatch.setattr(mailer, "is_public_deployment", lambda: True)
    assert not sms_otp.dev_mode(conn) and not sms_otp.configured(conn)
    monkeypatch.setenv("SMS_OTP_DEV", "1")
    assert not sms_otp.dev_mode(conn)


def test_test_numbers_get_no_sms_and_take_the_fixed_code(env, monkeypatch):
    conn = db.connect()
    platform_settings.set_key(conn, "msg91_auth_key", "msg91-key")
    platform_settings.save_settings(conn, {"msg91_template_id": "tmpl123", "sms_test_numbers": "99999 00001, 9999900002",
                                           "sms_test_code": "482913"})
    assert platform_settings.settings(conn)["sms_test_numbers"] == ["+919999900001", "+919999900002"]
    calls = []

    def fake_post(url, json, headers, timeout):
        calls.append(json)
        r = requests.Response()
        r.status_code, r._content = 200, b'{"type": "success"}'
        return r

    monkeypatch.setattr(requests, "post", fake_post)
    signup("boss@x.com")
    first = signup("t1@x.com")
    assert first.post("/api/auth/phone/send", json={"phone": "9999900001"}).status_code == 200
    assert calls == []
    assert first.post("/api/auth/phone/verify", json={"code": "482913"}).json()["phone_verified"] is True

    second = signup("t2@x.com")  # the same test number on another test account: it moves there
    assert second.post("/api/auth/phone/send", json={"phone": "9999900001"}).status_code == 200
    assert second.post("/api/auth/phone/verify", json={"code": "482913"}).json()["phone_verified"] is True
    assert first.get("/api/auth/me").json()["phone_verified"] is True
    assert calls == []

    real = signup("real@x.com")  # a real number still gets a real SMS
    assert real.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 200
    assert len(calls) == 1 and calls[0]["recipients"][0]["otp"] != ""


def test_test_numbers_alone_do_not_turn_the_check_on(env):
    conn = db.connect()
    platform_settings.save_settings(conn, {"sms_test_numbers": ["9999900001"], "sms_test_code": "482913"})
    signup("boss@x.com")
    user = signup("u@x.com")
    assert user.get("/api/auth/me").json()["next_step"] is None
    assert user.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 503


@pytest.mark.parametrize("patch, message", [
    ({"sms_test_numbers": ["9999900001"]}, "6 digits"),
    ({"sms_test_numbers": ["9999900001"], "sms_test_code": "123456"}, "harder to guess"),
    ({"sms_test_numbers": ["9999900001"], "sms_test_code": "777777"}, "harder to guess"),
    ({"sms_test_numbers": ["12345"], "sms_test_code": "482913"}, "Indian mobile"),
    ({"sms_test_numbers": [f"99999000{i:02d}" for i in range(11)], "sms_test_code": "482913"}, "at most"),
])
def test_test_number_settings_are_checked(env, patch, message):
    with pytest.raises(platform_settings.SettingsError, match=message):
        platform_settings.save_settings(db.connect(), patch)


# ------------------------------------------------------------------ MSG91
def test_msg91_request_and_failure(env, monkeypatch):
    conn = db.connect()
    platform_settings.set_key(conn, "msg91_auth_key", "msg91-key")
    platform_settings.save_settings(conn, {"msg91_template_id": "tmpl123", "msg91_otp_var": "otp"})
    calls = []

    def reply(status, data):
        r = requests.Response()
        r.status_code, r._content = status, __import__("json").dumps(data).encode()
        return r

    def fake_post(url, json, headers, timeout):
        calls.append((url, json, headers))
        return reply(200, {"type": "success", "message": "ok"})

    monkeypatch.setattr(requests, "post", fake_post)
    signup("boss@x.com")
    user = signup("u@x.com")
    assert user.get("/api/auth/me").json()["next_step"] == "verify_phone"
    assert user.post("/api/auth/phone/send", json={"phone": "9876543210"}).status_code == 200
    url, body, headers = calls[-1]
    assert url == sms_otp.FLOW_URL and headers["authkey"] == "msg91-key"
    assert body["template_id"] == "tmpl123" and body["recipients"][0]["mobiles"] == "919876543210"
    code = body["recipients"][0]["otp"]
    assert len(code) == 6 and sms_otp.OUTBOX == []  # a real send never fills the dev outbox

    monkeypatch.setattr(requests, "post", lambda *a, **k: reply(401, {"type": "error", "message": "bad"}))
    age_codes()
    r = user.post("/api/auth/phone/send", json={"phone": "9876543210"})
    assert r.status_code == 502
    # the failed code can't be used, and the earlier one was replaced
    assert user.post("/api/auth/phone/verify", json={"code": code}).status_code == 400


def test_msg91_whatsapp_otp_and_validation(env, monkeypatch):
    conn = db.connect()
    platform_settings.set_key(conn, "msg91_auth_key", "msg91-wa-key")
    platform_settings.save_settings(conn, {
        "phone_otp_channel": "whatsapp",
        "msg91_wa_integrated_number": "+91 98000 11223",
        "msg91_wa_template_name": "otp_auth_v1",
        "msg91_wa_namespace": "ns_12345_abc",
        "msg91_wa_lang": "en",
        "msg91_wa_copy_button": True,
    })
    assert sms_otp.configured(conn) and sms_otp.channel(conn) == "whatsapp"

    calls = []

    def reply(status, data):
        r = requests.Response()
        r.status_code, r._content = status, __import__("json").dumps(data).encode()
        return r

    def fake_post(url, json, headers, timeout):
        calls.append((url, json, headers))
        return reply(200, {"status": "success", "data": {"request_id": "wa-req-1"}})

    monkeypatch.setattr(requests, "post", fake_post)
    signup("boss@x.com")
    user = signup("wauser@x.com")
    me = user.get("/api/auth/me").json()
    assert me["next_step"] == "verify_phone" and me["phone_otp_channel"] == "whatsapp"

    send_res = user.post("/api/auth/phone/send", json={"phone": "9876543210"})
    assert send_res.status_code == 200
    assert send_res.json()["channel"] == "whatsapp"

    url, body, headers = calls[-1]
    assert url == sms_otp.WA_URL and headers["authkey"] == "msg91-wa-key"
    assert body["integrated_number"] == "919800011223"
    tpl = body["payload"]["template"]
    assert tpl["name"] == "otp_auth_v1" and tpl["namespace"] == "ns_12345_abc"
    assert tpl["language"] == {"code": "en", "policy": "deterministic"}
    comp = tpl["to_and_components"][0]["components"]
    code = comp["body_1"]["value"]
    assert len(code) == 6 and comp["button_1"] == {"subtype": "url", "type": "text", "value": code}
    assert tpl["to_and_components"][0]["to"] == ["919876543210"]

    assert user.post("/api/auth/phone/verify", json={"code": code}).status_code == 200
    assert user.get("/api/auth/me").json()["next_step"] is None

    # Invalid WhatsApp settings are rejected cleanly
    with pytest.raises(platform_settings.SettingsError):
        platform_settings.save_settings(db.connect(), {"phone_otp_channel": "pigeon"})
    with pytest.raises(platform_settings.SettingsError):
        platform_settings.save_settings(db.connect(), {"msg91_wa_integrated_number": "123"})
