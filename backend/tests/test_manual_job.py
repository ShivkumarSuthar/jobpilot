import json

import pytest
from fastapi.testclient import TestClient

from agent import api, db, jobpage, security
from agent.sources import Job

LD = {"@context": "https://schema.org", "@graph": [{"@type": "Organization", "name": "x"}, {
    "@type": "JobPosting", "title": "Frontend Engineer", "datePosted": "2026-11-25",
    "description": "<p>Build <b>React</b> apps.</p><ul><li>TypeScript</li></ul>",
    "hiringOrganization": {"@type": "Organization", "name": "Acme"},
    "jobLocation": {"@type": "Place", "address": {"addressLocality": "Pune", "addressRegion": "MH", "addressCountry": "IN"}}}]}
PAGE = f'<html><script type="application/ld+json">{json.dumps(LD)}</script></html>'
DESC = "We are hiring a React developer with TypeScript, Node.js and testing experience to build web apps for India."


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LOOKUPS.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "T", "email": "m@x.com", "password": "password123"}).status_code == 200
    return c


def test_double_escaped_description_is_cleaned():
    ld = dict(LD["@graph"][1], description="&lt;p&gt;AI &amp;amp; analytics &amp;lt;3&lt;/p&gt;", title="Dev &amp;amp; Ops")
    d = jobpage.parse(f'<script type="application/ld+json">{json.dumps(ld)}</script>')
    assert d["description"] == "AI & analytics <3" and d["title"] == "Dev & Ops"


def test_parse_json_ld():
    d = jobpage.parse(PAGE)
    assert d["title"] == "Frontend Engineer" and d["company"] == "Acme"
    assert d["location"] == "Pune, MH, IN" and "React" in d["description"] and "<b>" not in d["description"]
    assert jobpage.parse("<html>no data</html>") is None
    remote = dict(LD["@graph"][1], jobLocationType="TELECOMMUTE")
    remote.pop("jobLocation")
    assert jobpage.parse(f'<script type="application/ld+json">{json.dumps(remote)}</script>')["location"] == "Remote"


@pytest.mark.parametrize("url", ["http://127.0.0.1/x", "http://localhost:8000/", "http://10.0.0.5/", "http://169.254.169.254/",
                                 "http://[::1]/", "file:///etc/passwd", "ftp://example.com/x", "https://example.com:8443/x"])
def test_internal_or_odd_urls_are_refused(url):
    with pytest.raises(jobpage.JobPageError):
        jobpage.fetch_html(url)


def test_redirect_to_internal_address_is_refused(monkeypatch):
    class R:
        status_code, headers = 302, {"Location": "http://127.0.0.1/admin"}

        def close(self):
            pass

    monkeypatch.setattr(jobpage, "_check_url", lambda u: (_ for _ in ()).throw(jobpage.JobPageError("blocked"))
                        if "127.0.0.1" in u else None)
    monkeypatch.setattr(jobpage.requests, "get", lambda *a, **k: R())
    with pytest.raises(jobpage.JobPageError, match="blocked"):
        jobpage.fetch_html("https://jobs.example.com/1")


def test_lookup_endpoint_and_rate_limit(client, monkeypatch):
    monkeypatch.setattr(jobpage, "fetch_html", lambda url: PAGE)
    r = client.post("/api/jobs/lookup", json={"url": "https://jobs.example.com/1"})
    assert r.status_code == 200 and r.json()["company"] == "Acme"
    monkeypatch.setattr(jobpage, "fetch_html", lambda url: "<html></html>")
    assert client.post("/api/jobs/lookup", json={"url": "https://jobs.example.com/2"}).status_code == 422
    api.LOOKUPS[db.user_by_email(db.connect(), "m@x.com")["id"]] = [__import__("time").time()] * api.LOOKUPS_PER_HOUR
    assert client.post("/api/jobs/lookup", json={"url": "https://jobs.example.com/3"}).status_code == 429


def test_manual_job_saved_shortlisted_and_deduped(client):
    body = {"url": "https://www.naukri.com/job-listings-123", "title": "React Developer", "company": "Acme Pvt Ltd",
            "location": "Bengaluru", "description": DESC}
    r = client.post("/api/jobs/manual", json=body).json()
    assert not r["duplicate"] and not r["scored"] and "not available" in r["note"]
    job = r["job"]
    assert job["source"] == "manual" and job["status"] == "shortlisted" and "react" in job["skill_matches"]
    # same link again, or the same job from elsewhere -> the saved one, no copy
    assert client.post("/api/jobs/manual", json=body).json()["duplicate"]
    again = dict(body, url="https://www.linkedin.com/jobs/view/9", company="ACME", location="Bangalore")
    r2 = client.post("/api/jobs/manual", json=again).json()
    assert r2["duplicate"] and r2["job"]["id"] == job["id"]


def test_manual_job_matches_agent_found_job(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "m@x.com")["id"]
    jid = db.insert_job(conn, uid, Job("adzuna", "7", "React Developer", "Acme", "Pune", "u", "react"), [])
    r = client.post("/api/jobs/manual", json={"title": "React Developer", "company": "Acme Technologies",
                                               "location": "Pune, Maharashtra", "description": DESC}).json()
    assert r["duplicate"] and r["job"]["id"] == jid


def test_application_added_in_the_tracker_goes_to_applied(client):
    body = {"title": "React Developer", "company": "Acme", "location": "Pune", "description": DESC}
    r = client.post("/api/jobs/manual", json={**body, "applied": True}).json()
    assert r["job"]["status"] == "applied" and r["job"]["applied_at"]
    # one we already had moves to Applied, but a later stage is never pulled back
    saved = client.post("/api/jobs/manual", json={**body, "company": "Zeta"}).json()["job"]
    again = client.post("/api/jobs/manual", json={**body, "company": "Zeta", "applied": True}).json()
    assert again["duplicate"] and again["job"]["id"] == saved["id"] and again["job"]["status"] == "applied"
    conn = db.connect()
    db.set_status(conn, db.user_by_email(conn, "m@x.com")["id"], saved["id"], "interview")
    r = client.post("/api/jobs/manual", json={**body, "company": "Zeta", "applied": True}).json()
    assert r["job"]["status"] == "interview"


def test_manual_job_validation(client):
    assert client.post("/api/jobs/manual", json={"title": "x", "company": "A", "description": DESC}).status_code == 422
    assert client.post("/api/jobs/manual", json={"title": "Dev", "company": "A", "description": "short"}).status_code == 422
    bad = {"url": "javascript:alert(1)", "title": "Dev", "company": "A", "description": DESC}
    assert client.post("/api/jobs/manual", json=bad).status_code == 400


def test_manual_job_is_scored_when_ai_is_ready(client, monkeypatch):
    from types import SimpleNamespace
    calls = []
    fake_ai = SimpleNamespace(llm=SimpleNamespace(cost=SimpleNamespace(usd=0.0)), scoring_model="m", billing="own",
                              provider="claude")
    monkeypatch.setattr(api, "choose", lambda ctx: object())
    monkeypatch.setattr(api, "make_ai", lambda ctx: fake_ai)
    monkeypatch.setattr(api.db, "record_usage", lambda *a, **k: calls.append(a[2]))
    monkeypatch.setattr(api, "score_job", lambda *a, **k: {"score": 81, "verdict": "good", "matching_skills": ["React"],
                                                            "missing_skills": [], "reason": "Fits.", "red_flags": []})
    conn = db.connect()
    uid = db.user_by_email(conn, "m@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = 'React developer, 4 years' WHERE user_id = ?", (uid,))
    conn.commit()
    r = client.post("/api/jobs/manual", json={"title": "React Developer", "company": "Zeta", "description": DESC}).json()
    assert r["scored"] and r["job"]["score"] == 81 and calls == ["score"]


def test_score_endpoint_explains_why_not(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "m@x.com")["id"]
    jid = db.insert_job(conn, uid, Job("manual", "1", "Dev", "A", "Pune", "", DESC), [])
    r = client.post(f"/api/jobs/{jid}/score")
    assert r.status_code == 400 and "not available" in r.json()["detail"]
    assert client.post("/api/jobs/99999/score").status_code == 404


def test_save_for_later_skips_scoring(client, monkeypatch):
    """The extension's "Save for later": keep the job now, no AI call (and no quota) until the user asks."""
    monkeypatch.setattr(api, "choose", lambda ctx: object())
    monkeypatch.setattr(api, "_score_one", lambda *a, **k: pytest.fail("must not score"))
    r = client.post("/api/jobs/manual", json={"title": "React Developer", "company": "Zeta", "description": DESC,
                                               "score": False}).json()
    assert r["scored"] is False and r["note"] == api.SUBMITTED_NOTE
    assert r["job"]["status"] == "shortlisted" and r["job"]["score"] is None
