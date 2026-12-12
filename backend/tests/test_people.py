import pytest
"""Recruiter search (agent/people.py) and the LinkedIn note. No network, no AI calls."""
from fastapi.testclient import TestClient

from agent import api, db, people, platform_settings
from agent.sources import Job
from agent.writer import NOTE_LIMIT, clean_note
from tests.test_api import client, signup  # noqa: F401  (fixture)

RESULTS = [
    {"title": "Priya Sharma - Technical Recruiter - Stripe | LinkedIn",
     "link": "https://in.linkedin.com/in/priya-sharma-123", "snippet": "Technical Recruiter at Stripe. Bengaluru."},
    {"title": "Rahul Mehta – Talent Acquisition Partner – Stripe | LinkedIn",
     "link": "https://www.linkedin.com/in/rahulm?trk=x", "snippet": "Hiring engineers at Stripe."},
    {"title": "Ana Lopez - Ex-Stripe Recruiter | LinkedIn",
     "link": "https://www.linkedin.com/in/ana", "snippet": "Former recruiter at Stripe, now at Acme."},
    {"title": "John Doe - Recruiter - Razorpay | LinkedIn",
     "link": "https://www.linkedin.com/in/john", "snippet": "Recruiter at Razorpay."},
    {"title": "Stripe | LinkedIn", "link": "https://www.linkedin.com/company/stripe", "snippet": "Stripe company page"},
    {"title": "Stripe careers", "link": "https://stripe.com/jobs", "snippet": "Jobs at Stripe"},
]


def test_parse_keeps_only_current_people_at_the_company():
    got = people.parse_results(RESULTS, "Stripe")
    assert [p["name"] for p in got] == ["Priya Sharma", "Rahul Mehta"]
    assert got[0]["headline"] == "Technical Recruiter - Stripe"
    assert got[1]["url"] == "https://www.linkedin.com/in/rahulm"  # tracking params dropped


def test_company_suffixes_are_ignored():
    res = [{"title": "Neha K - HR - Acme | LinkedIn", "link": "https://www.linkedin.com/in/neha",
            "snippet": "HR at Acme"}]
    assert people.parse_results(res, "Acme Labs Pvt Ltd")
    assert people.display_company("palantir") == "Palantir"
    assert people.display_company("Acme Labs") == "Acme Labs"


def test_manager_terms_follow_the_role():
    assert "engineering manager" in people.manager_terms("Senior Backend Engineer")
    assert "head of design" in people.manager_terms("Product Designer")
    assert "head of sales" in people.manager_terms("Account Executive")


def test_note_is_cut_to_linkedin_limit():
    long = "Hi Priya, " + "I build payment systems in Python and Go at scale. " * 12
    note = clean_note(long)
    assert len(note) <= NOTE_LIMIT and not note.endswith(" ")
    assert clean_note('"Hi Priya, short note."') == "Hi Priya, short note."


def test_people_api_cache_and_limits(client, monkeypatch):  # noqa: F811
    a = signup(client, "a@x.com")  # first user = admin
    b = TestClient(api.app)
    signup(b, "b@x.com")
    conn = db.connect()
    calls = []

    def fake_serper(key, q):
        calls.append(q)
        return RESULTS

    monkeypatch.setattr(people, "_serper", fake_serper)
    ids = {}
    for email in ("a@x.com", "b@x.com"):
        uid = db.user_by_email(conn, email)["id"]
        ids[email] = db.insert_job(conn, uid, Job("greenhouse", "stripe-1", "Backend Engineer", "stripe", "Remote",
                                                  "u", "x"), [])

    # Not configured: honest message, no search.
    r = b.get(f"/api/jobs/{ids['b@x.com']}/people").json()
    assert r == {"configured": False, "email_finder": False, "company": "Stripe", "result": None}
    assert b.post(f"/api/jobs/{ids['b@x.com']}/people").status_code == 400

    platform_settings.set_key(conn, "serper_key", "test-key")
    from agent import coins
    uid_b = db.user_by_email(conn, "b@x.com")["id"]
    conn.execute("UPDATE coin_lots SET remaining = 0 WHERE user_id = ?", (uid_b,))  # welcome coins used up
    conn.commit()
    assert b.post(f"/api/jobs/{ids['b@x.com']}/people").status_code == 402  # recruiter search costs coins
    coins.grant(conn, uid_b, coins.rate(conn, "people"), "admin")       # exactly one search
    r = b.post(f"/api/jobs/{ids['b@x.com']}/people")
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert [p["name"] for p in res["recruiters"]] == ["Priya Sharma", "Rahul Mehta"]
    assert res["searches"] == 2 and len(calls) == 2
    assert 'site:linkedin.com/in "Stripe"' in calls[0]
    assert "engineering manager" in calls[1]

    # Another user, same company: served from the shared cache, no new search (and free: no coins taken).
    r = a.post(f"/api/jobs/{ids['a@x.com']}/people").json()
    assert r["result"]["searches"] == 0 and len(calls) == 2
    assert a.get(f"/api/jobs/{ids['a@x.com']}/people").json()["result"]["recruiters"]

    # Only new companies cost coins: b has none left.
    assert coins.balance(conn, uid_b) == 0
    other = db.insert_job(conn, uid_b, Job("lever", "acme-1", "Designer", "acme", "Remote", "u", "x"), [])
    assert b.post(f"/api/jobs/{other}/people").status_code == 402
    assert b.post(f"/api/jobs/{ids['b@x.com']}/people").status_code == 200  # cached company still free
    assert a.post(f"/api/jobs/{ids['b@x.com']}/people").status_code == 404  # not a's job


def test_linkedin_note_api(client, monkeypatch):  # noqa: F811
    a = signup(client, "a@x.com")
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    job_id = db.insert_job(conn, uid, Job("t", "1", "Backend Engineer", "Stripe", "Remote", "u", "python"), [])
    assert a.post(f"/api/jobs/{job_id}/linkedin-note", json={}).status_code == 400  # no resume yet

    db.update_settings(conn, uid, resume_text="Asha Sharma. 4 years Python, built payments APIs.")
    seen = {}

    class FakeLLM:
        cost = type("C", (), {"usd": 0.001, "calls": 1, "input_tokens": 10, "output_tokens": 10,
                              "summary": lambda self: "1 call"})()

        def ask(self, **kw):
            seen.update(kw)
            return "Hi Priya, I'm applying for Backend Engineer at Stripe. I built payments APIs in Python for 4 years. " * 5

    class FakeAI:
        llm, writing_model, billing, provider = FakeLLM(), "m", "own", "claude"

    monkeypatch.setattr(api, "make_ai", lambda ctx: FakeAI())
    r = a.post(f"/api/jobs/{job_id}/linkedin-note", json={"name": "Priya Sharma", "headline": "Technical Recruiter"})
    assert r.status_code == 200, r.text
    assert len(r.json()["note"]) <= NOTE_LIMIT
    assert "Priya Sharma (Technical Recruiter)" in seen["user"]


def test_former_only_counts_for_this_company():
    from agent.people import parse_results
    rows = [
        {"link": "https://in.linkedin.com/in/a", "title": "Asha - Technical Recruiter at Stripe | LinkedIn",
         "snippet": "Hiring engineers. Previously at Google."},                       # current Stripe: keep
        {"link": "https://in.linkedin.com/in/b", "title": "Bala - Ex-Stripe | Recruiter at Plaid | LinkedIn",
         "snippet": "Stripe alumni"},                                                  # left Stripe: drop
        {"link": "https://in.linkedin.com/in/c", "title": "Chitra - Talent Partner | LinkedIn",
         "snippet": "Formerly recruiter at Stripe, now at Ramp."},                     # left Stripe: drop
    ]
    assert [p["name"] for p in parse_results(rows, "Stripe")] == ["Asha"]


def test_serper_asks_for_10_and_reports_the_reason(monkeypatch):
    from agent import people

    sent = {}

    class R:
        status_code = 400
        text = '{"message":"Query pattern not allowed for free accounts."}'

        def json(self):
            return {"message": "Query pattern not allowed for free accounts."}

    def fake_post(url, **k):
        sent.update(k["json"])
        return R()

    recorded = []
    monkeypatch.setattr("agent.errors.record", lambda *a, **k: recorded.append((a, k)))
    monkeypatch.setattr(people.requests, "post", fake_post)
    with pytest.raises(people.PeopleError, match="isn't working right now"):
        people._serper("KEY", 'site:linkedin.com/in "Acme" recruiter')
    assert sent["num"] == 10
    assert any("not allowed for free accounts" in k.get("detail", "") for _, k in recorded)
