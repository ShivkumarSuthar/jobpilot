"""Phase 3 of filling application forms: heavy portals (Workday & co.) on the server side, and the results report
by what was sent: resume version, cover letter, application system, AI answers (agent/funnel.py)."""
import pytest
from fastapi.testclient import TestClient

from agent import api, apply, db, security
from agent.sources import Job

RESUME_V1 = "Asha Rao\nSUMMARY\nReact developer building web apps for fintech teams.\nEXPERIENCE\n- Built dashboards in React\n" * 2
RESUME_V2 = "Asha Rao\nSUMMARY\nSenior React developer leading payments frontends.\nEXPERIENCE\n- Led a team of four\n" * 2
TAILORED = {"name": "Asha", "headline": "", "contact": {}, "summary": "x", "skills": [], "experience": [], "projects": [],
            "education": [], "certifications": [], "other_sections": [], "notes": {}}


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha Rao", "email": "k@x.com", "password": "password123"}).status_code == 200
    assert c.put("/api/resume", json={"text": RESUME_V1}).status_code == 200
    return c


def uid() -> int:
    return db.user_by_email(db.connect(), "k@x.com")["id"]


def applied_job(client, n: int, *, resume: str, site: str, cover: bool = False, replied: bool = False, ai: int = 0) -> int:
    conn = db.connect()
    job_id = db.insert_job(conn, uid(), Job("t", str(n), f"Role {n}", f"Co {n}", "Pune", f"https://x/{n}", "react"), [])
    db.save_job_doc(conn, uid(), job_id, "tailored_resume", TAILORED)
    if cover:
        db.save_job_doc(conn, uid(), job_id, "cover_letter", "Dear Hiring Manager,\n\nHi.")
    app_id = client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": resume, "page_url": f"https://{site}/apply", "cover_letter": cover}).json()["application_id"]
    client.post(f"/api/jobs/{job_id}/applications/{app_id}/filled", json={"fields": 5, "resume_attached": True, "cover_letter_attached": cover, "by_ai": ai})
    assert client.post(f"/api/jobs/{job_id}/applications/{app_id}/submitted", json={}).json()["status"] == "applied"
    if replied:
        client.post(f"/api/jobs/{job_id}/replied", json={"replied": True})
    return job_id


def breakdown(client, bid: str) -> dict:
    b = next((x for x in client.get("/api/stats/funnel").json()["breakdowns"] if x["id"] == bid), None)
    return {r["label"]: (r["applied"], r["replied"]) for r in b["rows"]} if b else {}


def test_report_by_what_was_sent(client):
    applied_job(client, 1, resume="tailored", site="acme.wd3.myworkdayjobs.com", cover=True, replied=True, ai=2)
    applied_job(client, 2, resume="tailored", site="boards.greenhouse.io", replied=True)
    applied_job(client, 3, resume="master", site="boards.greenhouse.io")
    client.put("/api/resume", json={"text": RESUME_V2})  # the main resume changed: a new version
    applied_job(client, 4, resume="master", site="careers.globex.com", replied=True)
    # One job applied by hand, without the extension.
    conn = db.connect()
    manual = db.insert_job(conn, uid(), Job("t", "9", "Role 9", "Co 9", "Pune", "https://x/9", "react"), [])
    db.set_status(conn, uid(), manual, "applied")

    versions = breakdown(client, "resume_version")
    assert versions["Tailored for the job"] == (2, 2)
    mains = {k.split(" (")[0]: v for k, v in versions.items() if k.startswith("Main resume v")}
    assert mains == {"Main resume v1": (1, 0), "Main resume v2": (1, 1)}  # two versions of the main resume, told apart
    assert versions["Applied without the extension"] == (1, 0)
    assert breakdown(client, "cover_letter") == {"With a cover letter": (1, 1), "Without a cover letter": (3, 2)}
    assert breakdown(client, "ats") == {"Greenhouse": (2, 1), "Workday": (1, 1), "Company careers page": (1, 1)}
    assert breakdown(client, "ai_answers") == {"Some answers written by AI": (1, 1), "No AI answers": (3, 2)}


def test_no_extension_breakdowns_without_extension_use(client):
    conn = db.connect()
    j = db.insert_job(conn, uid(), Job("t", "1", "Role", "Co", "Pune", "https://x/1", "react"), [])
    db.set_status(conn, uid(), j, "applied")
    ids = {b["id"] for b in client.get("/api/stats/funnel").json()["breakdowns"]}
    assert not ids & {"resume_version", "cover_letter", "ats", "ai_answers"}


def test_unsubmitted_forms_dont_count(client):
    conn = db.connect()
    j = db.insert_job(conn, uid(), Job("t", "1", "Role", "Co", "Pune", "https://x/1", "react"), [])
    client.post(f"/api/jobs/{j}/apply/fill", json={"resume": "master", "page_url": "https://jobs.lever.co/x"})
    db.set_status(conn, uid(), j, "applied")  # applied by hand after filling, never submitted via the form
    assert breakdown(client, "resume_version") == {}


def test_application_system_names():
    assert apply.ats_of("acme.wd3.myworkdayjobs.com") == "Workday"
    assert apply.ats_of("careers-acme.icims.com") == "iCIMS"
    assert apply.ats_of("acme.taleo.net") == "Taleo"
    assert apply.ats_of("career5.successfactors.eu") == "SuccessFactors"
    assert apply.ats_of("www.linkedin.com") == "LinkedIn Easy Apply"
    assert apply.ats_of("in.indeed.com") == "Indeed"
    assert apply.ats_of("careers.acme.in") == "Company careers page"
    assert apply.ats_of("") == "Unknown"


def test_address_fields_and_pin_code(client):
    ok = {"first_name": "Asha", "address_line": "Flat 12, MG Road", "state": "Maharashtra", "postal_code": "411038"}
    assert client.put("/api/apply/profile", json=ok).json()["profile"]["postal_code"] == "411038"
    assert client.put("/api/apply/profile", json={**ok, "postal_code": "41#1"}).status_code == 400


def test_custom_dropdown_questions_match_saved_answers(client):
    conn = db.connect()
    j = db.insert_job(conn, uid(), Job("t", "1", "Role", "Acme", "Pune", "https://x/1", "react"), [])
    client.post(f"/api/jobs/{j}/apply/remember", json={"items": [{"question": "How did you hear about us?", "answer": "LinkedIn", "kind": "select"}]})
    q = {"ref": "a", "question": "How did you hear about us?", "kind": "select", "options": []}
    # A plain select with no options listed: nothing to check the answer against, so nothing is filled...
    assert client.post(f"/api/jobs/{j}/apply/match", json={"questions": [q]}).json()["answers"] == []
    # ...but a custom dropdown (options show only when opened) gets the answer; the page picks the option.
    got = client.post(f"/api/jobs/{j}/apply/match", json={"questions": [{**q, "custom": True}]}).json()["answers"]
    assert got[0]["answer"] == "LinkedIn"
