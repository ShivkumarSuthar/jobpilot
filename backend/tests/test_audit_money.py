"""Audit fixes 2026-12 (PRODUCT-AUDIT-2026-12.md 2.1, 2.3, 2.5, 5.x): spark-expiry and pause emails respect
unsubscribe, form answers are charged up front, delete + sign up again gives no second gift, sparks can't go below 0,
lost daily bookings run again after a restart, reading the bell never deletes."""
from datetime import datetime, timedelta

import pytest

from agent import account, coins, db, followup, mailer, notify, referral, routes_apply, scheduler
from agent.llm import LLMError
from test_auth_email import env, signup  # noqa: F401 - fixtures
from test_daily_search import fake_jobs, runs_now  # noqa: F401 - fixtures


def uid(email: str) -> int:
    return db.user_by_email(db.connect(), email)["id"]


def emails_off(email: str) -> None:
    conn = db.connect()
    ctx = account.context(conn, uid(email))
    ctx.cfg.setdefault("schedule", {})["email_digest"] = False
    account.save_config(conn, ctx.user_id, ctx.cfg)


@pytest.fixture()
def outbox(monkeypatch):
    sent = []
    monkeypatch.setattr(mailer, "general_configured", lambda: True)
    monkeypatch.setattr(mailer, "send_general_email", lambda to, subject, text, **kw: sent.append((to, subject, kw)))
    return sent


# ------------------------------------------------------------------ 5.1 / 5.2 emails
def test_expiry_reminders_skip_daily_sparks_and_unsubscribed(env, outbox):
    signup("a@x.com")
    signup("b@x.com")
    conn = db.connect()
    now = datetime(2026, 12, 1, 10, 0)
    a, b = uid("a@x.com"), uid("b@x.com")
    coins.grant(conn, a, 30, "purchase", days=2, now=now)
    coins.grant(conn, a, 5, "daily", days=2, now=now)        # daily sparks: never an email
    coins.grant(conn, a, 10, "daily_bonus", days=2, now=now)
    coins.grant(conn, b, 20, "signup", days=2, now=now)
    emails_off("b@x.com")                                   # b unsubscribed
    assert scheduler.send_coin_reminders(now) == 1
    (to, subject, kw), = outbox
    assert to == "a@x.com" and subject.startswith("30 sparks") and kw["unsubscribe_user"] == a
    assert scheduler.send_coin_reminders(now) == 0           # once per lot


def test_pause_notice_skips_unsubscribed(env, outbox):
    signup("a@x.com")
    signup("b@x.com")
    conn = db.connect()
    old = (datetime.now() - timedelta(days=30)).isoformat(timespec="seconds")
    for e in ("a@x.com", "b@x.com"):
        conn.execute("UPDATE users SET last_seen_at = ?, email_verified = 1 WHERE id = ?", (old, uid(e)))
        db.save_daily_run(conn, uid(e), "2026-11-20", status="done")
    conn.commit()
    emails_off("b@x.com")
    assert scheduler.send_pause_notices() == 1
    assert [t for t, _, _ in outbox] == ["a@x.com"]


# ------------------------------------------------------------------ 5.3 form answers
class FakeAI:
    usd = 0.0

    class llm:
        class cost:
            usd = 0.0

            @staticmethod
            def summary():
                return "free"

    billing, provider, writing_model = "platform", "claude", "test"


QS = {"questions": [{"ref": r, "question": f"Tell us about project {r}", "kind": "textarea"} for r in "abc"]}


def _apply_setup(monkeypatch, n: int):
    from agent.sources import Job

    c = signup("k@x.com")
    assert c.put("/api/resume", json={"text": "Asha Rao\nReact developer, 4 years.\n- Built dashboards\n"}).status_code == 200
    conn = db.connect()
    u = uid("k@x.com")
    coins.ensure_signup(conn, u)
    conn.execute("UPDATE coin_lots SET remaining = 0 WHERE user_id = ?", (u,))
    conn.commit()
    coins.grant(conn, u, n, "admin")
    job = db.insert_job(conn, u, Job("t", "1", "Frontend Engineer", "Acme", "Pune", "https://x/1", "react"), [])
    monkeypatch.setattr(routes_apply, "make_ai", lambda ctx: FakeAI())
    monkeypatch.setattr(db, "record_usage", lambda *a, **k: None)
    return c, u, job


def test_form_answers_charged_up_front_and_unused_given_back(env, monkeypatch):
    c, u, job = _apply_setup(monkeypatch, 10)
    seen = {}

    def fake(llm, model, cfg, resume, row, details, questions):
        seen["balance_during_ai"] = coins.balance(db.connect(), u)
        return {"a": "Dashboards in React.", "b": "", "c": ""}

    monkeypatch.setattr(routes_apply, "write_form_answers", fake)
    r = c.post(f"/api/jobs/{job}/apply/ai-answers", json=QS)
    assert r.status_code == 200, r.text
    assert seen["balance_during_ai"] == 7               # all 3 taken before the AI ran
    assert r.json()["coins"] == 1 and coins.balance(db.connect(), u) == 9   # the 2 left to the user came back
    spend = db.connect().execute("SELECT delta, lots FROM coin_ledger WHERE user_id = ? AND kind = 'form_answer'",
                                 (u,)).fetchone()
    assert spend["delta"] == -1


def test_form_answers_refunded_when_the_ai_fails(env, monkeypatch):
    c, u, job = _apply_setup(monkeypatch, 10)

    def boom(*a):
        raise LLMError("AI is down")

    monkeypatch.setattr(routes_apply, "write_form_answers", boom)
    assert c.post(f"/api/jobs/{job}/apply/ai-answers", json=QS).status_code == 400
    assert coins.balance(db.connect(), u) == 10


def test_form_answers_short_of_sparks_is_402_before_the_ai(env, monkeypatch):
    c, u, job = _apply_setup(monkeypatch, 2)
    monkeypatch.setattr(routes_apply, "write_form_answers", lambda *a: pytest.fail("AI must not run"))
    assert c.post(f"/api/jobs/{job}/apply/ai-answers", json=QS).status_code == 402
    assert coins.balance(db.connect(), u) == 2


def test_form_answers_settle_the_real_token_cost(env, monkeypatch):
    c, u, job = _apply_setup(monkeypatch, 50)

    class Costly(FakeAI):
        class llm:
            class cost:
                usd = 0.05  # ~4 rupees: well over 1 spark

                @staticmethod
                def summary():
                    return "costly"

    monkeypatch.setattr(routes_apply, "make_ai", lambda ctx: Costly())
    monkeypatch.setattr(routes_apply, "write_form_answers", lambda *a: {"a": "x", "b": "y", "c": "z"})
    r = c.post(f"/api/jobs/{job}/apply/ai-answers", json=QS).json()
    need = coins.sparks_for_cost(0.05)
    assert need > 3 and r["coins"] == need and coins.balance(db.connect(), u) == 50 - need


# ------------------------------------------------------------------ 5.4 delete + sign up again
def test_delete_and_sign_up_again_gets_no_second_welcome(env):
    signup("asha.rao@gmail.com")
    conn = db.connect()
    u = uid("asha.rao@gmail.com")
    coins.ensure_signup(conn, u)
    assert coins.balance(conn, u) == 100
    conn.execute("INSERT INTO app_errors (fingerprint, source, place, kind, message, detail, first_at, last_at) "
                 "VALUES ('f1', 'api', 'p', 'E', 'm', 'failed for asha.rao@gmail.com at 50% load', 'x', 'x')")
    conn.commit()
    db.delete_user(conn, u)
    rows = conn.execute("SELECT kind, hash FROM deleted_identities").fetchall()
    assert [r["kind"] for r in rows] == ["email"] and "asha" not in rows[0]["hash"]   # nothing readable kept
    assert conn.execute("SELECT detail FROM app_errors").fetchone()["detail"] == "failed for [deleted account] at 50% load"

    signup("AshaRao+jobs@gmail.com")   # the same Gmail inbox
    u2 = uid("asharao+jobs@gmail.com")
    assert coins.ensure_signup(conn, u2) is False and coins.balance(conn, u2) == 0
    signup("someone.else@gmail.com")
    coins.ensure_signup(conn, uid("someone.else@gmail.com"))
    assert coins.balance(conn, uid("someone.else@gmail.com")) == 100


def test_invite_bonus_not_paid_for_a_deleted_identity(env):
    signup("inviter@x.com")
    signup("friend@x.com")
    conn = db.connect()
    inviter, friend = uid("inviter@x.com"), uid("friend@x.com")
    db.delete_user(conn, friend)
    signup("friend@x.com")
    friend = uid("friend@x.com")
    conn.execute("UPDATE users SET referred_by = ?, email_verified = 1 WHERE id = ?", (inviter, friend))
    conn.commit()
    assert referral.maybe_reward(conn, friend) == 0
    assert conn.execute("SELECT COUNT(*) FROM coin_lots WHERE source = 'referral'").fetchone()[0] == 0


# ------------------------------------------------------------------ 5.5 invite monthly cap
def test_invite_cap_counts_the_inviters_paid_bonuses(env):
    signup("inviter@x.com")
    conn = db.connect()
    coins.save_config(conn, {"referral_max_month": 1})
    inviter = uid("inviter@x.com")
    for e in ("f1@x.com", "f2@x.com"):
        signup(e)
        conn.execute("UPDATE users SET referred_by = ?, email_verified = 1 WHERE id = ?", (inviter, uid(e)))
        conn.commit()
        assert referral.maybe_reward(conn, uid(e)) == 50          # the friend is always paid
    paid = conn.execute("SELECT COUNT(*) FROM coin_lots WHERE user_id = ? AND source = 'referral'",
                        (inviter,)).fetchone()[0]
    assert paid == 1


# ------------------------------------------------------------------ 2.3 sparks never below 0
def test_drain_never_takes_more_than_a_lot_holds(env):
    signup("a@x.com")
    conn = db.connect()
    u = uid("a@x.com")
    lot = coins.grant(conn, u, 5, "admin")
    stale = [r for r in coins._active_lots(conn, u, datetime.now()) if r["id"] == lot]  # read before a spend
    conn.execute("UPDATE coin_lots SET remaining = 2 WHERE id = ?", (lot,))
    conn.commit()
    with pytest.raises(coins.NotEnoughCoins):
        coins._drain_lots(conn, stale, 4)
    assert conn.execute("SELECT remaining FROM coin_lots WHERE id = ?", (lot,)).fetchone()[0] == 2
    with pytest.raises(db_integrity_error()):
        conn.execute("UPDATE coin_lots SET remaining = -1 WHERE id = ?", (lot,))
    conn.rollback()


def db_integrity_error():
    from agent import pg
    return pg.IntegrityError


def test_spend_takes_the_database_lock_and_give_back_shrinks_the_spend(env):
    signup("a@x.com")
    conn = db.connect()
    u = uid("a@x.com")
    coins.ensure_signup(conn, u)
    lid = coins.spend(conn, u, "form_answer", units=3)
    assert coins.balance(conn, u) == 97
    assert coins.give_back(conn, lid, 2) == 2 and coins.balance(conn, u) == 99
    assert conn.execute("SELECT delta FROM coin_ledger WHERE id = ?", (lid,)).fetchone()[0] == -1
    coins.refund(conn, lid)
    assert coins.balance(conn, u) == 100


def test_old_database_gets_the_no_negative_rule(old_database):
    old_database("""
        CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT, name TEXT, password_hash TEXT, created_at TEXT);
        INSERT INTO users (email, name, password_hash, created_at) VALUES ('a@x.com', 'A', 'h', '2026-01-01');
        CREATE TABLE coin_lots (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            source TEXT NOT NULL, coins INTEGER NOT NULL, remaining INTEGER NOT NULL, expires_at TEXT NOT NULL,
            order_id TEXT, note TEXT, created_at TEXT NOT NULL, reminded_at TEXT);
        INSERT INTO coin_lots (user_id, source, coins, remaining, expires_at, created_at)
            VALUES (1, 'admin', 5, -3, '9999-12-31T23:59:59', '2026-01-01');
        CREATE TABLE daily_runs (user_id INTEGER PRIMARY KEY, run_date TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'queued', reason TEXT, started_at TEXT, finished_at TEXT,
            new_jobs INTEGER NOT NULL DEFAULT 0, emailed INTEGER NOT NULL DEFAULT 0, paused_notice_at TEXT);
    """)
    conn = db.connect()
    assert conn.execute("SELECT remaining FROM coin_lots").fetchone()[0] == 0
    assert conn.execute("SELECT 1 FROM pg_constraint WHERE conname = 'coin_lots_remaining_ok'").fetchone()
    assert "claimed_at" in db.columns(conn, "daily_runs")
    db.reset_ready()  # the next test builds a fresh schema


# ------------------------------------------------------------------ 2.1 lost daily bookings
def test_lost_bookings_are_claimed_once(env):
    signup("a@x.com")
    conn = db.connect()
    u = uid("a@x.com")
    day = "2026-12-24"
    assert db.claim_daily_run(conn, u, day) is True
    assert db.claim_daily_run(conn, u, day) is False                          # booked today
    assert db.claim_daily_run(conn, u, day, queued_before="2000-01-01", running_before="2000-01-01") is False
    future = "9999-01-01"
    assert db.claim_daily_run(conn, u, day, queued_before=future, running_before=future) is True   # lost: again
    conn.execute("UPDATE daily_runs SET claimed_at = '2000-01-01' WHERE user_id = ?", (u,))
    conn.commit()
    assert db.claim_daily_run(conn, u, day, queued_before="2001-01-01") is True
    assert db.claim_daily_run(conn, u, day, queued_before="2001-01-01") is False   # exactly once
    db.save_daily_run(conn, u, day, status="done", finished_at="2026-12-24T07:00:00")
    assert db.claim_daily_run(conn, u, day, queued_before=future, running_before=future) is False  # finished


def test_restart_runs_todays_lost_searches_again(env, fake_jobs, runs_now):
    signup("a@x.com")
    signup("b@x.com")
    conn = db.connect()
    a, b = uid("a@x.com"), uid("b@x.com")
    now = datetime.now(scheduler.IST).replace(hour=21)
    today = now.strftime("%Y-%m-%d")
    long_ago = (datetime.now() - timedelta(hours=2)).isoformat(timespec="seconds")
    # a was queued and b was running in the process that stopped
    db.save_daily_run(conn, a, today, status="queued")
    conn.execute("UPDATE daily_runs SET claimed_at = ? WHERE user_id = ?", (long_ago, a))
    db.save_daily_run(conn, b, today, status="running", started_at=long_ago)
    conn.commit()
    assert scheduler.tick(now) is True
    assert sorted(runs_now) == sorted([a, b])
    rows = {r["user_id"]: r["status"] for r in conn.execute("SELECT user_id, status FROM daily_runs")}
    assert rows == {a: "done", b: "done"}
    assert scheduler.tick(now) is False                          # done today: not again


def test_a_search_running_in_this_process_is_not_taken_as_lost(env, runs_now):
    signup("a@x.com")
    conn = db.connect()
    a = uid("a@x.com")
    now = datetime.now(scheduler.IST).replace(hour=21)
    db.save_daily_run(conn, a, now.strftime("%Y-%m-%d"), status="running",
                      started_at=(datetime.now() - timedelta(hours=2)).isoformat(timespec="seconds"))
    scheduler._in_flight.add(a)
    try:
        assert scheduler.tick(now) is False and runs_now == []
    finally:
        scheduler._in_flight.discard(a)


# ------------------------------------------------------------------ 2.5 the bell
def test_reading_the_bell_never_deletes(env):
    c = signup("a@x.com")
    conn = db.connect()
    u = uid("a@x.com")
    notify.push(conn, u, "daily_ready", "daily_ready", "Old one")
    conn.execute("UPDATE notifications SET created_at = ?", ((datetime.now() - timedelta(days=40)).isoformat(),))
    conn.commit()
    assert len(c.get("/api/notifications").json()["items"]) == 1
    assert scheduler.prune_notices() >= 1
    assert scheduler.prune_notices() == 0                         # once a day
    assert c.get("/api/notifications").json()["items"] == []


def test_followup_count_matches_due(env):
    from agent.sources import Job

    signup("a@x.com")
    conn = db.connect()
    u = uid("a@x.com")
    old = (datetime.now() - timedelta(days=9)).isoformat(timespec="seconds")
    for i in range(3):
        j = db.insert_job(conn, u, Job("t", str(i), "Dev", f"Co{i}", "Pune", f"https://x/{i}", "react"), [])
        conn.execute("UPDATE jobs SET status = 'applied', applied_at = ? WHERE id = ?", (old if i else None, j))
    conn.commit()
    assert followup.count_due(conn, u) == len(followup.due(conn, u)) == 2


def test_the_menu_knows_when_invites_are_off(env):
    """The account menu shows "Invite a friend" only while there is an invite link to show."""
    signup("menu@x.com")
    conn = db.connect()
    assert coins.summary(conn, uid("menu@x.com"))["invites"] is True
    assert coins.summary(conn, uid("menu@x.com"), is_admin=True)["invites"] is False
    coins.save_config(conn, {"referral_enabled": 0})
    assert coins.summary(conn, uid("menu@x.com"))["invites"] is False
