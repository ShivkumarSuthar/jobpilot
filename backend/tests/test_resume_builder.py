"""Tests for Resume Builder (structured JSON, plain-text sync, heuristic import, 3 PDF templates, API)."""
import io

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from agent import api, db, pdf, resume_builder, security


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    return TestClient(api.app)


def signup(c: TestClient, email: str = "builder@x.com") -> TestClient:
    r = c.post("/api/auth/signup", json={"name": "Asha Rao", "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return c


SAMPLE_RESUME = {
    "name": "Asha Rao",
    "headline": "Full-Stack Developer — React, FastAPI",
    "contact": {
        "email": "asha@example.com",
        "phone": "+91 98765 43210",
        "location": "Bengaluru, India",
        "links": ["https://linkedin.com/in/asharao", "https://github.com/asharao"],
    },
    "summary": "Full-stack engineer with 3 years building SaaS web apps and APIs.",
    "skills": [
        {"group": "Frontend", "items": ["React", "TypeScript", "Next.js"]},
        {"group": "Backend", "items": ["Python", "FastAPI", "PostgreSQL"]},
    ],
    "experience": [
        {
            "title": "Software Engineer",
            "company": "Acme Tech",
            "location": "Bengaluru",
            "start": "Jan 2023",
            "end": "Present",
            "bullets": [
                "Built checkout service handling 40,000+ monthly orders and reduced latency by 35%.",
                "Led migration to FastAPI + PostgreSQL across 4 backend services.",
            ],
        }
    ],
    "projects": [
        {
            "name": "InvoiceFlow",
            "link": "https://github.com/asharao/invoiceflow",
            "tech": ["Next.js", "Python"],
            "bullets": ["Automated GST invoice PDFs saving ₹2L/year in ops overhead."],
        }
    ],
    "education": [
        {"degree": "B.Tech in Computer Science", "school": "NIT Surat", "year": "2022", "details": "CGPA 8.7/10"}
    ],
    "certifications": ["AWS Certified Developer – Associate"],
    "other_sections": [{"title": "Languages", "items": ["English", "Hindi"]}],
    "notes": {"keywords_used": [], "not_claimed": [], "changes": ""},
}


def test_resume_to_text_and_parse_roundtrip():
    text = resume_builder.resume_to_text(SAMPLE_RESUME)
    assert "Asha Rao" in text
    assert "Experience" in text
    assert "React, TypeScript, Next.js" in text

    parsed = resume_builder.parse_resume_text(text)
    assert parsed["name"] == "Asha Rao"
    assert parsed["contact"]["email"] == "asha@example.com"
    assert any("linkedin.com/in/asharao" in u for u in parsed["contact"]["links"])
    assert len(parsed["skills"]) >= 2
    assert len(parsed["experience"]) >= 1
    assert any("40,000+" in b for b in parsed["experience"][0]["bullets"])
    assert len(parsed["education"]) == 1
    assert parsed["certifications"] == ["AWS Certified Developer – Associate"]


@pytest.mark.parametrize("line,want", [
    ("Frontend Engineer, FinPay Labs, Jaipur (Jan 2023 - Present)", ("Frontend Engineer", "FinPay Labs", "Jaipur")),
    ("Developer, Kiran Soft Pvt Ltd, Pune (Jan 2020 - Mar 2021)", ("Developer", "Kiran Soft Pvt Ltd", "Pune")),
    ("Senior Developer | Zoho | Chennai | Jan 2020 - Present", ("Senior Developer", "Zoho", "Chennai")),
    ("Software Engineer - TCS, Mumbai, India Jan 2020 - Mar 2021", ("Software Engineer", "TCS", "Mumbai, India")),
    ("Infosys, Pune\nDeveloper\nJan 2020 - Mar 2021", ("Developer", "Infosys", "Pune")),
    ("Infosys - Software Engineer (Jan 2020 - Mar 2021)", ("Software Engineer", "Infosys", "")),
    ("Developer — Dev Technosys Pvt Ltd Jaipur, India (Jan 2020 - Mar 2021)", ("Developer", "Dev Technosys Pvt Ltd", "Jaipur, India")),
])
def test_company_and_place_are_told_apart(line, want):
    """The name goes into forms and onto LinkedIn: "FinPay" in "Labs, Jaipur" is a wrong company."""
    parsed = resume_builder.parse_resume_text(f"A B\na@b.in\n\nEXPERIENCE\n{line}\n- Built things for shops.\n")
    assert [(e["title"], e["company"], e["location"]) for e in parsed["experience"]] == [want]


@pytest.mark.parametrize("template", ["classic", "modern", "compact", "skills"])
def test_pdf_renders_all_templates_with_selectable_text(template):
    data = pdf.resume_pdf(SAMPLE_RESUME, template)
    assert data.startswith(b"%PDF")
    extracted = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(data)).pages)
    assert "Asha Rao" in extracted
    assert "Acme Tech" in extracted
    assert "NIT Surat" in extracted


def test_builder_api_saves_syncs_score_and_renders_pdf(client):
    signup(client)

    # Starter builder loads without an uploaded resume
    r0 = client.get("/api/resume/builder")
    assert r0.status_code == 200
    assert r0.json()["resume"]["name"] == "Asha Rao"
    assert r0.json()["template"] == "classic"

    # Save structured resume with Modern template
    r1 = client.put("/api/resume/builder", json={"resume": SAMPLE_RESUME, "template": "modern"})
    assert r1.status_code == 200, r1.text
    body = r1.json()
    assert body["template"] == "modern"
    assert "Acme Tech" in body["text"]

    # Master resume metadata reflects builder + template
    meta = client.get("/api/resume").json()
    assert meta["has_builder"] is True
    assert meta["template"] == "modern"

    # Resume check & market score immediately work on the built resume
    chk = client.get("/api/resume/check")
    assert chk.status_code == 200
    assert chk.json()["checks"]["passed"] >= 7

    ms = client.get("/api/resume/market-score")
    assert ms.status_code == 200
    assert 0 <= ms.json()["total"] <= 100

    # Both GET and POST PDF routes return a valid PDF
    pdf_get = client.get("/api/resume/pdf?template=compact")
    assert pdf_get.status_code == 200
    assert pdf_get.headers["content-type"] == "application/pdf"
    assert pdf_get.content.startswith(b"%PDF")

    pdf_post = client.post("/api/resume/pdf", json={"resume": SAMPLE_RESUME, "template": "classic"})
    assert pdf_post.status_code == 200
    assert pdf_post.content.startswith(b"%PDF")

    # Overwriting raw text clears stale builder JSON
    raw_text = (
        "Rohan Verma\nrohan@example.com | +91 99999 88888\n\n"
        "Summary\nBackend engineer focused on Python and Go services.\n\n"
        "Skills\nPython, Go, Docker, Kubernetes, PostgreSQL\n\n"
        "Experience\nBackend Engineer — Zeta Corp (2022 - Present)\n- Built APIs serving 10k RPS.\n"
    )
    assert client.put("/api/resume", json={"text": raw_text, "name": "rohan.txt"}).status_code == 200
    assert client.get("/api/resume").json()["has_builder"] is False
    imported = client.post("/api/resume/builder/import")
    assert imported.status_code == 200
    assert imported.json()["resume"]["name"] == "Rohan Verma"


def test_builder_apply_fix_and_fill_from_profile(client):
    signup(client)
    assert client.put("/api/resume/builder", json={"resume": SAMPLE_RESUME, "template": "classic"}).status_code == 200

    # Apply bullet fix directly into structured builder JSON
    old_bullet = "Led migration to FastAPI + PostgreSQL across 4 backend services."
    new_bullet = "Led migration to FastAPI + PostgreSQL across 4 backend services, cutting deploy time by 40%."
    fix = client.post("/api/resume/builder/apply-fix", json={"kind": "bullet", "before": old_bullet, "after": new_bullet})
    assert fix.status_code == 200
    assert fix.json() == {"applied": True, "used_builder": True}

    reloaded = client.get("/api/resume/builder").json()["resume"]
    assert new_bullet in reloaded["experience"][0]["bullets"]
    assert new_bullet in client.get("/api/resume").json()["text"]

    # Apply summary fix
    sfix = client.post("/api/resume/builder/apply-fix", json={"kind": "summary", "before": "", "after": "Updated summary line."})
    assert sfix.json() == {"applied": True, "used_builder": True}
    assert client.get("/api/resume/builder").json()["resume"]["summary"] == "Updated summary line."

    # Fill empty fields from Apply profile without overwriting existing name
    assert client.put("/api/apply/profile", json={"first_name": "Different", "phone": "+91 88888 77777",
                                                  "linkedin": "https://linkedin.com/in/newone"}).status_code == 200
    partial = {**SAMPLE_RESUME, "name": "Keep My Name", "contact": {"email": "", "phone": "", "location": "", "links": []}}
    filled = client.post("/api/resume/builder/fill-from-profile", json={"resume": partial})
    assert filled.status_code == 200
    out = filled.json()["resume"]
    assert out["name"] == "Keep My Name"
    assert out["contact"]["phone"] == "+91 88888 77777"
    assert "https://linkedin.com/in/newone" in out["contact"]["links"]


def test_builder_ai_endpoints_spend_and_refund_coins(client, monkeypatch):
    from types import SimpleNamespace
    from agent import llm as llm_mod

    signup(client)
    assert client.put("/api/resume/builder", json={"resume": SAMPLE_RESUME, "template": "classic"}).status_code == 200

    class _FakeLLM:
        def __init__(self, fail=False):
            self.fail = fail
            self.cost = SimpleNamespace(calls=1, input_tokens=100, output_tokens=50, usd=0.001, summary=lambda: "$0.001")

        def ask(self, **kw):
            if self.fail:
                raise llm_mod.LLMError("Upstream busy")
            schema = kw.get("schema") or {}
            props = schema.get("properties") or {}
            if "after" in props:
                return {"after": "Architected checkout service handling 40,000+ monthly orders.", "ask_metric": "What was the uptime?"}
            if "summary" in props and "experience" not in props:
                return {"summary": "Full-stack engineer with 3 years scaling React and FastAPI SaaS products."}
            return SAMPLE_RESUME

    monkeypatch.setattr(api, "make_ai", lambda ctx: SimpleNamespace(
        llm=_FakeLLM(fail=False), billing="platform", provider="claude", writing_model="claude-haiku-4-5"
    ))

    start_bal = client.get("/api/stats").json()["coins"]["balance"]

    b = client.post("/api/resume/builder/ai-bullet", json={"bullet": "Worked on checkout service", "role": "SDE"})
    assert b.status_code == 200
    assert b.json()["after"].startswith("Architected")
    assert b.json()["ask_metric"] == "What was the uptime?"

    s = client.post("/api/resume/builder/ai-summary", json={"resume": SAMPLE_RESUME})
    assert s.status_code == 200
    assert "Full-stack engineer" in s.json()["summary"]

    imp = client.post("/api/resume/builder/ai-import")
    assert imp.status_code == 200
    assert imp.json()["resume"]["name"] == "Asha Rao"

    after_bal = client.get("/api/stats").json()["coins"]["balance"]
    assert after_bal == start_bal - 3  # 1 + 1 + 1 coins spent

    # Failure refunds coins automatically
    monkeypatch.setattr(api, "make_ai", lambda ctx: SimpleNamespace(
        llm=_FakeLLM(fail=True), billing="platform", provider="claude", writing_model="claude-haiku-4-5"
    ))
    fail = client.post("/api/resume/builder/ai-bullet", json={"bullet": "Worked on APIs"})
    assert fail.status_code == 400
    assert client.get("/api/stats").json()["coins"]["balance"] == after_bal

