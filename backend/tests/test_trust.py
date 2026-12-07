"""Fake-hiring check (agent/trust.py) and the report API. No network, no AI calls."""
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from agent import api, db, trust
from agent.jobpool import _store
from agent.sources import Job
from tests.test_api import client, signup  # noqa: F401  (fixture)

REAL = ("We are hiring a backend engineer to build our payments platform in Python and Postgres. "
        "You will own services end to end, work with product and design, review code and mentor juniors. "
        "Requirements: 3+ years of Python, SQL, REST APIs. Benefits: health insurance, learning budget, "
        "flexible hours and a yearly team offsite.")


def job(**kw):
    base = {"job_key": "remotive:1", "source": "remotive", "title": "Backend Engineer", "company": "Acme",
            "location": "Remote", "posted": "", "description": REAL}
    base.update(kw)
    return base


def test_clean_aggregator_job_is_unverified_not_flagged():
    t = trust.assess(job())
    assert t["level"] == "unverified"
    assert all(r["kind"] == "info" for r in t["reasons"])


def test_company_board_job_is_verified():
    t = trust.assess(job(source="greenhouse", job_key="greenhouse:acme-1"))
    assert t["level"] == "verified"


def test_scam_signals():
    for text in ("Pay a registration fee of Rs 500 to start", "Candidates must pay Rs 2000 for the kit.",
                 "We will send you a cheque to set up your home office.",
                 "Please share your Aadhaar and bank account details to confirm"):
        t = trust.assess(job(description=REAL + " " + text))
        assert t["level"] == "scam", text
    for text in ("Contact us on WhatsApp 98xxxxxx", "Send CV to hr.acme.jobs@gmail.com",
                 "Typing job, daily payment, no interview"):
        assert trust.assess(job(description=REAL + " " + text))["level"] == "caution", text
    # Even a company-board post is labelled when it asks for money.
    assert trust.assess(job(source="lever", description=REAL + " Training fee applies"))["level"] == "scam"


def test_short_description():
    assert trust.assess(job(description="Python dev needed."))["level"] == "caution"
    assert trust.assess(job(source="adzuna", description="Python dev needed..."))["level"] == "unverified"


def test_normal_words_are_not_flagged():
    t = trust.assess(job(description=REAL + " We pay a competitive salary and cover your internet costs. "
                                           "No fees are ever charged by Acme."))
    assert t["level"] == "unverified"
    # Real phrases seen in live posts that must not be flagged:
    for text in ("EPE will not pay a fee to a third-party recruiter or agency.",
                 "Earn $14-$20 Per Hour: Competitive campaign pay.",
                 "Our API handles messages across email, SMS, Slack and WhatsApp.",
                 "Enterprise features: on-reader forms, tipping, gift cards.",
                 "We will never ask you to pay a training fee.",
                 "Make sure you pay attention to detail.",
                 "Experience with Twilio, Slack, Microsoft Teams, or WhatsApp\n\n - Experience building"):
        assert trust.assess(job(description=REAL + " " + text))["level"] == "unverified", text


def test_ghost_signals():
    assert trust.assess(job(description=REAL + " Join our talent pool."))["level"] == "ghost"
    assert trust.assess(job(title="Talent Acquisition Specialist",
                            description=REAL + " You will build our talent pool."))["level"] == "unverified"
    old = (datetime.now(timezone.utc) - timedelta(days=200)).isoformat()
    t = trust.assess(job(posted=old))
    assert t["level"] == "ghost" and "200 days" in t["reasons"][0]["text"]
    mid = (datetime.now(timezone.utc) - timedelta(days=90)).isoformat()
    assert trust.assess(job(posted=mid))["level"] == "caution"
    # Greenhouse dates are "last updated", so they are not used for age.
    assert trust.assess(job(source="greenhouse", posted=old))["level"] == "verified"


def test_reposts_and_reports_and_ai_flags():
    ctx = {"postings": {("acme", "backend engineer", "remote"): {"remotive:1", "remotive:2", "jsearch:9"}}}
    t = trust.assess(job(), ctx)
    assert t["level"] == "ghost" and "2 times" in t["reasons"][0]["text"]
    # The same job on two different boards is not a repost.
    ctx = {"postings": {("acme", "backend engineer", "remote"): {"remotive:1", "jsearch:9"}}}
    assert trust.assess(job(), ctx)["level"] == "unverified"

    assert trust.assess(job(), reports={"scam": 1})["level"] == "caution"
    assert trust.assess(job(), reports={"scam": 2})["level"] == "scam"
    assert trust.assess(job(ai_flags='["asks for a deposit"]'))["level"] == "caution"


def test_report_api_is_shared_and_skips_job(client):  # noqa: F811
    a = signup(client, "a@x.com")
    b = TestClient(api.app)
    signup(b, "b@x.com")
    conn = db.connect()
    j = Job("remotive", "77", "Backend Engineer", "Acme", "Remote", "u", REAL)
    ids = {}
    for email in ("a@x.com", "b@x.com"):
        uid = db.user_by_email(conn, email)["id"]
        ids[email] = db.insert_job(conn, uid, j, [])
    assert a.get("/api/jobs").json()[0]["trust"]["level"] == "unverified"

    r = a.post(f"/api/jobs/{ids['a@x.com']}/report", json={"reason": "scam"})
    assert r.status_code == 200
    assert r.json()["status"] == "skipped" and r.json()["trust"]["my_report"] == "scam"
    assert b.get("/api/jobs").json()[0]["trust"]["level"] == "caution"  # one report: caution
    b.post(f"/api/jobs/{ids['b@x.com']}/report", json={"reason": "scam"})
    assert a.get(f"/api/jobs/{ids['a@x.com']}").json()["trust"]["level"] == "scam"  # two users: scam

    a.post(f"/api/jobs/{ids['a@x.com']}/report", json={"reason": None})  # withdraw
    assert a.get(f"/api/jobs/{ids['a@x.com']}").json()["trust"]["my_report"] is None
    assert b.post(f"/api/jobs/{ids['a@x.com']}/report", json={"reason": "scam"}).status_code == 404
    assert a.post(f"/api/jobs/{ids['a@x.com']}/report", json={"reason": "spam"}).status_code == 422
    assert a.get("/api/admin/reports").status_code == 200  # first user is the admin
    assert b.get("/api/admin/reports").status_code == 403


def test_pool_first_seen_kept_and_scams_not_sent_to_ai(client):  # noqa: F811
    conn = db.connect()
    j = Job("remotive", "5", "Dev", "Acme", "Remote", "u", REAL)
    _store(conn, "q1", [j])
    first = conn.execute("SELECT first_seen FROM job_pool WHERE job_key='remotive:5'").fetchone()[0]
    conn.execute("UPDATE job_pool SET first_seen='2020-01-01T00:00:00' WHERE job_key='remotive:5'")
    _store(conn, "q1", [j])
    assert first and conn.execute("SELECT first_seen FROM job_pool").fetchone()[0] == "2020-01-01T00:00:00"

    signup(client, "a@x.com")
    uid = db.user_by_email(conn, "a@x.com")["id"]
    db.insert_job(conn, uid, j, [])
    db.insert_job(conn, uid, Job("remotive", "6", "Dev", "X", "Remote", "u", REAL + " Pay a registration fee of Rs 999"), [])
    todo = db.unscored(conn, uid, 10, skip=trust.is_scam_text)
    assert [r["job_key"] for r in todo] == ["remotive:5"]


def test_negation_in_the_previous_sentence_does_not_hide_a_fee():
    # "No interview." belongs to its own sentence; the fee request after it is still a scam sign.
    text = "Urgent hiring. No interview, joining today.\nPay a refundable registration fee of Rs 1500 to confirm your seat."
    assert trust.assess(job(description=REAL + " " + text))["level"] == "scam"
    # A negated fee in the same sentence stays fine.
    assert "Asks the applicant to pay a fee" not in trust.text_flags("", "", "We never charge any registration fee.")["scam"]
