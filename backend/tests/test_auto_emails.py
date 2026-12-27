"""Emails the admin sets up (agent/auto_emails.py): who gets them, how often, permission, and the answers. No real
email is sent."""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import account, api, auto_emails, db, mailer, security

NOON = datetime.now().replace(hour=12, minute=0, second=0, microsecond=0)
RULE = {"name": "Resume", "conditions": [{"key": "no_resume"}], "after_days": 1, "new_only": False,
        "subject": "{name}, add your resume", "body": "Hi {name}, your resume is missing.",
        "button_label": "Add it", "button_path": "/score", "reasons": []}


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    mailer.reset_cache()
    mailer.OUTBOX.clear()
    api.LIMITER.fails.clear()
    auto_emails._last_check.clear()


@pytest.fixture()
def conn(env):
    c = db.connect()
    yield c
    c.close()


@pytest.fixture()
def admin(conn):
    return login(conn, account.oauth_login(conn, "boss@x.com", "Boss")[0])


def login(conn, uid):
    c = TestClient(api.app)
    c.cookies.set("session", security.create_token(uid, db.user_by_id(conn, uid)["session_epoch"]))
    return c


def person(conn, email, days=3, agree=True):
    uid = account.oauth_login(conn, email, email.split("@")[0].title())[0]
    old = (NOON - timedelta(days=days)).isoformat(timespec="seconds")
    conn.execute("UPDATE users SET created_at = ?, last_seen_at = ? WHERE id = ?", (old, old, uid))
    conn.commit()
    if agree is not None:
        auto_emails.set_consent(conn, uid, agree, "prompt")
    mailer.OUTBOX.clear()
    return uid


def make(admin, on=True, **over):
    r = admin.post("/api/admin/auto-emails", json={**RULE, **over})
    assert r.status_code == 200, r.text
    if on:
        assert admin.post(f"/api/admin/auto-emails/{r.json()['id']}/switch", json={"on": True}).status_code == 200
    return r.json()["id"]


def run(at=NOON):
    mailer.OUTBOX.clear()
    auto_emails.run_due(at, force=True)
    return [m["To"] for m in mailer.OUTBOX if m.kind == "auto"]


def test_only_people_who_agreed_get_it_and_only_once(conn, admin):
    person(conn, "yes@x.com")
    person(conn, "no@x.com", agree=False)
    person(conn, "never-asked@x.com", agree=None)
    unproven = person(conn, "unproven@x.com")
    conn.execute("UPDATE users SET email_verified = 0 WHERE id = ?", (unproven,))
    person(conn, "too-new@x.com", days=0)
    conn.commit()
    make(admin)
    assert run() == ["yes@x.com"]
    msg = mailer.OUTBOX[-1]
    assert msg["Subject"] == "Yes, add your resume" and "/score" in msg.html and "k=tips" in msg["List-Unsubscribe"]
    assert run() == []
    assert run(NOON + timedelta(days=30)) == ["too-new@x.com"]
    assert run(NOON + timedelta(days=31)) == []


def test_it_stops_once_the_step_is_done_and_the_admin_sees_it(conn, admin):
    uid = person(conn, "a1@x.com")
    rid = make(admin)
    assert run() == ["a1@x.com"]
    account.save_resume(conn, uid, "cv.txt", "React developer")
    late = person(conn, "b1@x.com")
    account.save_resume(conn, late, "cv.txt", "React developer")
    assert run() == []
    rule = next(r for r in admin.get("/api/admin/auto-emails").json()["rules"] if r["id"] == rid)
    assert (rule["sent"], rule["moved_on"]) == (1, 1)


def test_switched_off_night_and_the_weekly_limit(conn, admin):
    person(conn, "a1@x.com")
    make(admin, on=False)
    assert run() == []
    for n in range(4):
        make(admin, name=f"r{n}")
    assert run(NOON.replace(hour=23)) == [] and run(NOON.replace(hour=6)) == []
    sent = [len(run(NOON + timedelta(days=d, minutes=1))) for d in range(6)]
    assert sent[0] == 1 and sum(sent) == auto_emails.WEEK_MAX  # one a day, two a week, whatever the rules say


def test_new_only_leaves_older_accounts_alone(conn, admin):
    person(conn, "old@x.com")
    make(admin, new_only=True)
    assert run() == []


def test_conditions_with_numbers_are_combined(conn, admin):
    person(conn, "away@x.com", days=12)
    person(conn, "recent@x.com", days=5)
    make(admin, conditions=[{"key": "away", "value": 10}, {"key": "not_paid"}])
    assert run() == ["away@x.com"]


@pytest.mark.parametrize("bad", [
    {"conditions": [{"key": "nope"}]}, {"conditions": []}, {"conditions": [{"key": "away"}]},
    {"body": "Hi {password}, hello"}, {"button_path": "https://evil.com"}, {"button_path": "//evil.com"},
    {"button_label": ""}])
def test_wrong_rules_are_refused(conn, admin, bad):
    assert admin.post("/api/admin/auto-emails", json={**RULE, **bad}).status_code in (400, 422)


def test_users_cannot_reach_the_admin_side(conn):
    c = login(conn, person(conn, "u@x.com"))
    assert c.get("/api/admin/auto-emails").status_code == 403 and c.get("/api/admin/stuck-users").status_code == 403


def test_answers_are_recorded_as_they_were_in_the_email(conn, admin):
    uid = person(conn, "a1@x.com")
    rid = make(admin, reasons=["Got a job", "Too costly"])
    run()
    assert "/email-reply?" in mailer.OUTBOX[-1].html
    admin.put(f"/api/admin/auto-emails/{rid}", json={**RULE, "reasons": ["Something new"]})
    c, q = TestClient(api.app), f"u={uid}&r={rid}&t={auto_emails.reply_token(uid, rid)}"
    assert c.get(f"/api/email/reply?{q}").json() == {"reasons": ["Got a job", "Too costly"], "answered": None}
    assert c.post(f"/api/email/reply?{q}", json={"choice": 1, "note": "sorry"}).status_code == 200
    assert c.post(f"/api/email/reply?{q}", json={"choice": 5}).status_code == 400
    assert c.post(f"/api/email/reply?u={uid}&r={rid}&t=wrong", json={"choice": 0}).status_code == 400
    rule = next(r for r in admin.get("/api/admin/auto-emails").json()["rules"] if r["id"] == rid)
    assert rule["answers"] == [["Too costly", 1]] and rule["notes"][0]["note"] == "sorry"


def test_signup_checkbox_prompt_and_unsubscribe(conn):
    c = TestClient(api.app)
    me = c.post("/api/auth/signup", json={"name": "N", "email": "n@x.com", "password": "password123", "tips": True}).json()
    assert me["tips_emails"] is True and me["tips_text"]
    row = conn.execute("SELECT * FROM email_consents WHERE user_id = ?", (me["id"],)).fetchone()
    assert row["source"] == "signup" and row["wording"] == me["tips_text"]
    q = f"u={me['id']}&t={security.unsubscribe_token(me['id'])}"
    assert c.post(f"/api/email/unsubscribe?{q}&k=tips").json()["subscribed"] is False
    assert auto_emails.consent(conn, me["id"]) is False
    assert c.get(f"/api/email/unsubscribe?{q}").json()["subscribed"] is True  # daily jobs stay on
    assert c.post("/api/auth/email-consent", json={"yes": True}).json() == {"yes": True}
    c.post(f"/api/email/unsubscribe?{q}")  # the general link stops both
    assert auto_emails.consent(conn, me["id"]) is False
    other = TestClient(api.app).post("/api/auth/signup", json={"name": "O", "email": "o@x.com", "password": "password123"})
    assert other.json()["tips_emails"] is None  # the extension's form has no checkbox: asked later


def test_email_question_waits_for_the_next_day(conn):
    c = TestClient(api.app)
    me = c.post("/api/auth/signup", json={"name": "N", "email": "n@x.com", "password": "password123"}).json()
    assert me["tips_ask"] is False
    conn.execute("UPDATE users SET created_at = ? WHERE id = ?", ("2026-01-01T23:50:00", me["id"]))
    conn.commit()
    assert c.get("/api/auth/me").json()["tips_ask"] is True


def test_stuck_list_and_starters(conn, admin):
    person(conn, "a1@x.com")
    done = person(conn, "b1@x.com")
    account.save_resume(conn, done, "cv.txt", "React developer")
    r = admin.get("/api/admin/stuck-users?stage=resume").json()
    assert [u["email"] for u in r["users"]] == ["a1@x.com"]
    assert {s["key"]: s["count"] for s in r["stages"]}["role"] == 1
    rules = admin.get("/api/admin/auto-emails").json()["rules"]
    assert len(rules) == len(auto_emails.STARTERS) and not any(x["enabled"] for x in rules)
    admin.delete(f"/api/admin/auto-emails/{rules[0]['id']}")
    assert len(admin.get("/api/admin/auto-emails").json()["rules"]) == len(rules) - 1  # deleted stays deleted


def test_preview_counts_and_sends_nothing(conn, admin):
    person(conn, "a1@x.com")
    person(conn, "b1@x.com", agree=False)
    mailer.OUTBOX.clear()
    p = admin.post("/api/admin/auto-emails/preview", json=RULE).json()
    assert (p["fits"], p["can_email"]) == (2, 1) and "Asha" in p["html"] and not mailer.OUTBOX
    assert admin.post("/api/admin/auto-emails/test", json=RULE).json()["to"] == "boss@x.com"
