"""Two-factor authentication: one use per code, recovery codes, Google/GitHub sign-in, admins must use 2FA."""
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from agent import account, admin_cli, api, db, platform_settings, security
from tests.test_oauth import callback, fake_provider, setup_provider, start


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    clock = [1_800_000_000.0]
    monkeypatch.setattr(security, "time", type("T", (), {"time": staticmethod(lambda: clock[0])}))
    return clock


def signup(c, email="boss@x.com"):
    r = c.post("/api/auth/signup", json={"name": "X", "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return r.json()


def turn_on(c, clock):
    """Set up 2FA for the logged-in account; returns (secret, recovery codes)."""
    secret = c.post("/api/account/mfa/setup").json()["secret"]
    r = c.post("/api/account/mfa/enable", json={"code": security.totp_code(secret)})
    assert r.status_code == 200, r.text
    clock[0] += 30
    return secret, r.json()["recovery_codes"]


def login(c, email="boss@x.com"):
    r = c.post("/api/auth/login", json={"email": email, "password": "password123"})
    assert r.status_code == 200 and r.json()["mfa_required"] is True
    return r.json()["mfa_token"]


def test_same_code_cannot_be_used_twice(env):
    c = TestClient(api.app)
    signup(c)
    secret, _ = turn_on(c, env)
    c.post("/api/auth/logout")
    code = security.totp_code(secret)
    assert c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": code}).status_code == 200
    c.post("/api/auth/logout")
    # someone who watched the code being typed gets nothing from it
    r = c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": code})
    assert r.status_code == 401 and "already used" in r.json()["detail"]
    env[0] += 30
    assert c.post("/api/auth/mfa/verify",
                  json={"mfa_token": login(c), "code": security.totp_code(secret)}).status_code == 200


def test_recovery_codes_work_once_and_can_be_replaced(env):
    c = TestClient(api.app)
    signup(c)
    secret, codes = turn_on(c, env)
    assert len(codes) == 10 and len(set(codes)) == 10
    assert c.get("/api/auth/me").json()["recovery_codes_left"] == 10
    # only hashes are stored
    stored = db.user_auth_by_id(db.connect(), c.get("/api/auth/me").json()["id"])["mfa_recovery"]
    assert codes[0] not in stored

    c.post("/api/auth/logout")
    r = c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": codes[0].upper().replace("-", " ")})
    assert r.status_code == 200 and r.json()["used_recovery_code"] is True
    assert r.json()["recovery_codes_left"] == 9
    c.post("/api/auth/logout")
    assert c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": codes[0]}).status_code == 401
    assert c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": codes[1]}).status_code == 200

    # new codes need the authenticator, and the old ones stop working
    assert c.post("/api/account/mfa/recovery-codes", json={"code": codes[2]}).status_code == 400
    r = c.post("/api/account/mfa/recovery-codes", json={"code": security.totp_code(secret)})
    assert r.status_code == 200 and len(r.json()["recovery_codes"]) == 10
    fresh = r.json()["recovery_codes"]
    c.post("/api/auth/logout")
    assert c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": codes[2]}).status_code == 401
    assert c.post("/api/auth/mfa/verify", json={"mfa_token": login(c), "code": fresh[0]}).status_code == 200


def test_lost_phone_turn_off_with_a_recovery_code(env):
    c = TestClient(api.app)
    signup(c)
    _, codes = turn_on(c, env)
    r = c.post("/api/account/mfa/disable", json={"password": "password123", "code": codes[3]})
    assert r.status_code == 200 and r.json()["mfa_enabled"] is False
    row = db.user_auth_by_id(db.connect(), r.json()["id"])
    assert row["totp_secret"] is None and row["mfa_recovery"] is None


def test_a_stolen_session_cannot_switch_2fa_off_by_starting_setup_again(env):
    c = TestClient(api.app)
    signup(c)
    turn_on(c, env)
    r = c.post("/api/account/mfa/setup")
    assert r.status_code == 400 and "already on" in r.json()["detail"]
    assert c.get("/api/auth/me").json()["mfa_enabled"] is True


def test_google_sign_in_still_asks_for_the_code(env, monkeypatch):
    c0 = TestClient(api.app)
    signup(c0, "admin@x.com")  # 2-step login is for admin accounts only
    secret, _ = turn_on(c0, env)
    setup_provider("google")
    fake_provider(monkeypatch, userinfo={"email": "admin@x.com", "email_verified": True, "name": "Ravi"})
    c = TestClient(api.app)
    r = callback(c, start(c, next_path="/jobs")["state"][0])
    loc = urlparse(r.headers["location"])
    assert r.status_code == 303 and loc.path == "/login"
    assert parse_qs(loc.query) == {"mfa": ["1"], "next": ["/jobs"]}
    assert c.get("/api/auth/me").status_code == 401  # no session yet
    assert c.post("/api/auth/mfa/verify", json={"code": "000000"}).status_code == 401
    r = c.post("/api/auth/mfa/verify", json={"code": security.totp_code(secret)})  # token from the cookie
    assert r.status_code == 200 and r.json()["email"] == "admin@x.com"
    assert c.get("/api/auth/me").status_code == 200
    # a browser without the pending cookie can't finish someone else's sign-in
    assert TestClient(api.app).post("/api/auth/mfa/verify", json={"code": "123456"}).status_code == 401


def test_admin_must_turn_on_2fa_on_the_live_site(env, monkeypatch):
    monkeypatch.setattr(account, "APP_ENV", "production")
    c = TestClient(api.app)
    me = signup(c, "boss@x.com")
    assert me["role"] == "admin" and me["admin_mfa_required"] is True
    r = c.get("/api/admin/overview")
    assert r.status_code == 403 and r.headers["x-next-step"] == "setup_mfa"
    # the account pages stay open, so the admin can set it up
    turn_on(c, env)
    assert c.get("/api/auth/me").json()["admin_mfa_required"] is False
    assert c.get("/api/admin/overview").status_code == 200

    # the owner can switch the rule off (e.g. for a staging site)
    conn = db.connect()
    platform_settings.save_settings(conn, {"admin_mfa_required": False})
    assert account.admin_mfa_enforced(conn) is False
    # regular users are never asked
    u = TestClient(api.app)
    assert signup(u, "someone@y.com")["admin_mfa_required"] is False


def test_local_install_does_not_force_admin_2fa(env):
    c = TestClient(api.app)
    assert signup(c, "boss@x.com")["admin_mfa_required"] is False
    assert c.get("/api/admin/overview").status_code == 200


def test_server_command_resets_2fa_for_a_locked_out_owner(env, capsys):
    c = TestClient(api.app)
    signup(c)
    turn_on(c, env)
    assert admin_cli.main(["reset-2fa", "boss@x.com"]) == 0
    assert c.get("/api/auth/me").status_code == 401  # every session logged out
    r = c.post("/api/auth/login", json={"email": "boss@x.com", "password": "password123"})
    assert r.status_code == 200 and "mfa_required" not in r.json()
