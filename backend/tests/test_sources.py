"""Job sources and the shared job pool, with fake HTTP responses (no network)."""
from datetime import datetime, timedelta, timezone

import pytest
import requests

from agent import db, jobpool, sources
from agent.config import default_config
from agent.sources import Job, Query, SourceKeys, plan


class FakeResp:
    def __init__(self, payload=None, content: bytes = b"", status=200):
        self._payload, self.content, self.status_code = payload, content, status

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            err = requests.HTTPError(f"HTTP {self.status_code}")
            err.response = self
            raise err


@pytest.fixture()
def conn(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    return db.connect()


def cfg(**sources_patch):
    c = default_config()
    c["sources"].update(sources_patch)
    return c


# ------------------------------------------------------------------ planning
def test_plan_reports_missing_keys():
    _, notes = plan(cfg(), SourceKeys())
    text = " ".join(notes)
    assert "Adzuna" in text and "Jooble" in text and "JSearch" in text


def test_plan_uses_keys_and_caps_paid_queries():
    c = cfg()
    c["search"]["keywords"] = ["react", "frontend", "next.js"]
    c["search"]["locations"] = ["Jaipur", "Pune", "Noida"]   # fixed here; defaults may change
    queries, notes = plan(c, SourceKeys("id", "key", "jk", "jsk"))
    by_source = {}
    for q in queries:
        by_source.setdefault(q.source, []).append(q)
    assert not notes
    assert len(by_source["jsearch"]) == sources.JSEARCH_MAX_QUERIES
    assert all(q.ttl_hours == 24 for q in by_source["jsearch"])
    assert len(by_source["adzuna"]) == 9 and len(by_source["jooble"]) == 9  # 3 keywords x 3 cities
    assert "greenhouse:stripe" in {q.key for q in queries}


def test_plan_no_remote_boards_when_remote_off():
    c = cfg()
    c["search"]["remote_ok"] = False
    queries, _ = plan(c, SourceKeys())
    assert not {q.source for q in queries} & {"remotive", "remoteok", "jobicy", "himalayas", "weworkremotely"}


def test_plan_company_lists_dedupe_and_reject_bad_slugs():
    c = cfg(company_list=False, greenhouse_companies=["Stripe", "stripe", "../etc", "acme"])
    queries, _ = plan(c, SourceKeys())
    gh = [q.key for q in queries if q.source == "greenhouse"]
    assert gh == ["greenhouse:stripe", "greenhouse:acme"]


# ------------------------------------------------------------------ job pool
def job(i: int, **kw) -> Job:
    return Job(**{"source": "t", "source_id": str(i), "title": f"Job {i}", "company": "C", "location": "Pune",
                  "url": "u", "description": "d", **kw})


def test_pool_reuses_cached_queries(conn):
    calls = []

    def fetch():
        calls.append(1)
        return [job(1), job(2)]

    q = Query("t:react", "t", fetch)
    first = jobpool.collect(conn, [q])
    second = jobpool.collect(conn, [q])
    assert len(calls) == 1
    assert first.fetched_queries == 1 and second.cached_queries == 1
    assert {j.key for j in second.jobs} == {"t:1", "t:2"}


def test_pool_refetches_after_ttl_and_falls_back_on_error(conn, monkeypatch):
    jobpool.collect(conn, [Query("t:x", "t", lambda: [job(1)])])
    later = datetime.now() + timedelta(hours=13)
    monkeypatch.setattr(jobpool, "_now", lambda: later)

    def broken():
        raise requests.ConnectionError("down")

    res = jobpool.collect(conn, [Query("t:x", "t", broken)])
    assert [j.key for j in res.jobs] == ["t:1"]  # old copy kept
    assert res.errors and res.errors[0].startswith("t:x")


def test_pool_shares_jobs_between_queries(conn):
    res = jobpool.collect(conn, [Query("a", "t", lambda: [job(1), job(2)]), Query("b", "t", lambda: [job(2), job(3)])])
    assert sorted(j.key for j in res.jobs) == ["t:1", "t:2", "t:3"]


def test_too_old():
    old = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    assert sources.too_old(old, 14) and not sources.too_old(old, 0)
    assert not sources.too_old("2026-11-24 10:10:44 UTC".replace("2026-11-24", datetime.now().strftime("%Y-%m-%d")), 14)
    assert not sources.too_old("not a date", 14)


# ------------------------------------------------------------------ parsers
def test_himalayas_parser(monkeypatch):
    payload = {"jobs": [{"title": "React Dev", "companyName": "Lemon", "guid": "g1", "applicationLink": "https://h/1",
                         "description": "<p>React</p>", "pubDate": "1795600453", "minSalary": 10, "maxSalary": 20,
                         "currency": "USD", "locationRestrictions": ["United States", "India"]}]}
    monkeypatch.setattr(sources.requests, "get", lambda *a, **k: FakeResp(payload))
    [j] = sources.fetch_himalayas("react")
    assert j.location.startswith("India") and j.remote and j.posted.startswith("2026") and j.salary == "USD 10 - 20"


def test_weworkremotely_parser(monkeypatch):
    rss = b"""<?xml version="1.0"?><rss><channel><item><title>Acme: Senior React Engineer</title>
      <region>Anywhere in the World</region><link>https://wwr/1</link><guid>https://wwr/1</guid>
      <pubDate>Wed, 25 Nov 2026 06:02:50 +0000</pubDate><description>&lt;p&gt;React&lt;/p&gt;</description>
      </item></channel></rss>"""
    monkeypatch.setattr(sources.requests, "get", lambda *a, **k: FakeResp(content=rss))
    [j] = sources.fetch_weworkremotely("remote-front-end-programming-jobs")
    assert (j.company, j.title, j.location, j.description) == ("Acme", "Senior React Engineer", "Anywhere in the World", "React")


def test_ashby_parser_skips_unlisted(monkeypatch):
    payload = {"jobs": [
        {"id": "1", "title": "SWE", "location": "Bengaluru", "secondaryLocations": [{"location": "Remote - India"}],
         "jobUrl": "https://a/1", "descriptionPlain": "python", "publishedAt": "2026-11-01T00:00:00Z", "isRemote": True},
        {"id": "2", "title": "Hidden", "isListed": False},
    ]}
    monkeypatch.setattr(sources.requests, "get", lambda *a, **k: FakeResp(payload))
    [j] = sources.fetch_ashby("atlan")
    assert j.key == "ashby:atlan-1" and j.location == "Bengaluru; Remote - India" and j.remote


def test_jooble_and_jsearch_parsers(monkeypatch):
    jooble = {"jobs": [{"id": 7, "title": "React <b>Developer</b>", "location": "Pune, Maharashtra",
                        "snippet": "React, Node", "salary": "", "link": "https://j/7", "company": "Acme",
                        "updated": "2026-11-20T10:00:00"}]}
    monkeypatch.setattr(sources.requests, "post", lambda *a, **k: FakeResp(jooble))
    [j] = sources.fetch_jooble("react", "Pune", "KEY")
    assert j.title == "React Developer" and j.key == "jooble:7"

    jsearch = {"status": "OK", "data": [{"job_id": "abc", "job_title": "Frontend Engineer", "employer_name": "Foo",
                                         "job_city": "Pune", "job_country": "IN", "job_is_remote": False,
                                         "job_apply_link": "https://x", "job_description": "react",
                                         "job_posted_at_datetime_utc": "2026-11-20T00:00:00.000Z",
                                         "job_publisher": "LinkedIn"}]}
    seen = {}

    def fake_get(url, **k):
        seen.update(k["headers"])
        return FakeResp(jsearch)

    monkeypatch.setattr(sources.requests, "get", fake_get)
    [j] = sources.fetch_jsearch("react in Pune", "in", "RAPID")
    assert j.location == "Pune, IN" and j.extra["publisher"] == "LinkedIn"
    assert seen["X-RapidAPI-Key"] == "RAPID"


# ------------------------------------------------------------------ pipeline end to end (no AI)
def test_pipeline_run_without_ai_records_usage(conn, tmp_path, monkeypatch):
    from agent import account, pipeline, security

    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    uid = account.signup(conn, "p@x.com", "P", "password123")
    recent = datetime.now(timezone.utc).isoformat()
    fake = [Job("t", "1", "React Developer", "Acme", "Pune", "u", "react javascript typescript", posted=recent)]
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:react", "t", lambda: fake)], []))
    res = pipeline.run(account.context(conn, uid), use_ai=False, progress=lambda m: None)
    assert res.fetched == 1 and res.new_jobs == 1 and res.billing == "none"
    assert tuple(db.connect().execute("SELECT kind, billing FROM usage").fetchone()) == ("run", "none")
