from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from agent import db, email_otp, mailer  # noqa: E402
from agent.sources import Job  # noqa: E402


@pytest.fixture()
def conn(monkeypatch):
    monkeypatch.setattr(mailer, "auth_configured", lambda: False)
    monkeypatch.setattr(email_otp, "dev_allowed", lambda: True)
    c = db.connect()
    try:
        yield c
    finally:
        c.close()


def _make_user(conn, email: str) -> int:
    existing = db.user_by_email(conn, email)
    if existing:
        conn.execute("DELETE FROM users WHERE id = ?", (existing["id"],))
        conn.commit()
    return db.create_user(conn, email, "Test User", "hash", {}, email_verified=False)


def test_email_otp_send_wrong_verify_and_cooldown(conn):
    email = "otp-unit-test@example.com"
    uid = _make_user(conn, email)
    try:
        email_otp.OUTBOX.clear()
        res = email_otp.send(conn, uid)
        assert res["ok"] is True
        assert res["channel"] == "dev"
        assert len(email_otp.OUTBOX) == 1
        code = email_otp.OUTBOX[-1][1]
        assert len(code) == 6 and code.isdigit()

        # Cooldown blocks immediate resend
        with pytest.raises(email_otp.EmailOtpError) as exc:
            email_otp.send(conn, uid)
        assert exc.value.status == 429

        # Wrong code decrements tries
        wrong = "000000" if code != "000000" else "999999"
        with pytest.raises(email_otp.EmailOtpError) as exc2:
            email_otp.verify(conn, uid, wrong)
        assert "4 tries left" in str(exc2.value)

        # Correct code verifies the account
        assert email_otp.verify(conn, uid, code) is True
        assert bool(db.user_by_id(conn, uid)["email_verified"]) is True
    finally:
        conn.execute("DELETE FROM users WHERE id = ?", (uid,))
        conn.commit()


def test_search_orders_score_then_skill_matches(conn):
    email = "sort-unit-test@example.com"
    uid = _make_user(conn, email)
    try:
        j1 = db.insert_job(conn, uid, Job(source="test", source_id="1", title="Low skills", company="A", location="Remote", url="https://ex.com/1", description="x"), ["react"])
        j2 = db.insert_job(conn, uid, Job(source="test", source_id="2", title="High skills", company="B", location="Remote", url="https://ex.com/2", description="x"), ["react", "typescript", "node", "aws"])
        j3 = db.insert_job(conn, uid, Job(source="test", source_id="3", title="AI scored", company="C", location="Remote", url="https://ex.com/3", description="x"), ["react"])
        conn.execute("UPDATE jobs SET score = 75 WHERE id = ?", (j3,))
        conn.commit()

        rows = db.search(conn, uid, limit=10)
        ids = [r["id"] for r in rows]
        assert ids == [j3, j2, j1], f"Unexpected order: {ids} vs {[j3, j2, j1]}"
    finally:
        conn.execute("DELETE FROM users WHERE id = ?", (uid,))
        conn.commit()


def test_key_without_a_sender_address_is_not_called_sent(monkeypatch):
    """A Resend key with no "from" address: every email failed, yet the user was told the code was on its way."""
    monkeypatch.setenv("RESEND_API_KEY", "re_test_123")
    mailer.reset_cache()
    c = db.connect()
    uid = _make_user(c, "otp-no-sender@example.com")
    try:
        monkeypatch.setattr(email_otp, "dev_allowed", lambda: False)
        with pytest.raises(email_otp.EmailOtpError) as exc:
            email_otp.send(c, uid)
        assert exc.value.status == 503

        monkeypatch.setattr(email_otp, "dev_allowed", lambda: True)
        assert email_otp.send(c, uid, bypass_cooldown=True)["channel"] == "dev"  # the code is in the server log

        monkeypatch.setenv("RESEND_FROM_EMAIL", "no-reply@applyalter.in")
        mailer.reset_cache()
        monkeypatch.setattr(mailer, "send_auth_email", lambda *a, **k: None)
        assert email_otp.send(c, uid, bypass_cooldown=True)["channel"] == "email"
    finally:
        c.execute("DELETE FROM users WHERE id = ?", (uid,))
        c.commit()
        c.close()
        mailer.reset_cache()
