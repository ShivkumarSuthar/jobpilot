"""Sending the recruiter mail from the user's Gmail: recipients, the message with its PDF, and the send route."""
import base64
import email

import pytest
from fastapi.testclient import TestClient

from agent import api, db, mail_send, platform_settings, security


def test_clean_recipients():
    assert mail_send.clean_recipients("HR@Acme.com, jobs@acme.com; hr@acme.com") == ["hr@acme.com", "jobs@acme.com"]
    with pytest.raises(mail_send.MailError):
        mail_send.clean_recipients("not-an-email")
    with pytest.raises(mail_send.MailError):
        mail_send.clean_recipients("")
    with pytest.raises(mail_send.MailError):
        mail_send.clean_recipients(["a@x.com", "b@x.com", "c@x.com", "d@x.com"])


def test_message_has_pdf_and_no_header_injection():
    msg = mail_send.build_message("me@gmail.com", "Asha Sharma", ["hr@acme.com"], "Application\r\nBcc: x@evil.com",
                                  "Hello", [("Asha_Resume.pdf", b"%PDF-1.4 test")])
    assert "Bcc" not in msg and msg["Subject"] == "Application Bcc: x@evil.com"
    files = [p for p in msg.iter_attachments()]
    assert [f.get_filename() for f in files] == ["Asha_Resume.pdf"] and files[0].get_content() == b"%PDF-1.4 test"
    with pytest.raises(mail_send.MailError):
        mail_send.build_message("me@gmail.com", "", ["hr@acme.com"], "", "body", [])


class _Resp:
    def __init__(self, status, data):
        self.status_code, self._data = status, data

    def json(self):
        return self._data


def test_send_route(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "m", "email": "m@x.com", "password": "password123"}).status_code == 200
    conn = db.connect()
    uid = conn.execute("SELECT id FROM users WHERE email = 'm@x.com'").fetchone()[0]
    conn.execute("INSERT INTO jobs (user_id, job_key, source, title, company, status, tailored_resume) "
                 "VALUES (?, 'k1', 'manual', 'React Developer', 'Acme', 'new', ?)",
                 (uid, '{"name": "M Test", "summary": "Frontend developer", "skills": ["React"]}'))
    conn.commit()
    job_id = conn.execute("SELECT id FROM jobs WHERE user_id = ?", (uid,)).fetchone()[0]
    monkeypatch.setattr(platform_settings, "keys", lambda _conn: {"google_client_id": "id", "google_client_secret": "s"})

    payload = {"to": ["hr@acme.com"], "subject": "Application: React Developer", "body": "Hello", "resume": "tailored"}
    assert c.post(f"/api/jobs/{job_id}/email/send", json=payload).status_code == 409  # Gmail not connected yet

    conn.execute("INSERT INTO mail_accounts (user_id, provider, email, refresh_token, connected_at) "
                 "VALUES (?, 'gmail', 'me@gmail.com', ?, 'now')", (uid, security.encrypt("refresh-1")))
    conn.commit()
    sent = {}

    def fake_post(url, **kw):
        if url == mail_send.TOKEN:
            return _Resp(200, {"access_token": "a1"})
        sent["raw"] = kw["json"]["raw"]
        return _Resp(200, {"id": "msg-1"})

    monkeypatch.setattr(mail_send.requests, "post", fake_post)
    r = c.post(f"/api/jobs/{job_id}/email/send", json=payload)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "applied" and r.json()["sent"]["from"] == "me@gmail.com"
    msg = email.message_from_bytes(base64.urlsafe_b64decode(sent["raw"]))
    assert msg["To"] == "hr@acme.com" and msg["Subject"] == "Application: React Developer"
    pdfs = [p for p in msg.walk() if p.get_content_type() == "application/pdf"]
    assert len(pdfs) == 1 and pdfs[0].get_payload(decode=True).startswith(b"%PDF")

    info = c.get(f"/api/mail/account?job_id={job_id}").json()
    assert info["account"]["email"] == "me@gmail.com" and info["sent"]["to"] == ["hr@acme.com"]
    assert info["sent_today"] == 1
    assert conn.execute("SELECT COUNT(*) FROM applications WHERE job_id = ?", (job_id,)).fetchone()[0] == 1

    def revoked(url, **kw):
        return _Resp(400, {"error": "invalid_grant"})

    monkeypatch.setattr(mail_send.requests, "post", revoked)
    assert c.post(f"/api/jobs/{job_id}/email/send", json=payload).status_code == 409  # access removed: connect again
    assert c.get("/api/mail/account").json()["account"] is None
