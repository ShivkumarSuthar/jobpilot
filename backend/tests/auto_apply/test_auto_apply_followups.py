"""Follow-ups: announced a day before, never twice, never after an answer, never when the announcement didn't arrive."""
import threading
from datetime import datetime, timedelta

import pytest
from agent import db, mail_send, mailer, notify
from agent.sources import Job
from agent.apply_ready import followups
from test_auto_apply_work import SETUP, TEXT

APPLIED = datetime(2026, 12, 14, 11, 0)  # a Monday: due Monday 21st, announced from Sunday 20th (so on Monday 9:00)


@pytest.fixture()
def gmail(monkeypatch):
    sent = []

    def send(conn, uid, job_id, to, subject, body, name, files, thread=None):
        sent.append({"job_id": job_id, "to": to, "subject": subject, "body": body, "thread": thread})
        return {"to": to}
    monkeypatch.setattr(mail_send, "send", send)
    monkeypatch.setattr(mailer, "general_configured", lambda: False)
    return sent


@pytest.fixture()
def one(login, conn, gmail):
    """An applied job whose recruiter was mailed; returns (client, item id, job id)."""
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    c.post("/api/ar/sessions", json={"max_sparks": 60})
    it = c.post("/api/ar/items", json={"title": "React Developer", "company": "Acme", "location": "Pune", "url": "https://acme.com/1", "description": TEXT}).json()["item"]
    it = c.post(f"/api/ar/items/{it['id']}/work", json={"description": TEXT}).json()["item"]
    db.set_status(conn, c.uid, it["job_id"], "applied")
    at = APPLIED.isoformat()
    conn.execute("UPDATE jobs SET applied_at = ? WHERE id = ?", (at, it["job_id"]))
    conn.execute("INSERT INTO mail_sends (user_id, job_id, from_addr, to_addr, subject, thread_id, rfc_message_id, sent_at) VALUES (?,?,?,?,?,?,?,?)",
                 (c.uid, it["job_id"], "asha@x.com", "priya@acme.com", "React Developer", "t1", "<m1>", at))
    conn.commit()
    return c, it["id"], it["job_id"]


def at(day, hour=10):
    return datetime(2026, 12, day, hour, 0)


def warned_since(conn, when):
    conn.execute("UPDATE ar_followups SET warned_at = ? WHERE warned_at IS NOT NULL", (when.isoformat(),))
    conn.commit()


def status(conn):
    return conn.execute("SELECT status FROM ar_followups").fetchone()[0]


def test_needs_a_first_mail(login, conn):
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    it = c.post("/api/ar/items", json={"title": "React Developer", "company": "Acme", "url": "https://acme.com/1", "description": TEXT}).json()["item"]
    assert c.put(f"/api/ar/items/{it['id']}/followup", json={"mode": "auto"}).status_code == 409


def test_auto_announces_waits_a_day_then_sends_in_the_same_thread(one, conn, gmail):
    c, item, jid = one
    f = c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto", "to_name": "Priya Sharma"}).json()["followup"]
    assert f["due_at"] == "2026-12-21T11:00:00" and f["body"].startswith("Hi Priya,")
    followups.tick(at(18))
    assert status(conn) == "waiting"
    followups.tick(at(20))  # Sunday
    assert status(conn) == "waiting"
    followups.tick(at(21, 9))
    assert status(conn) == "warned" and not gmail
    note = conn.execute("SELECT title, link FROM notifications WHERE user_id = ?", (c.uid,)).fetchone()
    assert "tomorrow" in note["title"] and note["link"].endswith("/auto-apply#followups")
    warned_since(conn, at(21, 9))
    followups.tick(at(21, 17))
    assert not gmail  # due, but announced less than a day ago
    followups.tick(at(22, 8))
    assert not gmail  # too early in the morning
    followups.tick(at(22, 10))
    assert len(gmail) == 1 and gmail[0]["subject"] == "Re: React Developer" and gmail[0]["thread"]["thread_id"] == "t1"
    assert db.get(conn, c.uid, jid)["followup_count"] == 1
    followups.tick(at(22, 11))
    assert len(gmail) == 1


def test_two_at_most(one, conn, gmail):
    c, item, jid = one
    c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"})
    conn.execute("UPDATE jobs SET followup_count = 2 WHERE id = ?", (jid,))
    conn.commit()
    followups.tick(at(28))
    assert status(conn) == "waiting" and not gmail
    assert c.get("/api/ar/followups").json()["followups"][0]["status"] == "done"


@pytest.mark.parametrize("how", ["button", "current app", "interview", "stop"])
def test_an_answer_stops_it(one, conn, gmail, how):
    c, item, jid = one
    fid = c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"}).json()["followup"]["id"]
    followups.tick(at(21, 9))
    warned_since(conn, at(21, 9))
    if how == "current app":
        db.set_replied(conn, c.uid, jid, True)
    elif how == "interview":
        db.set_status(conn, c.uid, jid, "interview")
    else:
        c.post(f"/api/ar/followups/{fid}", json={"action": "answered" if how == "button" else "stop"})
    followups.tick(at(22, 10))
    assert not gmail
    assert not conn.execute("SELECT 1 FROM notifications WHERE key LIKE 'ar_followup%'").fetchone()
    assert bool(db.get(conn, c.uid, jid)["replied_at"]) is (how != "stop")  # an interview is an answer too


def test_nothing_goes_out_when_the_announcement_didnt_arrive(one, conn, gmail):
    c, item, _ = one
    notify.set_off(conn, c.uid, ["followup"])  # bell muted, and no email set up
    c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"})
    for day in (21, 22, 23):
        followups.tick(at(day))
    assert status(conn) == "waiting" and not gmail


def test_email_still_in_the_queue_is_not_an_announcement(one, conn, gmail, monkeypatch):
    c, item, _ = one
    notify.set_off(conn, c.uid, ["followup"])
    monkeypatch.setattr(mailer, "general_configured", lambda: True)
    monkeypatch.setattr(mailer, "transport", lambda ch: "brevo")
    monkeypatch.setattr(mailer, "_flush_soon", lambda: None)
    c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"})
    followups.tick(at(21, 9))
    assert status(conn) == "warned"
    warned_since(conn, at(21, 9))
    followups.tick(at(22, 10))
    assert status(conn) == "waiting" and not gmail
    followups.tick(at(23, 10))  # announced again, and this time the email goes out
    conn.execute("UPDATE email_queue SET status = 'sent'")
    conn.commit()
    warned_since(conn, at(23, 10))
    followups.tick(at(24, 11))
    assert len(gmail) == 1


def test_two_workers_send_once(one, conn, gmail):
    c, item, _ = one
    c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"})
    followups.tick(at(21, 9))
    warned_since(conn, at(21, 9))
    ts = [threading.Thread(target=followups.tick, args=(at(22, 10),)) for _ in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(gmail) == 1


def test_gmail_failure_is_told_and_not_retried(one, conn, gmail, monkeypatch):
    c, item, _ = one
    calls = []

    def fail(*a, **k):
        calls.append(1)
        raise mail_send.MailError("Gmail didn't answer. Your mail wasn't sent; please try again.")
    monkeypatch.setattr(mail_send, "send", fail)
    c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"})
    followups.tick(at(21, 9))
    warned_since(conn, at(21, 9))
    for h in (10, 11, 12):
        followups.tick(at(22, h))
    assert status(conn) == "failed" and len(calls) == 1
    assert "wasn't sent" in conn.execute("SELECT title FROM notifications WHERE user_id = ?", (c.uid,)).fetchone()[0]


def test_server_died_while_sending_is_not_sent_again(one, conn, gmail):
    c, item, _ = one
    c.put(f"/api/ar/items/{item}/followup", json={"mode": "auto"})
    conn.execute("UPDATE ar_followups SET status = 'sending', updated_at = ?", ((datetime.now() - timedelta(hours=1)).isoformat(),))
    conn.commit()
    followups.tick(at(22, 10))
    assert status(conn) == "failed" and not gmail and "Sent folder" in c.get("/api/ar/followups").json()["followups"][0]["error"]


def test_ask_mode_never_sends_by_itself_and_sends_the_edited_text_once(one, conn, gmail):
    c, item, jid = one
    fid = c.put(f"/api/ar/items/{item}/followup", json={"mode": "ask"}).json()["followup"]["id"]
    for day in (21, 22, 23):
        followups.tick(at(day))
    assert status(conn) == "asked" and not gmail
    assert c.post(f"/api/ar/followups/{fid}", json={"action": "send", "body": "Hello again"}).status_code == 200
    assert [m["body"] for m in gmail] == ["Hello again"] and db.get(conn, c.uid, jid)["followup_count"] == 1


def test_another_user_cant_see_or_send_it(one, login, gmail):
    c, item, _ = one
    fid = c.put(f"/api/ar/items/{item}/followup", json={"mode": "ask"}).json()["followup"]["id"]
    b = login("ravi@x.com")
    assert b.get("/api/ar/followups").json()["followups"] == []
    assert b.post(f"/api/ar/followups/{fid}", json={"action": "send"}).status_code == 404 and not gmail
