"""Filling job application forms from the extension: Apply profile, the resume PDF that goes into the form, the
record of what was sent, and "submitted" marking the job Applied (agent/apply.py, agent/routes_apply.py, agent/pdf.py)."""
import base64
import io
import json

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from agent import api, apply, db, pdf, security
from agent.sources import Job

RESUME = ("Asha Rao\nasha@example.com | +91 98765 43210 | linkedin.com/in/asha-r | github.com/asharao\n"
          "SUMMARY\nReact developer with 4 years building web apps.\nEXPERIENCE\n- Built a payments dashboard in React\n")
TAILORED = {"name": "Asha Rao", "headline": "Frontend Engineer",
            "contact": {"email": "asha@example.com", "phone": "+91 98765 43210", "location": "Pune", "links": []},
            "summary": "React developer, ₹ savings expert.", "skills": [{"group": "Frontend", "items": ["React", "TypeScript"]}],
            "experience": [{"title": "SDE 2", "company": "Acme", "location": "Pune", "start": "2022", "end": "Present",
                            "bullets": ["Built a payments dashboard"]}],
            "projects": [], "education": [], "certifications": [], "other_sections": [], "notes": {}}


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha Rao", "email": "k@x.com", "password": "password123"}).status_code == 200
    assert c.put("/api/resume", json={"text": RESUME}).status_code == 200
    return c


def new_job(tailored: bool = True, status: str = "shortlisted") -> int:
    conn = db.connect()
    uid = db.user_by_email(conn, "k@x.com")["id"]
    job_id = db.insert_job(conn, uid, Job("t", "1", "Frontend Engineer", "Acme Corp", "Pune", "https://jobs.lever.co/acme/1", "react"), [])
    if tailored:
        db.save_job_doc(conn, uid, job_id, "tailored_resume", TAILORED)
    db.set_status(conn, uid, job_id, status)
    return job_id


def text_of(data: bytes) -> str:
    return "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(data)).pages)


# ------------------------------------------------------------------ PDFs
def test_tailored_resume_pdf_is_real_text():
    text = text_of(pdf.resume_pdf(TAILORED))
    assert "Asha Rao" in text and "SDE 2 · Acme" in text and "Built a payments dashboard" in text
    assert "₹ savings" in text  # embedded Unicode fonts: ₹ prints as written


def test_hindi_and_links_in_resume_pdf():
    r = {**TAILORED, "name": "Asha Rao (आशा राव)", "summary": "मैंने टीम का नेतृत्व किया।",
         "contact": {**TAILORED["contact"], "links": ["linkedin.com/in/asha"]}}
    data = pdf.resume_pdf(r)
    text = text_of(data)
    assert "आशा राव" in text and "नेतृत्व" in text
    links = [a.get_object()["/A"]["/URI"] for a in PdfReader(io.BytesIO(data)).pages[0].get("/Annots", [])]
    assert "mailto:asha@example.com" in links and "https://linkedin.com/in/asha" in links


def test_title_is_read_before_its_dates():
    text = text_of(pdf.resume_pdf(TAILORED))
    assert text.index("SDE 2 · Acme") < text.index("2022")  # "Role · Company", dates after it


def test_long_resume_breaks_into_pages():
    long = {**TAILORED, "experience": TAILORED["experience"] * 40}
    assert len(PdfReader(io.BytesIO(pdf.resume_pdf(long))).pages) > 1


def test_master_resume_pdf():
    text = text_of(pdf.text_pdf("Asha Rao", RESUME))
    assert "SUMMARY" in text and "Built a payments dashboard in React" in text


# ------------------------------------------------------------------ profile
def test_profile_suggestions_come_from_account_and_resume(client):
    d = client.get("/api/apply/profile").json()
    s = d["suggested"]
    assert (s["first_name"], s["last_name"], s["email"]) == ("Asha", "Rao", "k@x.com")
    assert s["phone"] == "+91 98765 43210"
    assert s["linkedin"] == "https://linkedin.com/in/asha-r" and s["github"] == "https://github.com/asharao"
    assert d["saved"] is False and "phone" in d["missing"]
    assert "gender" not in d["fields"] and "date_of_birth" not in d["fields"]  # sensitive fields don't exist


def test_profile_save_and_validation(client):
    ok = {"first_name": "Asha", "last_name": "P", "email": "k@x.com", "phone": "+91 98765 43210", "city": "Pune",
          "experience_years": "4.5", "notice_period_days": 30, "linkedin": "linkedin.com/in/asha", "relocate": "yes",
          "gender": "should be dropped"}
    r = client.put("/api/apply/profile", json=ok)
    assert r.status_code == 200, r.text
    p = r.json()["profile"]
    assert p["experience_years"] == 4.5 and p["notice_period_days"] == 30 and p["linkedin"] == "https://linkedin.com/in/asha"
    assert "gender" not in p and r.json()["missing"] == []
    assert client.get("/api/apply/profile").json()["profile"]["city"] == "Pune"
    for bad in ({"email": "nope"}, {"phone": "call me"}, {"experience_years": 99}, {"relocate": "maybe"}):
        assert client.put("/api/apply/profile", json={**ok, **bad}).status_code == 400


# ------------------------------------------------------------------ filling a form
def test_fill_returns_tailored_pdf_and_records_it(client):
    client.put("/api/apply/profile", json={"first_name": "Asha", "last_name": "Rao", "email": "k@x.com"})
    job_id = new_job()
    r = client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "tailored", "page_url": "https://jobs.lever.co/acme/1/apply"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["resume"]["file_name"] == "Asha_Rao_Resume_Acme_Corp.pdf"
    assert "Frontend Engineer" in text_of(base64.b64decode(d["resume"]["pdf_base64"]))
    assert d["profile"]["first_name"] == "Asha"
    app_id = d["application_id"]
    assert client.post(f"/api/jobs/{job_id}/applications/{app_id}/filled", json={"fields": 9, "resume_attached": True}).status_code == 200
    rows = client.get(f"/api/jobs/{job_id}/applications").json()
    assert rows[0]["site"] == "jobs.lever.co" and rows[0]["fields_filled"] == 9 and rows[0]["resume_attached"] is True
    assert rows[0]["submitted_at"] is None
    # The exact file stays downloadable, even after the job's tailored resume changes.
    conn = db.connect()
    db.save_job_doc(conn, db.user_by_email(conn, "k@x.com")["id"], job_id, "tailored_resume", {**TAILORED, "headline": "Changed"})
    f = client.get(f"/api/jobs/{job_id}/applications/{app_id}/file")
    assert f.headers["content-type"] == "application/pdf" and "Frontend Engineer" in text_of(f.content)


def test_fill_with_main_resume_and_no_tailored(client):
    job_id = new_job(tailored=False)
    assert client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "tailored"}).status_code == 400
    r = client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "master"})
    assert r.status_code == 200 and r.json()["resume"]["file_name"] == "Asha_Rao_Resume.pdf"
    assert "payments dashboard" in text_of(base64.b64decode(r.json()["resume"]["pdf_base64"]))


def test_submitted_marks_applied_and_undo_restores(client):
    job_id = new_job()
    app_id = client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "tailored"}).json()["application_id"]
    r = client.post(f"/api/jobs/{job_id}/applications/{app_id}/submitted", json={}).json()
    assert r == {"status": "applied", "previous_status": "shortlisted", "changed": True}
    assert client.get(f"/api/jobs/{job_id}").json()["status"] == "applied"
    assert client.get(f"/api/jobs/{job_id}/applications").json()[0]["submitted_at"]
    r = client.post(f"/api/jobs/{job_id}/applications/{app_id}/submitted", json={"undo": True, "previous": "shortlisted"}).json()
    assert r["status"] == "shortlisted"
    assert client.get(f"/api/jobs/{job_id}/applications").json()[0]["submitted_at"] is None


def test_submitted_never_moves_a_job_back(client):
    job_id = new_job(status="interview")
    app_id = client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "tailored"}).json()["application_id"]
    r = client.post(f"/api/jobs/{job_id}/applications/{app_id}/submitted", json={}).json()
    assert r["status"] == "interview" and r["changed"] is False


def test_other_users_cant_see_applications(client):
    job_id = new_job()
    app_id = client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "tailored"}).json()["application_id"]
    other = TestClient(api.app)
    other.post("/api/auth/signup", json={"name": "Eve", "email": "eve@x.com", "password": "password123"})
    assert other.get(f"/api/jobs/{job_id}/applications/{app_id}/file").status_code == 404
    assert other.post(f"/api/jobs/{job_id}/applications/{app_id}/submitted", json={}).status_code == 404


def test_export_includes_apply_data(client):
    client.put("/api/apply/profile", json={"first_name": "Asha"})
    job_id = new_job()
    client.post(f"/api/jobs/{job_id}/apply/fill", json={"resume": "tailored"})
    data = json.loads(client.get("/api/account/export").content)
    assert json.loads(data["apply_profile"][0]["data"])["first_name"] == "Asha"
    assert data["applications"][0]["file_name"].endswith(".pdf")


def test_file_name_is_safe():
    assert apply.file_name({"first_name": "Ānand", "last_name": "O'Neil"}, "", "Foo/Bar, Inc.") == "Anand_O_Neil_Resume_Foo_Bar_Inc.pdf"
