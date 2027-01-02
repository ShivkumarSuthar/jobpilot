"""After an admin's save the website is told to refresh its public pages (agent/site_refresh.py)."""
from datetime import datetime, timedelta, timezone

import pytest

from agent import site_refresh


class _Timer:
    made: list = []

    def __init__(self, wait, fn):
        self.wait, self.fn = wait, fn

    def start(self):
        _Timer.made.append(self)


@pytest.fixture
def conn():
    from agent import db

    c = db.connect()
    yield c
    c.close()


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    _Timer.made = []
    monkeypatch.setenv("SITE_REFRESH_SECRET", "s3cret")
    monkeypatch.setattr(site_refresh.threading, "Timer", _Timer)
    monkeypatch.setattr(site_refresh, "_timer", None)
    monkeypatch.setattr(site_refresh, "_last_call", 0.0)
    monkeypatch.setattr(site_refresh, "_checked_until", None)


@pytest.mark.parametrize("method,path,status,asked", [
    ("PUT", "/api/admin/seo/global", 200, True),
    ("POST", "/api/admin/blog/posts", 200, True),
    ("PUT", "/api/admin/settings", 200, True),
    ("PUT", "/api/admin/coins", 200, True),
    ("GET", "/api/admin/seo/global", 200, False),
    ("PUT", "/api/admin/settings", 400, False),
    ("POST", "/api/admin/blog/ai/draft", 200, False),
    ("POST", "/api/admin/seo/audit", 200, False),
    ("POST", "/api/admin/users/bulk", 200, False),
    ("POST", "/api/jobs/find", 200, False),
])
def test_only_saves_the_website_shows(method, path, status, asked):
    site_refresh.after_request(method, path, status)
    assert bool(_Timer.made) is asked


def test_many_saves_are_one_call_and_the_last_one_still_counts(monkeypatch):
    sent = []
    monkeypatch.setattr(site_refresh, "send", lambda: sent.append(1))
    for _ in range(5):
        site_refresh.ask()
    assert len(_Timer.made) == 1
    _Timer.made[0].fn()
    site_refresh.ask()  # saved right after the call: gets its own, but not before a minute is over
    assert sent == [1] and len(_Timer.made) == 2 and _Timer.made[1].wait > 50


def test_no_secret_no_call(monkeypatch):
    monkeypatch.setenv("SITE_REFRESH_SECRET", "")
    site_refresh.ask()
    assert not _Timer.made


def test_the_call_carries_the_secret_and_a_failure_is_quiet(monkeypatch):
    calls = []

    class Answer:
        status_code = 403

    monkeypatch.setattr(site_refresh.requests, "post", lambda url, **kw: calls.append((url, kw)) or Answer())
    assert site_refresh.send() is False
    assert len(calls) == 2 and calls[0][0].endswith("/site-refresh")
    assert calls[0][1]["headers"] == {"X-Refresh-Secret": "s3cret"}
    Answer.status_code = 200
    assert site_refresh.send() is True


def test_a_scheduled_post_that_goes_live_refreshes_once(conn):
    def post(slug, at):
        conn.execute("INSERT INTO cms_posts (slug, title, status, published_at, created_at, updated_at)"
                     " VALUES (?, ?, 'published', ?, ?, ?)", (slug, slug, at, at, at))
        conn.commit()

    at = lambda **kw: (datetime.now(timezone.utc) + timedelta(**kw)).replace(microsecond=0) \
        .isoformat().replace("+00:00", "Z")  # noqa: E731
    conn.execute("DELETE FROM cms_posts")
    assert site_refresh.check_scheduled(conn) is True  # the first look after a start
    post("later", at(hours=2))
    assert site_refresh.check_scheduled(conn) is False
    site_refresh._checked_until = at(minutes=-5)
    post("just-now", at(minutes=-1))
    assert site_refresh.check_scheduled(conn) is True
    assert site_refresh.check_scheduled(conn) is False  # seen already


def test_an_admin_save_asks_through_the_app(monkeypatch):
    from fastapi.testclient import TestClient

    from agent import api

    seen = []
    monkeypatch.setattr(api.site_refresh, "after_request", lambda *a: seen.append(a))
    TestClient(api.app).put("/api/admin/settings", json={})
    assert seen and seen[0][0] == "PUT" and seen[0][1] == "/api/admin/settings" and seen[0][2] >= 400
