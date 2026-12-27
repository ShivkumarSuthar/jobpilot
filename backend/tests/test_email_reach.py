"""When the code can't reach the person: wrong address, a bounce, or our own email failing."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

import pytest
from fastapi.testclient import TestClient

from agent import api, db, email_check, email_otp, mailer

SECRET = "whsec_" + base64.b64encode(b"a-test-signing-key").decode()
PASSWORD = "password123"


@pytest.fixture()
def resend(monkeypatch):
    """Resend is set up; `answer` is what it says to the next email. Sent at once instead of on a thread."""
    monkeypatch.setenv("RESEND_API_KEY", "re_test_123")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "no-reply@applyalter.in")
    monkeypatch.setenv("RESEND_WEBHOOK_SECRET", SECRET)
    mailer.reset_cache()
    state = {"err": None, "n": 0, "codes": []}

    def deliver(msg, key):
        state["codes"].append(str(msg["Subject"])[:6])
        state["n"] += 1
        return (state["err"], None if state["err"] else f"id-{state['n']}", False)

    monkeypatch.setattr(mailer, "_deliver_resend", deliver)
    real = mailer.send_auth_email
    monkeypatch.setattr(mailer, "send_auth_email", lambda *a, **k: real(*a, **{**k, "wait": True}))
    yield state
    mailer.reset_cache()


@pytest.fixture()
def client():
    return TestClient(api.app)


def _signup(client, email, **extra):
    return client.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "terms": True, **extra})


def _event(client, kind, email_id, secret=SECRET, stamp=None, **data):
    body = json.dumps({"type": kind, "data": {"email_id": email_id, **data}}).encode()
    stamp = str(int(stamp or time.time()))
    key = base64.b64decode(secret.removeprefix("whsec_"))
    sig = base64.b64encode(hmac.new(key, f"msg_1.{stamp}.".encode() + body, hashlib.sha256).digest()).decode()
    return client.post("/api/email/resend-webhook", content=body,
                       headers={"svix-id": "msg_1", "svix-timestamp": stamp, "svix-signature": f"v2,xx v1,{sig}"})


def _state(client):
    return client.get("/api/auth/email-otp/status").json()["state"]


@pytest.mark.parametrize("typed,meant", [
    ("asha@gmial.com", "asha@gmail.com"), ("asha@gmail.con", "asha@gmail.com"), ("asha@gmal.com", "asha@gmail.com"),
    ("asha@gmail.in", "asha@gmail.com"), ("a@yaho.com", "a@yahoo.com"), ("a@hotmial.com", "a@hotmail.com"),
    ("a@gmail.com", None), ("a@ymail.com", None), ("a@mail.com", None), ("a@infosys.com", None), ("a@yahoo.co.uk", None)])
def test_suggestion(typed, meant):
    assert email_check.suggestion(typed) == meant


def test_only_a_definite_no_from_dns_counts(monkeypatch):
    monkeypatch.setattr(email_check, "_lookup", lambda d: d == "dead.in")
    assert email_check.cannot_receive("a@dead.in") and not email_check.cannot_receive("a@fine.in")

    def broken(d):
        raise TimeoutError

    monkeypatch.setattr(email_check, "_lookup", broken)
    assert not email_check.cannot_receive("a@slow.in")
    assert "slow.in" not in email_check._cache  # asked again next time


def test_signup_stops_a_dead_domain_and_asks_about_a_slip(client, resend, monkeypatch):
    monkeypatch.setattr(email_check, "_lookup", lambda d: d in ("dead.in", "gmial.con"))
    r = _signup(client, "asha@dead.in")
    assert r.status_code == 400 and "can't receive mail" in r.json()["detail"]
    r = _signup(client, "asha@gmial.com", email_sure=False)
    assert r.status_code == 400 and r.json()["detail"] == "Did you mean asha@gmail.com?"
    assert not resend["codes"] and db.count_users(db.connect()) == 0
    assert _signup(client, "asha@gmial.com", email_sure=True).status_code == 200


def test_older_form_is_never_stuck_on_a_question(client, resend):
    assert _signup(client, "asha@gmial.com").status_code == 200


def test_made_up_addresses_are_fine_without_email_set_up(client, monkeypatch):
    monkeypatch.setattr(email_check, "_lookup", lambda d: True)
    assert _signup(client, "someone@nowhere.test").status_code == 200


def test_change_email_keeps_the_account_and_kills_the_old_code(client, resend):
    uid = _signup(client, "ravi.kumar@wrong.in").json()["id"]
    old_code = resend["codes"][-1]
    r = client.post("/api/auth/email-otp/change", json={"email": "Asha@Right.in", "email_sure": False})
    assert r.status_code == 200 and r.json()["email"] == "asha@right.in"
    conn = db.connect()
    user = db.user_by_id(conn, uid)
    assert (user["email"], user["name"]) == ("asha@right.in", "Asha") and db.count_users(conn) == 1
    new_code = resend["codes"][-1]
    if old_code != new_code:
        assert client.post("/api/auth/email-otp/verify", json={"code": old_code}).status_code == 400
    assert client.post("/api/auth/email-otp/verify", json={"code": new_code}).status_code == 200
    r = client.post("/api/auth/email-otp/change", json={"email": "other@right.in"})
    assert r.status_code == 400 and "already confirmed" in r.json()["detail"]


def test_change_email_refuses_a_taken_address_and_a_dead_link_stays_dead(client, resend):
    _signup(TestClient(api.app), "taken@x.in")
    uid = _signup(client, "mine@x.in").json()["id"]
    r = client.post("/api/auth/email-otp/change", json={"email": "taken@x.in"})
    assert r.status_code == 400 and "already exists" in r.json()["detail"]
    client.post("/api/auth/forgot", json={"email": "mine@x.in"})
    conn = db.connect()
    links = lambda: conn.execute("SELECT COUNT(*) FROM auth_tokens WHERE user_id = ?", (uid,)).fetchone()[0]  # noqa: E731
    assert links() == 1
    assert client.post("/api/auth/email-otp/change", json={"email": "new@x.in"}).status_code == 200
    assert links() == 0  # whoever has the wrong mailbox can't reset this account's password


def test_change_email_needs_a_login(client):
    assert client.post("/api/auth/email-otp/change", json={"email": "a@x.in"}).status_code == 401
    assert client.get("/api/auth/email-otp/status").status_code == 401


def test_our_failure_shows_and_rings_the_admin_bell_until_mail_works(client, resend, monkeypatch):
    conn = db.connect()
    admin = db.create_user(conn, "admin@x.com", "Admin", "hash", {}, role="admin", email_verified=True)
    bell = lambda: [r["body"] for r in conn.execute(  # noqa: E731
        "SELECT body FROM notifications WHERE user_id = ? AND kind = 'admin_email'", (admin,))]
    resend["err"] = "Resend API (401): API key is invalid"
    assert _signup(client, "asha@x.in").status_code == 200
    assert _state(client) == "failed"
    assert len(bell()) == 1 and "401" in bell()[0]
    resend["err"] = None
    conn.execute("UPDATE email_otps SET created_at = '2026-01-01T00:00:00'")
    conn.commit()
    assert client.post("/api/auth/email-otp/send").status_code == 200
    assert _state(client) == "sent" and bell() == []


def test_opening_the_popup_sends_a_code_only_when_none_works(client, resend):
    conn = db.connect()

    def opened():
        before = resend["n"]
        r = client.post("/api/auth/email-otp/send", json={"keep": True})
        return r.status_code, resend["n"] - before

    def age(minutes):
        conn.execute("UPDATE email_otps SET created_at = ?, expires_at = ?",
                     (email_otp._ago(minutes=minutes), email_otp._ago(minutes=minutes - email_otp.CODE_MINUTES)))
        conn.commit()

    _signup(client, "asha@x.in")
    assert opened() == (200, 0)  # the sign-up code still works
    assert client.post("/api/auth/email-otp/verify", json={"code": "000000"}).status_code == 400
    age(9)
    assert opened() == (200, 1)  # one minute left is too little
    age(60)
    assert opened() == (200, 1) and opened() == (200, 0)
    _event(client, "email.bounced", f"id-{resend['n']}", bounce={"type": "Permanent"})
    assert opened() == (200, 0) and _state(client) == "bounced"  # it would only come back again
    age(1)
    assert client.post("/api/auth/email-otp/send").status_code == 200  # pressing the button always sends
    assert client.post("/api/auth/email-otp/verify", json={"code": resend["codes"][-1]}).status_code == 200


def test_bounce_reaches_the_code_screen(client, resend):
    _signup(client, "asha@x.in")
    assert _state(client) == "sent"
    assert _event(client, "email.delivery_delayed", "id-1").json() == {"ok": True, "known": True}
    assert _state(client) == "sent"
    _event(client, "email.bounced", "id-1", bounce={"type": "Transient"})
    assert _state(client) == "sent"  # a full mailbox is not a wrong address
    _event(client, "email.bounced", "id-1", bounce={"type": "Permanent"})
    assert _state(client) == "bounced"
    _event(client, "email.delivered", "id-1")  # events come in any order
    assert _state(client) == "bounced"
    client.post("/api/auth/email-otp/change", json={"email": "asha@y.in"})
    assert _state(client) == "sent"
    _event(client, "email.delivered", "id-2")
    assert _state(client) == "delivered"


def test_webhook_refuses_what_resend_did_not_sign(client, resend, monkeypatch):
    monkeypatch.setattr(mailer.time, "sleep", lambda s: None)
    other = "whsec_" + base64.b64encode(b"someone-else").decode()
    assert _event(client, "email.bounced", "id-1", secret=other).status_code == 400
    assert _event(client, "email.bounced", "id-1", stamp=time.time() - 3600).status_code == 400
    assert client.post("/api/email/resend-webhook", content=b"{}").status_code == 400
    assert _event(client, "email.bounced", "not-ours").json() == {"ok": True, "known": False}
    monkeypatch.setenv("RESEND_WEBHOOK_SECRET", "")
    assert _event(client, "email.bounced", "id-1").status_code == 400


def test_signature_matches_the_published_example(monkeypatch):
    """Svix's own test values (docs.svix.com, "verifying payloads manually")."""
    monkeypatch.setattr(mailer.time, "time", lambda: 1731705121)
    headers = {"svix-id": "msg_loFOjxBNrRLzqYUf", "svix-timestamp": "1731705121",
               "svix-signature": "v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0="}
    mailer._check_signature(b'{"event_type":"ping","data":{"success":true}}', headers, "whsec_plJ3nmyCDGBKInavdOK15jsl")
