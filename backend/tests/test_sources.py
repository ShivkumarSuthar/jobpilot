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
    return db.connect()


def cfg(**sources_patch):
    c = default_config()
    c["sources"].update(sources_patch)
    return c


# ------------------------------------------------------------------ planning
def test_plan_reports_missing_keys():
    _, notes = plan(cfg(jooble=True), SourceKeys())
    text = " ".join(notes)
    assert "Adzuna" in text and "Jooble" in text and "JSearch" in text


def test_plan_uses_keys_and_caps_paid_queries():
    queries, notes = plan(cfg(jooble=True), SourceKeys("id", "key", "jk", "jsk", careerjet_affid="affid", site_url="https://applyalter.in"))
    by_source = {}
    for q in queries:
        by_source.setdefault(q.source, []).append(q)
    assert not notes
    assert len(by_source["jsearch"]) == 12  # all of them planned; jobpool.PER_RUN sends a few a run, in turns
    assert all(q.ttl_hours == 24 for q in by_source["jsearch"])
    assert len(by_source["adzuna"]) == 9 and len(by_source["jooble"]) == 9  # 3 keywords x 3 cities
    assert len(by_source["careerjet"]) == 9
    # ApplyAlter's own company list is read by the shared catalog (agent/catalog.py), not per user.
    assert not any(q.key.endswith(":stripe") for q in queries)


def test_plan_no_remote_boards_when_remote_off():
    c = cfg()
    c["search"]["remote_ok"] = False
    queries, _ = plan(c, SourceKeys())
    assert not {q.source for q in queries} & {"remotive", "remoteok", "jobicy", "himalayas", "weworkremotely"}


def test_plan_company_lists_dedupe_and_reject_bad_slugs():
    c = cfg(company_list=False, greenhouse_companies=["Stripe", "stripe", "../etc", "acme"])
    queries, _ = plan(c, SourceKeys())
    gh = [q.key for q in queries if q.source == "greenhouse"]
    # the same cache key as the catalog's read of the company, so one read serves both
    assert gh == ["catalog:greenhouse:stripe", "catalog:greenhouse:acme"]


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
        seen.update(k["headers"], url=url)
        return FakeResp(jsearch)

    monkeypatch.setattr(sources.requests, "get", fake_get)
    [j] = sources.fetch_jsearch("react in Pune", "in", "RAPID")
    assert j.location == "Pune, IN" and j.extra["publisher"] == "LinkedIn"
    assert seen["X-RapidAPI-Key"] == "RAPID"
    assert seen["url"].endswith("/search-v2")  # the old /search endpoint answers 404 now

    # current v2 shape: jobs nested under data.jobs, city can be missing (job_location only)
    jsearch = {"status": "OK", "data": {"cursor": "x", "jobs": [
        {"job_id": "v2", "job_title": "React Lead", "employer_name": "Bar", "job_location": "Bengaluru, Karnataka",
         "job_apply_link": "https://y", "job_description": "react", "job_publisher": "Naukri"}]}}
    [j] = sources.fetch_jsearch("react in Bangalore", "in", "RAPID")
    assert j.title == "React Lead" and j.location == "Bengaluru, Karnataka" and j.key == "jsearch:v2"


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


def test_jooble_is_off_by_default():
    # Tested live: city searches in India return nothing usable from Jooble, so new profiles don't spend calls on it.
    queries, _ = plan(default_config(), SourceKeys("id", "key", "jk", "jsk"))
    assert not any(q.source == "jooble" for q in queries)


def test_adzuna_pages_only_while_full(monkeypatch):
    def page(n, size, count):
        return {"count": count, "results": [{"id": f"{n}-{i}", "title": "React Dev", "company": {"display_name": "A"},
                                             "location": {"display_name": "Pune"}, "description": "react",
                                             "redirect_url": "u", "created": "2026-11-20T00:00:00Z"}
                                            for i in range(size)]}
    calls = []

    def fake_get(url, **k):
        n = int(url.rsplit("/", 1)[1])
        calls.append(n)
        assert k["params"]["sort_by"] == "date"
        return FakeResp(page(n, 50 if n < 3 else 20, 425))

    monkeypatch.setattr(sources.requests, "get", fake_get)
    jobs = sources.fetch_adzuna("react", "Bangalore", "in", "id", "key")
    assert calls == [1, 2, 3] and len(jobs) == 120

    calls.clear()
    monkeypatch.setattr(sources.requests, "get", lambda url, **k: (calls.append(1), FakeResp(page(1, 12, 12)))[1])
    assert len(sources.fetch_adzuna("rare skill", "Pune", "in", "id", "key")) == 12 and calls == [1]  # one call


def test_adzuna_drops_predicted_salary(monkeypatch):
    # Adzuna estimates pay for ads that state none (salary_is_predicted). That is not the employer's salary.
    base = {"title": "React Dev", "redirect_url": "u", "salary_min": 600000, "salary_max": 900000}
    results = [dict(base, id=1, salary_is_predicted="1"), dict(base, id=2, salary_is_predicted="0"),
               dict(base, id=3, salary_is_predicted=True), dict(base, id=4)]
    monkeypatch.setattr(sources.requests, "get", lambda url, **k: FakeResp({"count": 4, "results": results}))
    got = {j.source_id: j.salary for j in sources.fetch_adzuna("react", "", "in", "id", "key")}
    assert got == {"1": "", "2": "600,000 - 900,000", "3": "", "4": "600,000 - 900,000"}


def test_adzuna_later_page_failure_keeps_first(monkeypatch):
    def fake_get(url, **k):
        if url.endswith("/2"):
            raise requests.ConnectionError("boom")
        return FakeResp({"count": 400, "results": [{"id": i, "title": "x", "redirect_url": "u"} for i in range(50)]})

    monkeypatch.setattr(sources.requests, "get", fake_get)
    assert len(sources.fetch_adzuna("react", "", "in", "id", "key")) == 50


# ------------------------------------------------------------------ "Where your jobs come from" (settings page)
def test_sources_status_lists_every_source_with_links(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from agent import api, db, platform_settings, security
    from agent.sources import Job as J

    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "S", "email": "s@x.com", "password": "password123"})
    conn = db.connect()
    uid = db.user_by_email(conn, "s@x.com")["id"]
    db.insert_job(conn, uid, J("himalayas", "1", "Dev", "A", "Remote", "u", "x"), [])
    db.insert_job(conn, uid, J("greenhouse", "2", "Dev", "Stripe", "Bangalore", "u", "x"), [])
    db.insert_job(conn, uid, J("manual", "3", "Dev", "B", "Pune", "u", "x"), [])
    r = c.get("/api/sources/status").json()
    by = {s["id"]: s for s in r["sources"]}
    assert by["himalayas"]["jobs_7d"] == 1 and by["himalayas"]["url"].startswith("https://")
    assert by["remotive"]["available"] is True
    assert by["adzuna"]["available"] is False and by["jsearch"]["available"] is False   # no admin keys yet
    gh = next(b for b in r["boards"] if b["id"] == "greenhouse")
    assert gh["jobs_7d"] == 1
    stripe = next(x for x in gh["companies"] if x["slug"] == "stripe")
    assert stripe == {"slug": "stripe", "name": "Stripe", "url": "https://job-boards.greenhouse.io/stripe"}
    assert any(x["name"] == "CRED" for b in r["boards"] for x in b["companies"])
    assert r["other_7d"] == 1                                                            # the manual job
    platform_settings.set_key(conn, "jsearch_key", "k")
    assert {s["id"]: s for s in c.get("/api/sources/status").json()["sources"]}["jsearch"]["available"] is True
    assert TestClient(api.app).get("/api/sources/status").status_code == 401
