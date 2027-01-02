"""Follow-ups on LinkedIn (agent/outreach.py): who was asked, when to look again, the bell and the daily email."""
from datetime import date, datetime

import pytest

from agent import api, db, notify, outreach, platform_settings, scheduler
from agent.sources import Job
from tests.test_followup import client  # noqa: F401

U = "https://www.linkedin.com/in/"
MON, FRI = "2026-12-28T10:00:00", "2026-12-25T10:00:00"


def job(conn, uid, sid="1", title="UI Developer"):
    return db.insert_job(conn, uid, Job("t", sid, title, "Acme", "Pune", "u" + sid, "react"), [])


def send(c, jid, *names, **x):
    r = c.post("/api/outreach", json={"job_id": jid, "people": [{"url": U + n, "name": n.title(), **x} for n in names]})
    assert r.status_code == 200, r.text
    return r.json()


def back(conn, when, url=None):
    conn.execute("UPDATE outreach SET sent_at = ?, status_at = ?" + (" WHERE url = ?" if url else ""), (when, when) + ((url,) if url else ()))
    conn.commit()


def person(data, name):
    return next(p for j in data["jobs"] for p in j["people"] if p["name"] == name)


def test_reminder_days():
    assert outreach.workday(date(2026, 12, 26)) == outreach.workday(date(2026, 12, 27)) == date(2026, 12, 28)
    row = {"status": "sent", "status_at": FRI, "checked_at": None}
    assert outreach.points(row) == [date(2026, 12, 28), date(2026, 12, 29), date(2027, 1, 4)], "Friday's request: Monday"
    due = lambda d, **x: outreach.due({**row, **x}, d)  # noqa: E731
    assert [due(date(2026, 12, n)) for n in (25, 26, 27, 28)] == [False, False, False, True]
    seen = {"checked_at": "2026-12-28T09:00:00"}
    assert [due(date(2026, 12, 28), **seen), due(date(2026, 12, 29), **seen)] == [False, True]
    assert not due(date(2027, 3, 1), checked_at="2027-01-05T09:00:00"), "no reminders after the third"
    assert not due(date(2026, 12, 28), status="closed")


def test_from_request_to_answer(client):  # noqa: F811
    conn = api.db.connect()
    uid = conn.execute("SELECT id FROM users").fetchone()[0]
    a, b = job(conn, uid), job(conn, uid, "2", "React Developer")
    send(client, a, "pooja", "neha", with_note=True)
    d = send(client, b, "neha", "amit")
    assert [len(j["people"]) for j in d["jobs"]] in ([2, 1], [1, 2]), "somebody asked for two jobs is listed once"
    assert d["due"] == 0 and d["next"]
    back(conn, MON)
    now = datetime(2026, 12, 29, 9)
    assert outreach.overview(conn, uid, now)["due"] == 3
    # the check: Pooja accepted, Neha asked something, everybody was looked at
    r = client.post("/api/outreach/status", json={"items": [{"url": U + "pooja", "status": "accepted"},
                    {"url": U + "neha", "status": "replied", "asked": "notice"}], "checked": [U + n for n in ("pooja", "neha", "amit")]}).json()
    assert (person(r, "Pooja")["status"], person(r, "Neha")["asked"], person(r, "Amit")["status"]) == ("accepted", "notice", "sent")
    assert r["due"] == 2 and not person(r, "Amit")["due"]
    assert conn.execute("SELECT COUNT(*) FROM outreach WHERE url = ? AND status = 'replied'", (U + "neha",)).fetchone()[0] == 2
    st = lambda **x: client.post("/api/outreach/status", json={"items": [x]}).json()  # noqa: E731
    st(url=U + "pooja", status="messaged")
    r = st(url=U + "pooja", status="accepted")
    assert person(r, "Pooja")["status"] == "messaged", "accepted seen again is no news"
    # one nudge after our message, and no second
    back(conn, "2026-12-01T10:00:00", U + "pooja")
    assert person(client.get("/api/outreach").json(), "Pooja")["nudge"] is True
    r = st(url=U + "pooja", status="messaged", nudge=True)
    back(conn, "2026-12-01T10:00:00", U + "pooja")
    assert person(client.get("/api/outreach").json(), "Pooja")["nudge"] is False
    # accepted after ten days still counts; the request sent again changes nothing
    send(client, b, "amit")
    back(conn, "2026-12-01T10:00:00", U + "amit")
    r = st(url=U + "amit", status="accepted")
    assert person(r, "Amit")["needs"] is True and person(r, "Amit")["waited"] > 5
    assert person(r, "Pooja")["messaged"] is True and person(r, "Amit")["messaged"] is False
    r = st(url=U + "amit", status="sent", wrong=True)
    assert person(r, "Amit")["status"] == "sent", "it was somebody else with that name"
    r = client.post("/api/outreach/remove", json={"url": U + "neha"}).json()
    assert "Neha" not in [p["name"] for j in r["jobs"] for p in j["people"]]


def test_wrong_input_and_other_people(client):  # noqa: F811
    conn = api.db.connect()
    uid = conn.execute("SELECT id FROM users").fetchone()[0]
    j = job(conn, uid)
    assert client.post("/api/outreach", json={"job_id": j + 99, "people": [{"url": U + "x", "name": "X"}]}).status_code == 404
    assert client.post("/api/outreach", json={"job_id": j, "people": [{"url": "https://evil.com/in/x", "name": "X"}]}).status_code == 422
    send(client, j, "pooja")
    other = db.create_user(conn, "b@x.com", "B", "x", {})
    assert outreach.overview(conn, other)["jobs"] == []


def test_bell_email_and_switch(client, monkeypatch):  # noqa: F811
    conn = api.db.connect()
    uid = conn.execute("SELECT id FROM users").fetchone()[0]
    send(client, job(conn, uid), "pooja", "neha")
    keys = lambda: [i["title"] for i in notify.listing(conn, uid, False)["items"]]  # noqa: E731
    assert "2 people to follow up with" not in keys()
    back(conn, "2026-12-01T10:00:00")
    assert "2 people to follow up with" in keys()
    sent = []
    monkeypatch.setattr(scheduler.mailer, "general_configured", lambda: True)
    monkeypatch.setattr(scheduler.mailer, "send_general_email", lambda to, subject, body, **k: sent.append((subject, body, k)))
    ctx = type("C", (), {"cfg": {"schedule": {"email_digest": True}}, "email_verified": True, "user_id": uid})()
    scheduler._digest(conn, ctx, "2999-01-01")
    subject, body, k = sent[0]
    assert subject == "2 people to follow up with today" and "Neha" in body and "Pooja" in body
    assert k["button"][1].endswith("/tracker?followup=1")
    platform_settings.save_settings(conn, {"linkedin_tools": False})
    assert "2 people to follow up with" not in keys()
    assert client.get("/api/outreach").json() == {"on": False, "due": 0, "next": None, "jobs": []}
    assert client.post("/api/outreach", json={"job_id": 1, "people": [{"url": U + "x", "name": "X"}]}).status_code == 503
    assert client.get("/api/auth/me").json()["linkedin_tools"] is False


@pytest.mark.parametrize("said", ["", "What is your notice period?"])
def test_ai_answer(client, monkeypatch, said):  # noqa: F811
    seen = {}
    monkeypatch.setattr(api, "write_linkedin_answer", lambda llm, m, cfg, resume, row, name, s, draft: seen.update(said=s, name=name) or "Hi Neha.")
    monkeypatch.setattr(api, "_create_doc", lambda conn, uid, jid, kind, write: (write(type("A", (), {"llm": 0, "writing_model": ""}),
                        type("C", (), {"cfg": {}, "resume": ""}), None), {"kind": kind}))
    r = client.post("/api/jobs/1/linkedin-answer", json={"name": "Neha", "said": said, "draft": "Hi"}).json()
    assert r["message"] == "Hi Neha." and seen["said"] == said and r["kind"] == "linkedin_note"
