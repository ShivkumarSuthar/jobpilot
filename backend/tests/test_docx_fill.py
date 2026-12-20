"""The user's own Word resume keeps its design; only the tailored words go in (agent/docx_fill.py)."""
import io

import pytest

docx = pytest.importorskip("docx")

from agent import docx_fill  # noqa: E402
from agent.resume import extract_text  # noqa: E402


def _word_resume() -> bytes:
    from docx.shared import Pt, RGBColor

    d = docx.Document()
    name = d.add_paragraph()
    run = name.add_run("Asha Verma")
    run.bold = True
    run.font.size = Pt(24)
    d.add_paragraph("Frontend Developer")
    d.add_paragraph("asha@example.com | +91 98765 43210 | Pune")
    d.add_heading("Summary", level=1)
    d.add_paragraph("Old summary line one.")
    d.add_paragraph("Old summary line two.")
    d.add_heading("Skills", level=1)
    sk = d.add_paragraph()
    lab = sk.add_run("Languages:")
    lab.bold = True
    sk.add_run(" Java, C")
    sk2 = d.add_paragraph()
    sk2.add_run("Tools:").bold = True
    sk2.add_run(" Eclipse")
    d.add_heading("Experience", level=1)
    d.add_paragraph("Software Engineer · Acme Corp    2021 – Present")
    for t in ("Old acme bullet 1", "Old acme bullet 2", "Old acme bullet 3"):
        p = d.add_paragraph(t, style="List Bullet")
        p.runs[0].font.color.rgb = RGBColor(0x33, 0x33, 0x33)
    d.add_paragraph("Intern · Beta Labs    2020")
    d.add_paragraph("Old beta bullet", style="List Bullet")
    d.add_heading("Education", level=1)
    d.add_paragraph("B.Tech, Pune University, 2020")
    out = io.BytesIO()
    d.save(out)
    return out.getvalue()


TAILORED = {
    "headline": "React Developer",
    "summary": "New summary for this job.",
    "skills": [{"group": "Languages", "items": ["TypeScript", "JavaScript"]}, {"group": "Tools", "items": ["Git"]},
               {"group": "Cloud", "items": ["AWS"]}],
    "experience": [
        {"title": "Intern", "company": "Beta Labs", "bullets": ["New beta 1", "New beta 2"]},
        {"title": "Software Engineer", "company": "Acme Corp", "bullets": ["New acme 1", "New acme 2"]},
    ],
}


def _paras(data: bytes):
    return docx.Document(io.BytesIO(data)).paragraphs


def test_word_upload_is_read_as_text():
    text = extract_text("resume.docx", _word_resume() + b"")
    assert "Asha Verma" in text and "• Old acme bullet 1" in text and "Languages: Java, C" in text


def test_tailored_words_go_into_the_users_own_file():
    out, report = docx_fill.fill(_word_resume(), TAILORED)
    texts = [p.text for p in _paras(out)]
    assert texts[0] == "Asha Verma" and texts[1] == "React Developer"
    assert "asha@example.com | +91 98765 43210 | Pune" in texts  # contact untouched
    assert "New summary for this job." in texts and "Old summary line two." not in texts
    # bullets matched by job, not by position; extra old bullets removed
    i = texts.index("Software Engineer · Acme Corp    2021 – Present")
    assert texts[i + 1: i + 3] == ["New acme 1", "New acme 2"] and "Old acme bullet 3" not in texts
    j = texts.index("Intern · Beta Labs    2020")
    assert texts[j + 1: j + 3] == ["New beta 1", "New beta 2"]
    assert "Languages: TypeScript, JavaScript" in texts and "Tools: Git" in texts and "Cloud: AWS" in texts
    assert "B.Tech, Pune University, 2020" in texts
    assert set(report["replaced"]) >= {"headline", "summary", "work experience bullets", "skills"}


def test_formatting_stays():
    out, _ = docx_fill.fill(_word_resume(), TAILORED)
    ps = _paras(out)
    name = ps[0]
    assert name.runs[0].bold and name.runs[0].font.size.pt == 24
    bullet = next(p for p in ps if p.text == "New acme 1")
    assert bullet.style.name == "List Bullet" and str(bullet.runs[0].font.color.rgb) == "333333"
    added = next(p for p in ps if p.text == "New beta 2")  # one more bullet than the file had: copies the last one
    assert added.style.name == "List Bullet"
    skills = next(p for p in ps if p.text.startswith("Languages:"))
    assert skills.runs[0].bold and not skills.runs[1].bold


def test_not_a_word_file():
    with pytest.raises(docx_fill.DocxError):
        docx_fill.fill(b"not a zip", TAILORED)


# ------------------------------------------------------------------ a PDF upload: its look read and redrawn
def _resume_dict():
    return {"name": "Asha Verma", "headline": "React Developer",
            "contact": {"email": "asha@example.com", "phone": "", "location": "Pune", "links": []},
            "summary": "Frontend developer with 4 years of React. " * 3,
            "skills": [{"group": "Languages", "items": ["TypeScript", "JavaScript"]}],
            "experience": [{"title": "Engineer", "company": "Acme", "location": "Pune", "start": "2021", "end": "Present",
                            "bullets": ["Built the payments page used by 2 lakh people every month."] * 4}],
            "projects": [], "education": [{"degree": "B.Tech", "school": "Pune University", "year": "2020", "details": ""}],
            "certifications": [], "other_sections": []}


def test_pdf_design_is_read_from_the_file():
    from agent import pdf, pdf_style

    src = pdf.resume_pdf(_resume_dict(), "classic", "geist")
    st = pdf_style.read(src)
    assert st["read"] and st["align"] == "C" and st["upper"] and st["rule"]
    assert st["body_family"] == "Geist" and abs(st["sizes"]["body"] - 10.0) < 0.6 and abs(st["sizes"]["name"] - 22) < 1
    left = pdf_style.read(pdf.resume_pdf(_resume_dict(), "compact", "jakarta"))
    assert left["align"] == "L" and left["body_family"] == "PlusJakartaSans"


def test_font_names_map_to_bundled_fonts():
    from agent.pdf_style import family_for, font_files

    assert family_for("ABCDEF+Calibri-Bold") == "Carlito" and family_for("TimesNewRomanPS-BoldMT") == "Tinos"
    assert family_for("ArialMT") == "Arimo" and family_for("Lato-Regular") == "Lato"
    assert family_for("SomeOddSerif-Book") == "Tinos" and family_for("Unknown-Regular") == "Arimo"
    for fam in ("Carlito", "Caladea", "Arimo", "Tinos", "Gelasio", "EBGaramond", "Lato", "Roboto", "OpenSans",
                "Montserrat", "Poppins", "Inter", "SourceSans3", "Merriweather", "Raleway", "DMSans", "Geist"):
        reg, bold = font_files(fam)
        assert reg.exists() and bold.exists(), fam


def test_own_pdf_design_draws_the_tailored_resume():
    from agent import pdf, pdf_style

    st = pdf_style.read(pdf.resume_pdf(_resume_dict(), "classic", "geist"))
    out, pages, fitted = pdf.resume_pdf_info(_resume_dict(), "original", None, True, style=st)
    assert out.startswith(b"%PDF") and pages == 1 and fitted and b"Geist" in out


# ------------------------------------------------------------------ the API
@pytest.fixture()
def client(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from agent import api, security

    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "U", "email": "word@x.com", "password": "password123"}).status_code == 200
    return c


def test_word_upload_gives_the_users_own_design(client, monkeypatch):
    from agent import docx_fill

    word = _word_resume()
    r = client.post("/api/resume", files={"file": ("cv.docx", word, docx_fill.DOCX_MIME)})
    assert r.status_code == 200, r.text
    assert client.get("/api/resume").json()["file_kind"] == "docx"
    body = {"resume": {**_resume_dict(), **TAILORED}, "template": "original"}
    d = client.post("/api/resume/docx", json=body)
    assert d.status_code == 200 and d.headers["content-disposition"].endswith('.docx"')
    assert "New acme 1" in [p.text for p in _paras(d.content)]
    monkeypatch.setattr(docx_fill, "soffice_path", lambda: None)  # no LibreOffice here: a clear 503, not a crash
    p = client.post("/api/resume/pdf", json=body)
    assert p.status_code == 503 and "Word" in p.json()["detail"]


def test_pdf_upload_gives_a_matching_design(client):
    from agent import pdf

    src = pdf.resume_pdf(_resume_dict(), "classic", "geist")
    assert client.post("/api/resume", files={"file": ("cv.pdf", src, "application/pdf")}).status_code == 200
    assert client.get("/api/resume").json()["file_kind"] == "pdf"
    r = client.post("/api/resume/pdf", json={"resume": _resume_dict(), "template": "original"})
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["x-resume-pages"] == "1"
    assert client.post("/api/resume/docx", json={"resume": _resume_dict()}).status_code == 400  # Word needs a Word upload
