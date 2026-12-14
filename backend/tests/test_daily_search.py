"""Daily job search set-up: each user's own hour, searches spread over the hour before it, and the in-app list."""
from collections import Counter
from datetime import datetime, timedelta, timezone

import pytest

from agent import account, db, pipeline, scheduler
from agent.sources import Job, Query
from test_auth_email import env, signup  # noqa: F401 - fixtures


@pytest.fixture()
def runs_now(monkeypatch):
    calls = []

    class Now:
        def submit(self, fn, *a):
            calls.append(a[0])
            fn(*a)
    monkeypatch.setattr(scheduler, "_executor", lambda size: Now())
    monkeypatch.setattr(scheduler, "_sweep_catalog", lambda: None)
    return calls


@pytest.fixture()
def fake_jobs(monkeypatch):
    recent = datetime.now(timezone.utc).isoformat()
    jobs = [Job("t", "1", "React Developer", "Acme", "Pune", "u", "react javascript typescript", posted=recent)]
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:react", "t", lambda: jobs)], []))


def uid(email):
    return db.user_by_email(db.connect(), email)["id"]


def test_user_picks_their_hour_and_it_is_checked(env):
    c = signup("u@x.com")
    st = c.get("/api/daily").json()
    assert st["hour"] == st["default_hour"] == 6 and st["custom_hour"] is False
    st = c.put("/api/daily", json={"hour": 20}).json()
    assert st["hour"] == 20 and st["custom_hour"] is True
    assert c.put("/api/daily", json={"hour": 2}).status_code == 400   # too early: the search would be the day before
    assert c.put("/api/daily", json={"hour": 23}).status_code == 400
    assert c.put("/api/daily", json={"default_hour": True}).json()["custom_hour"] is False
    assert c.put("/api/daily", json={"on": False}).json()["on"] is False


def test_status_says_what_is_missing(env):
    c = signup("u@x.com")
    conn = db.connect()
    ctx = account.context(conn, uid("u@x.com"))
    ctx.cfg["search"]["keywords"] = []
    account.save_config(conn, ctx.user_id, ctx.cfg)
    st = c.get("/api/daily").json()
    assert st["steps"]["search"] is False and st["ready"] is False and st["on"] is False and st["next_at"] is None


def test_searches_for_the_same_hour_are_spread_out():
    minutes = Counter(scheduler.slot_minute(u) for u in range(1, 5001))
    assert len(minutes) == scheduler.SPREAD_MINUTES       # every minute of the window is used
    assert max(minutes.values()) < 2 * 5000 / scheduler.SPREAD_MINUTES  # and none gets a crowd
    # every slot starts in the hour before the chosen hour, so the list arrives by then
    day = datetime(2026, 12, 14, 12, tzinfo=scheduler.IST)
    for u in range(1, 200):
        start = scheduler.starts_at(day, 7, u)
        assert start.hour == 6 and start.minute < 50


def test_own_hour_decides_when_the_search_starts(env, fake_jobs, runs_now):
    a = signup("a@x.com")
    signup("b@x.com")
    a.put("/api/daily", json={"hour": 20})
    day = datetime.now(scheduler.IST).replace(hour=12, minute=0, second=0, microsecond=0)
    assert scheduler.tick(day) is True                     # b (default 6 AM) is due, a (8 PM) is not
    assert runs_now == [uid("b@x.com")]
    assert scheduler.tick(day.replace(hour=18)) is False
    assert scheduler.tick(day.replace(hour=20)) is True and runs_now[-1] == uid("a@x.com")
    assert scheduler.tick(day.replace(hour=21)) is False   # once a day each


def test_daily_list_shows_in_the_app(env, fake_jobs, runs_now):
    c = signup("u@x.com")
    assert c.get("/api/daily/jobs").json()["jobs"] == []
    scheduler.tick(datetime.now(scheduler.IST).replace(hour=21))
    st = c.get("/api/daily").json()
    assert st["last"]["status"] == "done" and st["last"]["new_jobs"] == 1
    assert st["next_at"][:10] == (datetime.now(scheduler.IST) + timedelta(days=1)).strftime("%Y-%m-%d")
    jobs = c.get("/api/daily/jobs").json()["jobs"]
    assert [j["title"] for j in jobs] == ["React Developer"] and "react" in jobs[0]["skills"]


def test_skipped_run_says_why(env, runs_now):
    c = signup("u@x.com")
    conn = db.connect()
    ctx = account.context(conn, uid("u@x.com"))
    ctx.cfg["search"]["keywords"] = []
    account.save_config(conn, ctx.user_id, ctx.cfg)
    scheduler.tick(datetime.now(scheduler.IST).replace(hour=21))
    last = c.get("/api/daily").json()["last"]
    assert last["status"] == "skipped" and "role" in last["reason"]
