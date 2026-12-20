"""Daily coins: Monday to Friday only (India time), once a day, a bonus after a 5-weekday streak."""
from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient

from agent import api, coins, db, security

MON = date(2026, 12, 7)  # a Monday
TUE, WED, THU, FRI, SAT, SUN = (date(2026, 12, d) for d in range(8, 14))
NEXT_MON = date(2026, 12, 14)


@pytest.fixture()
def uid(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "U", "email": "daily@x.com", "password": "password123"}).status_code == 200
    return db.connect().execute("SELECT id FROM users WHERE email = 'daily@x.com'").fetchone()["id"]


def claim(conn, uid, day):
    return coins.claim_daily(conn, uid, today=day, now=datetime.combine(day, datetime.min.time()).replace(hour=10))


def test_weekdays_only_once_a_day(uid):
    conn = db.connect()
    at_mon = datetime.combine(MON, datetime.min.time()).replace(hour=11)  # the daily lot expires a week later: read the balance on that day, not today
    start = coins.balance(conn, uid, now=at_mon)
    r = claim(conn, uid, MON)
    assert (r["coins"], r["bonus"], r["streak"]) == (5, 0, 1)
    assert coins.balance(conn, uid, now=at_mon) == start + 5
    with pytest.raises(coins.DailyError, match="already"):
        claim(conn, uid, MON)
    for weekend in (SAT, SUN):
        with pytest.raises(coins.DailyError, match="Monday to Friday"):
            claim(conn, uid, weekend)
        s = coins.daily_status(conn, uid, today=weekend)
        assert s["weekend"] and not s["available"] and s["next_claim"] == NEXT_MON.isoformat()
    lot = conn.execute("SELECT source, expires_at FROM coin_lots WHERE user_id = ? AND source = 'daily'", (uid,)).fetchone()
    assert lot["expires_at"].startswith("2026-12-14")  # valid 7 days


def test_five_weekdays_in_a_row_give_the_bonus_and_weekend_keeps_the_streak(uid):
    conn = db.connect()
    for d in (MON, TUE, WED, THU):
        assert claim(conn, uid, d)["bonus"] == 0
    r = claim(conn, uid, FRI)
    assert (r["streak"], r["bonus"]) == (5, 10)
    assert r["daily"]["streak_progress"] == 5 and r["daily"]["claimed_today"]
    hist = [h["kind"] for h in coins.history(conn, uid)]
    assert "daily_bonus" in hist

    # The weekend doesn't break the streak: Monday continues it, and the next bonus comes 5 claims later.
    assert coins.daily_status(conn, uid, today=SAT)["streak"] == 5
    r = claim(conn, uid, NEXT_MON)
    assert (r["streak"], r["bonus"], r["daily"]["streak_progress"]) == (6, 0, 1)


def test_a_missed_weekday_restarts_the_streak(uid):
    conn = db.connect()
    claim(conn, uid, MON)
    claim(conn, uid, TUE)
    assert coins.daily_status(conn, uid, today=THU)["streak"] == 0  # Wednesday missed
    assert claim(conn, uid, THU)["streak"] == 1


def test_admin_settings_and_api(uid, monkeypatch):
    conn = db.connect()
    cfg = coins.save_config(conn, {"daily_coins": 3, "streak_bonus": 0})
    assert (cfg["daily_coins"], cfg["streak_bonus"], cfg["streak_days"]) == (3, 0, 5)
    with pytest.raises(coins.CoinError):
        coins.save_config(conn, {"streak_days": 1})
    coins.save_config(conn, {"daily_enabled": 0})
    with pytest.raises(coins.DailyError, match="switched off"):
        claim(conn, uid, MON)
    assert coins.daily_status(conn, uid, today=MON)["available"] is False
    coins.save_config(conn, {"daily_enabled": 1, "daily_coins": 5, "streak_bonus": 10})

    c = TestClient(api.app)
    assert c.post("/api/auth/login", json={"email": "daily@x.com", "password": "password123"}).status_code == 200
    monkeypatch.setattr(coins, "india_today", lambda now=None: WED)
    r = c.post("/api/coins/daily")
    assert r.status_code == 200, r.text
    assert r.json()["coins"] == 5
    assert c.post("/api/coins/daily").status_code == 400
    assert c.get("/api/billing").json()["coins"]["daily"]["claimed_today"] is True


def test_daily_sparks_are_for_users_not_admins(tmp_path, monkeypatch):
    """Admins don't see or collect daily sparks: they give their own account sparks from Admin -> Users."""
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(coins, "india_today", lambda now=None: WED)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "A", "email": "admin@x.com", "password": "password123"}).status_code == 200
    assert c.get("/api/billing").json()["coins"]["daily"] is None
    r = c.post("/api/coins/daily")
    assert r.status_code == 400 and "for users" in r.json()["detail"]
