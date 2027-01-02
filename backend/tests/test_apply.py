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
    assert (s["first_name"], s["last_name"], s["email"]) == ("Asha", "Rao", "asha@example.com")  # the resume's, not the login's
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


def test_the_login_email_is_used_when_the_resume_has_none():
    assert apply.suggest("Asha", "k@x.com", {}, "Asha Rao\nReact developer")["email"] == "k@x.com"
    assert apply.suggest("Asha", "k@x.com", {}, "Email:asha.r@mail.co.in, Pune")["email"] == "asha.r@mail.co.in"


def test_a_half_filled_profile_still_gives_the_form_name_and_email(client):
    client.put("/api/apply/profile", json={"city": "Pune", "notice_period_days": 30})
    body = {"resume": "master", "page_url": "https://acme.com/careers/dev"}
    p = client.post(f"/api/jobs/{new_job()}/apply/fill", json=body).json()["profile"]
    assert (p["first_name"], p["last_name"], p["email"], p["phone"], p["city"]) == ("Asha", "Rao", "asha@example.com", "+91 98765 43210", "Pune")
    assert client.get("/api/apply/profile").json()["profile"]["email"] == ""  # used, not saved
    client.put("/api/apply/profile", json={"first_name": "Aisha", "email": "own@x.com"})
    p = client.post(f"/api/jobs/{new_job()}/apply/fill", json=body).json()["profile"]
    assert (p["first_name"], p["last_name"], p["email"]) == ("Aisha", "", "own@x.com")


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


def _long_resume(jobs: int) -> dict:
    b = "Built and shipped a payments dashboard in React and TypeScript used by 40,000 merchants, cutting support tickets by 30%."
    job = {"title": "Senior Software Engineer", "company": "Acme", "location": "Pune", "start": "2022", "end": "Present",
           "bullets": [b] * 4}
    return {**TAILORED, "summary": b * 2, "experience": [job] * jobs}


def test_every_font_and_template_prints_real_text():
    """The 3 resume fonts in the 3 layouts: real text an ATS reads, ₹ included (Noto fills any missing sign)."""
    for tpl in ("classic", "modern", "compact"):
        for font in ("newsreader", "jakarta", "geist"):
            text = text_of(pdf.resume_pdf(TAILORED, tpl, font))
            assert "SDE 2 · Acme" in text and "₹" in text, (tpl, font)
    assert pdf.normalize_font("poppins", "modern") == "jakarta"  # an old pick falls back to the layout's own font


def test_fit_on_one_page_or_keep_pages():
    """A resume a little over a page fits one page when asked (space, then lines, then text, never body under
    MIN_BODY); "keep pages" leaves it at normal size; a far longer one never shrinks and says it didn't fit."""
    r = _long_resume(5)
    _, pages, fitted = pdf.resume_pdf_info(r, one_page=False)
    assert pages == 2 and not fitted
    _, pages, fitted = pdf.resume_pdf_info(r, one_page=True)
    assert pages == 1 and fitted
    _, pages, fitted = pdf.resume_pdf_info(_long_resume(12), one_page=True)
    assert pages > 1 and not fitted
    assert all(pdf.TYPE["body"][0] * s[2] >= pdf.MIN_BODY - 1e-6 for s in pdf.FIT_STEPS)


def test_extension_preview_uses_the_pdf_type_system():
    """The extension preview (panel.js) copies agent/pdf.py's numbers: sizes, line heights, space, fit steps."""
    import json
    import re
    from pathlib import Path
    js = (Path(__file__).resolve().parents[2] / "frontend" / "extension" / "panel.js").read_text(encoding="utf-8")

    def const(name: str):
        m = re.search(rf"const {name} = (.+?);\n", js)
        assert m, name
        return json.loads(re.sub(r"(\w+):", r'"\1":', m.group(1)))

    assert const("PDF_TYPE") == {k: list(v) for k, v in pdf.TYPE.items()}
    assert const("PDF_SPACE") == pdf.SPACE
    assert const("PDF_FIT_STEPS") == [list(s) for s in pdf.FIT_STEPS]
    assert const("PDF_FONT_FACTOR") == {k: v[4] for k, v in pdf.FONT_SETS.items() if k != "noto"}
    assert const("PDF_MIN_BODY") == pdf.MIN_BODY
    compact = const("PDF_COMPACT")
    assert compact == {"size": pdf.COMPACT["size"], "lead": pdf.COMPACT["lead"], "space": pdf.COMPACT["space"],
                       "x": pdf.COMPACT["x"], "y": pdf.COMPACT["y"]}


def test_website_preview_uses_the_pdf_type_system():
    """The website preview (lib/resumeType.ts) copies agent/pdf.py's numbers too, so it looks like the PDF."""
    import re
    from pathlib import Path
    ts = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "resumeType.ts").read_text(encoding="utf-8")

    def block(name: str) -> str:
        m = re.search(rf"export const {name}[^=]*= (.+?);\n", ts, re.S)
        assert m, name
        return m.group(1)

    def nums(text: str) -> list[float]:
        return [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", text)]

    type_ts = dict(re.findall(r"(\w+): \[([^\]]+)\]", block("RESUME_TYPE")))
    assert {k: nums(v) for k, v in type_ts.items()} == {k: list(v) for k, v in pdf.TYPE.items()}
    space_ts = dict(re.findall(r"(\w+): (-?[\d.]+)", block("RESUME_SPACE")))
    assert {k: float(v) for k, v in space_ts.items()} == pdf.SPACE
    assert nums(block("RESUME_FIT_STEPS")) == [x for s in pdf.FIT_STEPS for x in s]
    assert nums(block("RESUME_COMPACT")) == [pdf.COMPACT[k] for k in ("size", "lead", "space", "x", "y")]
    assert nums(block("RESUME_MARGIN")) == [pdf.MARGIN["x"], pdf.MARGIN["y"]]
    assert nums(block("RESUME_MIN_BODY")) == [pdf.MIN_BODY]
    assert nums(block("RESUME_BULLET_INDENT")) == [pdf.BULLET_INDENT]
    factor = dict(re.findall(r"(\w+): ([\d.]+)", block("RESUME_FONT_FACTOR")))
    assert {k: float(v) for k, v in factor.items()} == {k: v[4] for k, v in pdf.FONT_SETS.items() if k != "noto"}
    tpl = dict(re.findall(r'(\w+): "(\w+)"', block("RESUME_TEMPLATE_FONT")))
    assert {k: v for k, v in tpl.items() if k != "skills"} == pdf.TEMPLATE_FONT


@pytest.mark.parametrize("place, city, state, country", [
    ("Pune, Maharashtra", "Pune", "Maharashtra", "India"),  # the state used to go in as the country
    ("Pune, Maharashtra, India", "Pune", "Maharashtra", "India"),
    ("Dubai, UAE", "Dubai", "", "UAE"),
    ("Pune", "Pune", "", "India"),
])
def test_suggest_tells_a_state_from_a_country(place, city, state, country):
    s = apply.suggest("Asha", "a@b.com", {}, "", {"contact": {"location": place}})
    assert (s["city"], s["state"], s["country"]) == (city, state, country)


def test_suggest_never_pairs_a_city_with_another_citys_state():
    s = apply.suggest("Asha", "a@b.com", {"search": {"locations": ["Bengaluru"]}}, "", {"contact": {"location": "Pune, Maharashtra"}})
    assert (s["city"], s["state"], s["country"]) == ("Bengaluru", "", "India")


def test_extension_setup_asks_every_apply_profile_field():
    """A field the panel's setup leaves out stays empty on every form, and nobody is told."""
    from pathlib import Path
    js = (Path(__file__).parents[2] / "frontend/extension/panel.js").read_text(encoding="utf-8")
    texts = js.split("const SETUP_TEXTS = ")[1].split("\n")[0]
    yes_no = js.split("const SETUP_YES_NO = ")[1].split("\n")[0]
    assert [k for k in apply.FIELDS if f'"{k}"' not in texts + yes_no] == []
