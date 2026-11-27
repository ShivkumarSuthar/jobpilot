from email.message import EmailMessage

import pytest
from fastapi.testclient import TestClient

from agent import alerts, api, db, jobpage, security

LINKEDIN = """<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc%3D&refId=x">
<img src="logo.png"></a></td><td><a href="https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc%3D&amp;refId=x">
Frontend Developer</a><p>Razorpay &middot; Bengaluru, Karnataka, India</p><p>Actively recruiting</p>
<a href="https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=z">View job</a></td></tr>
<tr><td><a href="https://www.linkedin.com/comm/jobs/view/4099999999/">React Engineer</a><br>Zeta · Pune (Hybrid)</td></tr>
<tr><td><a href="https://www.linkedin.com/comm/feed/">See all jobs</a> <a href="https://www.linkedin.com/unsubscribe">Unsubscribe</a></td></tr></table>"""

NAUKRI = """<div><a href="https://click.naukri.com/r?url=https%3A%2F%2Fwww.naukri.com%2Fjob-listings-react-developer-acme-technologies-pune-3-to-5-years-201124012345%3Fsrc%3Djobalert">React Developer</a>
<div>Acme Technologies</div><div>Pune</div><div>3-5 Yrs</div></div>
<div><a href="https://in.indeed.com/rc/clk?jk=abcdef1234567890&amp;from=ja">Full Stack Engineer</a><span>Globex - Hyderabad</span></div>"""


def test_linkedin_alert_links_and_details():
    items = alerts.parse_html(LINKEDIN)
    assert [(i["site"], i["url"], i["title"], i["company"], i["location"]) for i in items] == [
        ("LinkedIn", "https://www.linkedin.com/jobs/view/4012345678", "Frontend Developer", "Razorpay", "Bengaluru, Karnataka, India"),
        ("LinkedIn", "https://www.linkedin.com/jobs/view/4099999999", "React Engineer", "Zeta", "Pune (Hybrid)"),
    ]


def test_naukri_redirect_and_indeed():
    items = {i["site"]: i for i in alerts.parse_html(NAUKRI)}
    n = items["Naukri"]
    assert n["url"] == "https://www.naukri.com/job-listings-react-developer-acme-technologies-pune-3-to-5-years-201124012345"
    assert (n["title"], n["company"], n["location"]) == ("React Developer", "Acme Technologies", "Pune")
    i = items["Indeed"]
    assert i["url"] == "https://in.indeed.com/viewjob?jk=abcdef1234567890" and (i["company"], i["location"]) == ("Globex", "Hyderabad")


def test_plain_text_paste():
    text = "Senior React Developer\nhttps://www.linkedin.com/jobs/view/4011111111/?trk=x\nnothing here https://example.com"
    assert alerts.parse_text(text) == [{"site": "LinkedIn", "url": "https://www.linkedin.com/jobs/view/4011111111",
                                        "title": "Senior React Developer", "company": "", "location": ""}]


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "A", "email": "a@x.com", "password": "password123"})
    return c


def fake_linkedin(monkeypatch):
    def read(url):
        if url.endswith("4012345678"):
            return {"title": "Frontend Developer (React)", "company": "Razorpay", "location": "Bengaluru, IN",
                    "description": "Build payment UIs with React and TypeScript. " * 5, "posted": "2026-11-26", "remote": False}
        raise jobpage.JobPageError("blocked")
    monkeypatch.setattr(jobpage, "read", read)


def test_import_saves_enriches_and_dedupes(client, monkeypatch):
    fake_linkedin(monkeypatch)
    r = client.post("/api/alerts/import", json={"html": LINKEDIN + NAUKRI}).json()
    assert r == {"found": 4, "added": 4, "duplicates": 0, "with_details": 1}
    jobs = {j["title"]: j for j in client.get("/api/jobs").json()}
    assert jobs["Frontend Developer (React)"]["source"] == "alert" and jobs["Frontend Developer (React)"]["posted"] == "2026-11-26"
    full = client.get(f"/api/jobs/{jobs['React Developer']['id']}").json()
    assert "open the link" in full["description"] and full["status"] == "new"
    again = client.post("/api/alerts/import", json={"html": LINKEDIN + NAUKRI}).json()
    assert again["added"] == 0 and again["duplicates"] == 4


def test_import_without_links_explains(client):
    r = client.post("/api/alerts/import", json={"text": "Hi, here are some jobs for you"})
    assert r.status_code == 422 and "Paste the whole alert" in r.json()["detail"]


def test_eml_upload(client, monkeypatch):
    fake_linkedin(monkeypatch)
    msg = EmailMessage()
    msg["Subject"] = "React Developer: Razorpay and more"
    msg.set_content("plain version")
    msg.add_alternative(LINKEDIN, subtype="html")
    r = client.post("/api/alerts/upload", files={"file": ("alert.eml", msg.as_bytes(), "message/rfc822")}).json()
    assert r["added"] == 2
    assert client.post("/api/alerts/upload", files={"file": ("x.eml", b"\x00\x01garbage", "message/rfc822")}).status_code == 422


def test_forwarding_address_only_when_domain_set(client, monkeypatch):
    assert client.get("/api/alerts").json()["address"] is None
    monkeypatch.setenv("INBOUND_EMAIL_DOMAIN", "jobs.example.com")
    addr = client.get("/api/alerts").json()["address"]
    assert addr.startswith("alerts+") and addr.endswith("@jobs.example.com")
    assert client.get("/api/alerts").json()["address"] == addr  # stable


def test_inbound_webhook(client, monkeypatch):
    fake_linkedin(monkeypatch)
    monkeypatch.setenv("INBOUND_EMAIL_DOMAIN", "jobs.example.com")
    monkeypatch.setenv("INBOUND_EMAIL_SECRET", "s3cret")
    addr = client.get("/api/alerts").json()["address"]
    msg = EmailMessage()
    msg["To"] = addr
    msg["Subject"] = "Jobs for you"
    msg.add_alternative(LINKEDIN, subtype="html")
    raw = msg.as_bytes()
    anon = TestClient(api.app)
    assert anon.post("/api/alerts/inbound", content=raw, headers={"content-type": "message/rfc822"}).status_code == 403
    assert anon.post("/api/alerts/inbound", content=raw, headers={"content-type": "message/rfc822", "x-inbound-secret": "nope"}).status_code == 403
    r = anon.post("/api/alerts/inbound", content=raw, headers={"content-type": "message/rfc822", "x-inbound-secret": "s3cret"}).json()
    assert r["ok"] and r["added"] == 2
    recent = client.get("/api/alerts").json()["recent"]
    assert recent[0]["subject"] == "Jobs for you" and recent[0]["added"] == 2
    # unknown address: accepted (no retries) but nothing saved
    msg.replace_header("To", "alerts+ffffffffffff@jobs.example.com")
    assert anon.post("/api/alerts/inbound", content=msg.as_bytes(),
                     headers={"content-type": "message/rfc822", "x-inbound-secret": "s3cret"}).json()["ok"] is False
    # oversized mail is refused before it is read (declared size), and while streaming (no size declared)
    big = b"x" * (api.INBOUND_MAX_BYTES + 1)
    assert anon.post("/api/alerts/inbound", content=big,
                     headers={"content-type": "message/rfc822", "x-inbound-secret": "s3cret"}).status_code == 413

    def chunks():
        for _ in range(4):
            yield b"y" * 1_000_000

    assert anon.post("/api/alerts/inbound", content=chunks(),
                     headers={"content-type": "message/rfc822", "x-inbound-secret": "s3cret"}).status_code == 413


def test_mailgun_style_and_gmail_confirmation(client, monkeypatch):
    monkeypatch.setenv("INBOUND_EMAIL_DOMAIN", "jobs.example.com")
    monkeypatch.setenv("INBOUND_EMAIL_SECRET", "s3cret")
    addr = client.get("/api/alerts").json()["address"]
    body = ("<p>Confirmation code: 123456789</p><a href='https://mail-settings.google.com/mail/vf-%5BANGjdJ%5D-abc'>"
            "confirm</a>")
    form = {"recipient": addr, "subject": "(#123456789) Gmail Forwarding Confirmation - Receive Mail from a@x.com",
            "body-html": body}
    # Mailgun/Postmark: HTTP Basic auth (https://inbound:SECRET@host/...). The secret in the URL is refused.
    assert TestClient(api.app).post("/api/alerts/inbound?secret=s3cret", data=form).status_code == 403
    r = TestClient(api.app).post("/api/alerts/inbound", data=form, auth=("inbound", "s3cret"))
    assert r.json()["ok"]
    rec = client.get("/api/alerts").json()["recent"][0]
    assert rec["confirmation"].startswith("https://mail-settings.google.com/mail/")
