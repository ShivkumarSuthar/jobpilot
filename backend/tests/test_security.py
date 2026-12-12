"""Client IP for rate limits, and per-IP login limiting."""
from types import SimpleNamespace

from agent import api
from tests.test_api import client, signup  # noqa: F401  (fixture)


def req(peer, xff=None):
    return SimpleNamespace(client=SimpleNamespace(host=peer), headers={"x-forwarded-for": xff} if xff else {})


def test_client_ip_trusts_forwarded_only_from_own_proxy():
    assert api._client(req("127.0.0.1")) == "127.0.0.1"
    # Behind Next.js + Caddy/nginx: the proxy appends the real visitor last.
    assert api._client(req("127.0.0.1", "203.0.113.7")) == "203.0.113.7"
    assert api._client(req("127.0.0.1", "6.6.6.6, 203.0.113.7")) == "203.0.113.7"  # spoofed first entry ignored
    assert api._client(req("10.0.0.5", "203.0.113.7")) == "203.0.113.7"  # private network proxy
    # Someone reaching the backend directly can't pick their own IP.
    assert api._client(req("8.8.8.8", "1.2.3.4")) == "8.8.8.8"
    assert api._client(req("127.0.0.1", "not-an-ip")) == "127.0.0.1"


def test_attacker_cannot_lock_out_a_user_everywhere(client, monkeypatch):  # noqa: F811
    monkeypatch.setattr(api, "_is_local", lambda host: True)  # as if behind our Next.js + Caddy/nginx
    signup(client, "victim@x.com")
    client.post("/api/auth/logout")
    attacker, victim = {"x-forwarded-for": "6.6.6.6"}, {"x-forwarded-for": "49.36.10.20"}
    for _ in range(5):
        client.post("/api/auth/login", json={"email": "victim@x.com", "password": "wrong-pass"}, headers=attacker)
    body = {"email": "victim@x.com", "password": "password123"}
    assert client.post("/api/auth/login", json=body, headers=attacker).status_code == 429
    assert client.post("/api/auth/login", json=body, headers=victim).status_code == 200  # the real user still can


def test_ip_limiter_stops_password_spraying(client):  # noqa: F811
    for i in range(30):
        client.post("/api/auth/login", json={"email": f"user{i}@x.com", "password": "wrong-pass"})
    r = client.post("/api/auth/login", json={"email": "someone@x.com", "password": "wrong-pass"})
    assert r.status_code == 429 and "network" in r.json()["detail"]


def _fresh_client(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from agent import api, db, security
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    return TestClient(api.app)


def _signup(c, email):
    return c.post("/api/auth/signup", json={"name": "X", "email": email, "password": "password123"})


def test_signups_rate_limited_per_address(tmp_path, monkeypatch):
    c = _fresh_client(tmp_path, monkeypatch)
    for i in range(5):
        assert _signup(c, f"u{i}@x.com").status_code == 200
    r = _signup(c, "u6@x.com")
    assert r.status_code == 429 and "Too many new accounts" in r.json()["detail"]


def test_failed_signups_dont_count(tmp_path, monkeypatch):
    c = _fresh_client(tmp_path, monkeypatch)
    for _ in range(8):
        assert c.post("/api/auth/signup", json={"name": "X", "email": "bad", "password": "password123"}).status_code == 400
    assert _signup(c, "ok@x.com").status_code == 200


def test_admin_email_decides_who_is_admin(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_EMAIL", "Owner@Site.com")
    c = _fresh_client(tmp_path, monkeypatch)
    assert _signup(c, "stranger@x.com").json()["role"] == "user"       # first, but not the owner
    assert _signup(c, "owner@site.com").json()["role"] == "admin"
    assert _signup(c, "third@x.com").json()["role"] == "user"


def test_without_admin_emails_nobody_is_admin(tmp_path, monkeypatch):
    """Admin is never automatic: the first account on a fresh server is a normal user."""
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    c = _fresh_client(tmp_path, monkeypatch)
    assert _signup(c, "first@x.com").json()["role"] == "user"
    assert _signup(c, "second@x.com").json()["role"] == "user"
    for _ in range(2):  # the startup migration doesn't promote "the oldest account" either
        assert c.get("/api/auth/me").json()["role"] == "user"


def test_admin_email_added_later_takes_effect_at_login(tmp_path, monkeypatch):
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    c = _fresh_client(tmp_path, monkeypatch)
    assert _signup(c, "owner@site.com").json()["role"] == "user"
    monkeypatch.setenv("ADMIN_EMAILS", "someone@else.com, Owner@Site.com")
    assert c.post("/api/auth/login", json={"email": "owner@site.com", "password": "password123"}).status_code == 200
    assert c.get("/api/auth/me").json()["role"] == "admin"


def test_admin_command_adds_and_removes(tmp_path, monkeypatch, capsys):
    from agent import admin_cli

    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    c = _fresh_client(tmp_path, monkeypatch)
    _signup(c, "me@x.com")
    assert admin_cli.main(["add", "ME@x.com"]) == 0
    assert c.get("/api/auth/me").json()["role"] == "admin"
    assert admin_cli.main(["list"]) == 0 and "admin  me@x.com" in capsys.readouterr().out
    assert admin_cli.main(["remove", "me@x.com"]) == 0
    assert c.get("/api/auth/me").json()["role"] == "user"
    assert admin_cli.main(["add", "nobody@x.com"]) == 1


def test_migration_never_promotes_a_stranger_when_admin_email_is_set(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_EMAIL", "owner@site.com")
    c = _fresh_client(tmp_path, monkeypatch)
    _signup(c, "stranger@x.com")
    for _ in range(3):  # every request reconnects (and runs the migration check)
        assert c.get("/api/auth/me").json()["role"] == "user"


def test_totp_unit_vectors_and_mfa_flow(tmp_path, monkeypatch):
    from agent import security

    # RFC 6238 SHA1 test vector: secret="12345678901234567890" (Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ), t=59 -> 94287082 (8 digits) -> 287082 (6 digits)
    rfc_secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert security.totp_code(rfc_secret, for_time=59) == "287082"
    assert security.verify_totp(rfc_secret, "287082", for_time=59)
    assert not security.verify_totp(rfc_secret, "000000", for_time=59)

    c = _fresh_client(tmp_path, monkeypatch)
    # A code works once, so each step below moves the clock to the next 30-second code.
    clock = [1_800_000_000.0]
    monkeypatch.setattr(security, "time", type("T", (), {"time": staticmethod(lambda: clock[0])}))

    def code_now():
        clock[0] += 30
        return security.totp_code(secret)

    _signup(c, "boss@x.com")
    assert c.get("/api/auth/me").json()["mfa_enabled"] is False

    setup = c.post("/api/account/mfa/setup").json()
    secret = setup["secret"]
    assert setup["otpauth_url"].startswith("otpauth://totp/")

    # Wrong code fails
    assert c.post("/api/account/mfa/enable", json={"code": "000000"}).status_code == 400
    # Valid code enables MFA
    en = c.post("/api/account/mfa/enable", json={"code": code_now()})
    assert en.status_code == 200 and en.json()["mfa_enabled"] is True

    c.post("/api/auth/logout")
    # Login now returns mfa_required instead of setting session cookie
    r_login = c.post("/api/auth/login", json={"email": "boss@x.com", "password": "password123"})
    assert r_login.status_code == 200 and r_login.json()["mfa_required"] is True
    assert c.get("/api/auth/me").status_code == 401

    mfa_token = r_login.json()["mfa_token"]
    assert c.post("/api/auth/mfa/verify", json={"mfa_token": mfa_token, "code": "000000"}).status_code == 401
    r_ver = c.post("/api/auth/mfa/verify", json={"mfa_token": mfa_token, "code": code_now()})
    assert r_ver.status_code == 200 and r_ver.json()["email"] == "boss@x.com"
    assert c.get("/api/auth/me").status_code == 200

    # Disable MFA requires valid password and code
    assert c.post("/api/account/mfa/disable", json={"password": "wrong", "code": code_now()}).status_code == 400
    dis = c.post("/api/account/mfa/disable", json={"password": "password123", "code": code_now()})
    assert dis.status_code == 200 and dis.json()["mfa_enabled"] is False
