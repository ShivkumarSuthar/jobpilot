import json
from datetime import datetime, timedelta
from email import message_from_bytes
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
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "A", "email": "a@x.com", "password": "password123"})
    return c


@pytest.fixture()
def signed(monkeypatch):
    """Every test email carries its sender's own signature, unless the test says otherwise."""
    monkeypatch.setattr(alerts, "_signed_by", lambda raw: [str(message_from_bytes(raw)["From"]).rpartition("@")[2].strip("> ")])


def test_import_keeps_what_was_pasted_and_opens_no_page(client, monkeypatch):
    monkeypatch.setattr(jobpage, "read", lambda url: pytest.fail("our server must not open the portals"))
    r = client.post("/api/alerts/import", json={"html": LINKEDIN + NAUKRI}).json()
    assert r == {"found": 4, "added": 4, "duplicates": 0, "left_out": 0}
    jobs = {j["title"]: j for j in client.get("/api/jobs").json()}
    assert jobs["Frontend Developer"]["source"] == "alert"
    full = client.get(f"/api/jobs/{jobs['React Developer']['id']}").json()
    assert "open the link" in full["description"] and full["status"] == "new" and full["score"] is None
    again = client.post("/api/alerts/import", json={"html": LINKEDIN + NAUKRI}).json()
    assert again["added"] == 0 and again["duplicates"] == 4


def test_import_without_links_explains(client):
    r = client.post("/api/alerts/import", json={"text": "Hi, here are some jobs for you"})
    assert r.status_code == 422 and "Paste the whole alert" in r.json()["detail"]


def test_eml_upload(client):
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


def test_inbound_webhook(client, monkeypatch, signed):
    monkeypatch.setenv("INBOUND_EMAIL_DOMAIN", "jobs.example.com")
    monkeypatch.setenv("INBOUND_EMAIL_SECRET", "s3cret")
    addr = client.get("/api/alerts").json()["address"]
    msg = EmailMessage()
    msg["From"] = "LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>"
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
    form = {"recipient": addr, "from": "Gmail Team <forwarding-noreply@google.com>", "subject": "(#123456789) Gmail Forwarding Confirmation - Receive Mail from a@x.com",
            "body-html": body}
    # Mailgun/Postmark: HTTP Basic auth (https://inbound:SECRET@host/...). The secret in the URL is refused.
    assert TestClient(api.app).post("/api/alerts/inbound?secret=s3cret", data=form).status_code == 403
    r = TestClient(api.app).post("/api/alerts/inbound", data=form, auth=("inbound", "s3cret"))
    assert r.json()["ok"]
    rec = client.get("/api/alerts").json()["recent"][0]
    assert rec["confirmation"].startswith("https://mail-settings.google.com/mail/")


# ---------------------------------------------------------------- mail that comes by itself
CFG = {"search": {"keywords": ["UI Developer", "React Developer"], "locations": ["Jaipur"], "remote_ok": True,
                  "remote_allowed_regions": ["india"], "skills": ["React", "JavaScript"], "title_exclude": [],
                  "title_must_include": ["ui developer", "react developer", "developer", "engineer"]},
       "profile": {"experience_years": 4}}


def item(title, place="Jaipur, Rajasthan, India", url="https://www.linkedin.com/jobs/view/4000000001"):
    return {"site": "LinkedIn", "url": url, "title": title, "company": "Acme", "location": place}


@pytest.mark.parametrize("what, why", [
    (item("UI Developer"), ""), (item("React.js Developer"), ""), (item("UI Developer II"), ""),
    (item("Software Engineer"), ""),                       # says nothing against it
    (item("UI Developer", ""), ""), (item("UI Developer", "India"), ""), (item("UI Developer", "India (Remote)"), ""),
    (item("Java Developer"), "role"), (item("Data Entry Operator"), "role"), (item("Sales Executive"), "role"),
    (item("UI Developer", "Pune, Maharashtra, India"), "place"), (item("UI Developer", "United States (Remote)"), "place"),
    (item("Principal UI Developer"), "level"),
    (item("UI Developer", url="https://www.naukri.com/job-listings-ui-developer-acme-jaipur-8-to-12-years-201124012345"), "level"),
    (item("UI Developer", url="https://www.naukri.com/job-listings-ui-developer-acme-jaipur-3-to-5-years-201124012345"), ""),
])
def test_only_jobs_for_this_user(what, why):
    assert alerts.left_out_for(what, CFG) == why


def test_plan_comes_from_the_details():
    p = alerts.plan(CFG)
    assert p["alerts"]["linkedin"] == [{"role": "UI Developer", "place": "Jaipur", "remote": False}, {"role": "React Developer", "place": "Jaipur", "remote": False},
                                       {"role": "UI Developer", "place": "India", "remote": True}, {"role": "React Developer", "place": "India", "remote": True}]
    assert p["alerts"]["naukri"][0] == {"role": "UI Developer", "place": "Jaipur", "remote": False} and len(p["alerts"]["indeed"]) == 3
    assert alerts.plan({"search": {"keywords": ["Accountant"]}})["alerts"]["linkedin"] == [{"role": "Accountant", "place": "India", "remote": False}]
    assert alerts.plan({})["alerts"] == {"linkedin": [], "naukri": [], "indeed": []}


def mail(frm="LinkedIn <jobalerts-noreply@linkedin.com>", html=LINKEDIN, subject="Jobs", to="a@x.com"):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = frm, to, subject
    m.add_alternative(html, subtype="html")
    return m.as_bytes()


@pytest.fixture()
def post(client, monkeypatch):
    monkeypatch.setenv("INBOUND_EMAIL_DOMAIN", "in.example.com")
    monkeypatch.setenv("INBOUND_EMAIL_SECRET", "s3cret")
    addr = client.get("/api/alerts").json()["address"]
    cfg = client.get("/api/config").json()
    cfg["search"] = {**cfg["search"], **CFG["search"], "locations": ["Bengaluru"]}
    cfg["profile"]["experience_years"] = 4
    assert client.put("/api/config", json=cfg).status_code == 200
    # forwarded by Gmail: "To" is still the user's own address, the Worker says where it went
    return lambda raw: TestClient(api.app).post("/api/alerts/inbound", content=raw, headers={
        "content-type": "message/rfc822", "x-inbound-secret": "s3cret", "x-recipient": addr})


def test_forwarded_alert_is_sifted_and_counted(client, post, signed):
    r = post(mail()).json()
    assert r == {"ok": True, "found": 2, "added": 1, "duplicates": 0, "left_out": 1}  # Pune isn't their city
    assert [j["title"] for j in client.get("/api/jobs").json()] == ["Frontend Developer"]
    s = client.get("/api/alerts").json()
    assert s["gmail"]["state"] == "working" and s["sites"]["linkedin"]["week"] == 1 and s["sites"]["linkedin"]["state"] == "on"
    assert s["sites"]["naukri"]["state"] == "" and "naukri.com" in s["from"]


def test_only_the_portals_themselves_get_in(client, post, monkeypatch):
    assert post(mail()).json() == {"ok": False, "reason": "not a job alert"}                 # "From" alone is no proof
    monkeypatch.setattr(alerts, "_signed_by", lambda raw: ["evil.com"])
    assert post(mail()).json()["ok"] is False
    monkeypatch.setattr(alerts, "_signed_by", lambda raw: ["evil.com", "e.linkedin.com"])
    assert post(mail("x@notlinkedin.com")).json()["ok"] is False
    assert post(mail("friend@gmail.com")).json()["ok"] is False
    assert post(mail()).json()["ok"] is True

    def no_dns(raw):
        raise alerts.CantCheckNow("timeout")
    monkeypatch.setattr(alerts, "_signed_by", no_dns)
    assert post(mail()).status_code == 503                                                  # brought again later, not lost
    assert len(client.get("/api/alerts").json()["recent"]) == 1


def test_signature_is_really_checked(monkeypatch):
    import dkim
    import dns.resolver
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    import base64
    key = rsa.generate_private_key(65537, 2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption())
    pub = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo))

    class Txt:
        strings = [b"v=DKIM1; k=rsa; p=" + pub[:200], pub[200:]]

    def resolve(name, kind, lifetime=5):
        if name.rstrip(".") != "s1._domainkey.linkedin.com":
            raise dns.resolver.NXDOMAIN()
        return [Txt()]
    monkeypatch.setattr(dns.resolver, "resolve", resolve)
    raw = mail().replace(b"\n", b"\r\n")
    ok = dkim.sign(raw, b"s1", b"linkedin.com", pem, include_headers=[b"from", b"to", b"subject"]) + raw
    assert alerts.sender(ok) == "linkedin"
    assert alerts.sender(ok.replace(b"Razorpay", b"Scamcorp")) == ""
    other = dkim.sign(raw, b"s1", b"evil.com", pem, include_headers=[b"from"]) + raw
    assert alerts.sender(other) == "" and alerts.sender(raw) == ""
    # Gmail's forward adds lines on top and another signature: the portal's own still counts
    assert alerts.sender(b"X-Forwarded-To: alerts+aa@in.example.com\r\nDKIM-Signature: v=1; broken\r\n" + ok) == "linkedin"


def test_gmails_question_and_stop(client, post, signed):
    html = ("<p>Click the link to confirm:</p><a href='https://mail-settings.google.com/mail/vf-%5BANGjdJ%5D-" + "a" * 120 + "'>x</a>")
    ask = "Gmail Forwarding Confirmation - Receive Mail from a@x.com"
    assert post(mail("friend@gmail.com", html, ask)).json()["ok"] is False                   # only Google itself
    assert post(mail("Gmail Team <forwarding-noreply@google.com>", html, ask)).json()["ok"]
    g = client.get("/api/alerts").json()["gmail"]
    assert g["confirm"].endswith("a" * 120) and g["state"] == ""                            # asked, not connected
    assert client.post("/api/alerts/setup", json={"part": "gmail", "state": "on"}).json()["gmail"]["state"] == "on"
    assert post(mail()).json()["ok"]
    client.post("/api/alerts/setup", json={"part": "gmail", "state": "off"})
    assert post(mail()).json() == {"ok": False, "reason": "stopped"}
    assert client.get("/api/alerts").json()["gmail"]["state"] == "off"
    assert client.post("/api/alerts/setup", json={"part": "monster", "state": "on"}).status_code == 422


def test_says_when_a_portal_is_quiet_or_sends_wrong_jobs(client, post, signed):
    uid = client.get("/api/auth/me").json()["id"]
    with db.connect() as conn:
        old = (datetime.now() - timedelta(days=9)).isoformat(timespec="seconds")
        conn.execute("UPDATE users SET alert_setup = ? WHERE id = ?",
                     (json.dumps({k: {"state": "on", "at": old} for k in ("naukri", "linkedin", "gmail")}), uid))
        conn.execute("INSERT INTO alert_inbox (user_id, received_at, subject, found, added, left_out, site) VALUES (?,?,?,?,?,?,?)",
                     (uid, (datetime.now() - timedelta(minutes=1)).isoformat(timespec="seconds"), "x", 12, 2, 10, "linkedin"))
        conn.commit()
        s = alerts.setup_status(conn, uid)["sites"]
        assert s["naukri"]["quiet"] and not s["linkedin"]["quiet"] and not s["indeed"]["quiet"]
        assert s["linkedin"]["wrong"] == {"out": 10, "of": 12} and s["naukri"]["wrong"] is None
        alerts.setup_note(conn, uid, "linkedin", "on")  # put right just now: judged afresh
        assert alerts.setup_status(conn, uid, datetime.now() + timedelta(seconds=2))["sites"]["linkedin"]["wrong"] is None


def test_admin_hears_when_a_portals_mails_cant_be_read(client, post, signed):
    def told():
        with db.connect() as conn:
            return conn.execute("SELECT COUNT(*) FROM notifications WHERE kind = 'admin_alerts'").fetchone()[0]
    for n in (0, 0, 1):
        assert post(mail(html="<p>New look, no links</p>")).json()["found"] == 0
        assert told() == n
    post(mail())
    assert told() == 0
