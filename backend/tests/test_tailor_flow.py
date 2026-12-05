"""Unit tests for smart JD clipping, Step 1 fit/gap audit, Step 2 confirmed tailoring, and master resume sync."""
from __future__ import annotations

from types import SimpleNamespace

from agent import resume_builder, scorer, writer


def test_smart_clip_preserves_requirements_heading():
    intro = "About our company: " + ("great culture " * 40)
    reqs = "\n\nRequirements:\n- 3+ years React and TypeScript\n- Docker, Redis, PostgreSQL"
    tail = "\nBenefits: Health insurance"
    full = intro + reqs + tail
    clipped = scorer.smart_clip_description(full, 350)
    assert len(clipped) <= 420
    assert "Requirements:" in clipped
    assert "React and TypeScript" in clipped


def test_clean_tailor_audit_and_needs_confirmation():
    raw = {
        "fit_tier": "experience_gap",
        "match_pct": 54,
        "jd_target_title": "Senior Frontend Engineer",
        "jd_required_years": "5+ years",
        "candidate_years": "2 years",
        "headline_summary": "Good stack overlap, but 3-year experience gap.",
        "warnings": ["JD asks for 5+ yrs; resume shows ~2 yrs."],
        "must_have_skills": ["React", "TypeScript", "Docker", "GraphQL"],
        "missing_skills": [
            {
                "skill": "Docker",
                "importance": "must_have",
                "suggested_targets": ["Experience: Dev Co"],
                "question": "Have you used Docker in production or projects?",
            }
        ],
        "experience_prompts": [
            {
                "id": "exp_1",
                "label": "Earlier freelance/internship",
                "question": "Any unlisted freelance work?",
                "quick_options": ["Owned end-to-end delivery to production", "Debugged prod incidents"],
                "placeholder": "6 months freelance...",
            }
        ],
        "project_prompts": [],
        "cert_suggestions": [],
        "metric_prompts": [],
        "shortlist_advice": ["Highlight production ownership and send recruiter outreach."],
    }
    audit = writer.clean_tailor_audit(raw)
    assert audit["fit_tier"] == "experience_gap"
    assert audit["match_pct"] == 54
    assert audit["needs_confirmation"] is True
    assert audit["missing_skills"][0]["skill"] == "Docker"
    assert audit["experience_prompts"][0]["quick_options"] == [
        "Owned end-to-end delivery to production",
        "Debugged prod incidents",
    ]

    strong = writer.clean_tailor_audit({"fit_tier": "strong", "match_pct": 92})
    assert strong["needs_confirmation"] is False


def test_refine_resume_and_projects_first_layout():
    from agent import pdf

    calls: list[dict] = []

    def fake_ask(**kw):
        calls.append(kw)
        return {
            "name": "Asha",
            "headline": "Full-Stack Engineer - React, Docker",
            "contact": {"email": "asha@example.com", "phone": "", "location": "Pune", "links": []},
            "summary": "Engineer transitioning with hands-on React & Docker projects.",
            "skills": [{"group": "Core", "items": ["React", "Docker"]}],
            "experience": [{"title": "Analyst", "company": "OldCorp", "location": "Pune", "start": "2022", "end": "2024",
                            "bullets": ["Automated team reporting dashboards."]}],
            "projects": [{"name": "Containerized Shop", "link": "", "tech": ["React", "Docker"],
                          "bullets": ["Built Dockerized storefront deployed via Compose."]}],
            "education": [],
            "certifications": [],
            "other_sections": [],
            "layout": "projects_first",
            "notes": {"keywords_used": ["React", "Docker"], "not_claimed": [], "changes": "Added Docker and prioritized Projects."},
        }

    llm = SimpleNamespace(ask=fake_ask)
    cfg = {"profile": {"name": "Asha"}, "ai": {"max_description_chars": 5000}}
    row = {"title": "Frontend Engineer", "company": "Acme", "location": "Pune", "salary": "", "description": "React + Docker"}
    current = {"name": "Asha", "headline": "Analyst", "summary": "Old summary", "skills": [], "experience": [], "projects": []}
    out = writer.clean_resume(
        writer.refine_resume(
            llm,
            "claude-sonnet-5-5",
            cfg,
            "Asha\nAnalyst",
            current,
            row,
            {"strategy": "hybrid_projects_first", "confirmed_skills": [{"skill": "Docker", "placement": "project"}]},
        )
    )
    assert len(calls) == 1
    assert "<current_tailored_resume>" in calls[0]["user"]
    assert "Docker" in calls[0]["user"]
    assert out["layout"] == "projects_first"
    pdf_bytes = pdf.resume_pdf(out, "classic")
    assert pdf_bytes.startswith(b"%PDF")


def test_tailor_resume_uses_confirmations_and_computes_coverage():
    calls: list[dict] = []

    def fake_ask(**kw):
        calls.append(kw)
        return {
            "name": "Asha",
            "headline": "Frontend Engineer - React, TypeScript, Docker",
            "contact": {"email": "asha@example.com", "phone": "", "location": "Pune", "links": []},
            "summary": "Frontend engineer experienced with React, TypeScript, and containerized Docker deployments.",
            "skills": [{"group": "Core Stack", "items": ["React", "TypeScript", "Docker"]}],
            "experience": [
                {
                    "title": "Frontend Dev",
                    "company": "Acme",
                    "location": "Pune",
                    "start": "2024",
                    "end": "Present",
                    "bullets": ["Containerized Next.js frontend with Docker, cutting deploy time by 40%."],
                }
            ],
            "projects": [],
            "education": [],
            "certifications": ["AWS Cloud Practitioner"],
            "other_sections": [],
            "notes": {
                "keywords_used": ["React", "TypeScript", "Docker"],
                "not_claimed": ["GraphQL"],
                "changes": "Wove confirmed Docker experience and AWS cert.",
            },
        }

    llm = SimpleNamespace(ask=fake_ask)
    cfg = {"profile": {"name": "Asha"}, "ai": {"max_description_chars": 5000}}
    row = {
        "title": "Frontend Engineer",
        "company": "Acme",
        "location": "Pune",
        "salary": "",
        "description": "Looking for React, TypeScript, Docker, and GraphQL.",
    }
    master_text = "Asha\nFrontend Dev at Acme\nSkills: React, TypeScript"
    confirmations = {
        "strategy": "auto",
        "confirmed_skills": [{"skill": "Docker", "placement": "experience", "target": "Acme", "context": "Containerized builds"}],
        "confirmed_certs": ["AWS Cloud Practitioner"],
    }
    tailored = writer.tailor_resume(llm, "claude-sonnet-5-5", cfg, master_text, row, confirmations=confirmations)
    assert len(calls) == 1
    assert "<confirmed_additions>" in calls[0]["user"]
    assert "Docker" in calls[0]["user"]
    assert calls[0]["effort"] == "high"

    cov = writer.compute_jd_coverage(master_text, tailored, ["React", "TypeScript", "Docker", "GraphQL"], row)
    assert cov["before_pct"] == 50
    assert cov["after_pct"] == 75
    assert cov["missing"] == ["GraphQL"]


def test_merge_confirmations_into_master_builder():
    base = {
        "name": "Asha",
        "headline": "Frontend Developer",
        "contact": {"email": "asha@example.com", "phone": "", "location": "Pune", "links": []},
        "summary": "Frontend engineer.",
        "skills": [{"group": "Core", "items": ["React", "TypeScript"]}],
        "experience": [{"title": "Dev", "company": "Acme", "location": "Pune", "start": "2024", "end": "Present",
                        "bullets": ["Improved page load speed"]}],
        "projects": [],
        "education": [],
        "certifications": [],
        "other_sections": [],
        "notes": {"keywords_used": [], "not_claimed": [], "changes": ""},
    }
    updated, changes = resume_builder.merge_confirmations(
        base,
        {
            "confirmed_skills": [
                {"skill": "Docker", "placement": "experience"},
                {"skill": "Rust", "placement": "learning"},
            ],
            "confirmed_certs": ["AWS Cloud Practitioner"],
            "project_updates": [{"target_project": "Realtime Chat", "answer": "Built WebSocket server with Redis pub/sub"}],
            "metric_answers": [{"bullet": "Improved page load speed", "answer": "35% faster LCP"}],
        },
    )
    assert "Docker" in updated["skills"][0]["items"]
    assert "Rust" not in updated["skills"][0]["items"]  # learning-only not claimed as mastered
    assert "AWS Cloud Practitioner" in updated["certifications"]
    assert updated["projects"][0]["name"] == "Realtime Chat"
    assert "35% faster LCP" in updated["experience"][0]["bullets"][0]
    assert len(changes) >= 4


def test_coverage_alias_normalization_and_verified_auto_polish():
    master = (
        "Asha\nBackend Engineer\nSkills: Postgres, Node.js, REST APIs\n"
        "Experience:\n- Built backend services with Postgres and Express.\n"
        "- Wrote unit tests for billing flows.\n"
    )
    audit = {
        "fit_tier": "partial_gap",
        "jd_target_title": "Senior Backend Engineer",
        "jd_required_years": "4+",
        "candidate_years": "3",
        "must_have_skills": ["PostgreSQL", "NodeJS", "RESTful APIs", "CI/CD"],
        "shortlist_advice": ["Highlight production ownership."],
    }
    calls = {"n": 0}

    def fake_ask(**kw):
        calls["n"] += 1
        if calls["n"] == 1:
            assert "<fit_audit_plan>" in kw["user"]
            # First draft clones bullets verbatim and forgets confirmed CI/CD in Experience bullets.
            return {
                "name": "Asha",
                "headline": "Backend Engineer",
                "contact": {"email": "asha@example.com", "phone": "", "location": "", "links": []},
                "summary": "Backend engineer with Node.js and PostgreSQL.",
                "skills": [{"group": "Backend", "items": ["Node.js", "PostgreSQL", "CI/CD"]}],
                "experience": [{
                    "title": "Dev", "company": "Acme", "location": "", "start": "2023", "end": "Present",
                    "bullets": [
                        "Built backend services with Postgres and Express.",
                        "Wrote unit tests for billing flows.",
                    ],
                }],
                "projects": [],
                "education": [],
                "certifications": [],
                "other_sections": [],
                "notes": {"keywords_used": ["PostgreSQL"], "not_claimed": [], "changes": "Initial draft."},
            }
        # Auto-polish pass rewrites bullets and weaves CI/CD directly into Experience.
        return {
            "name": "Asha",
            "headline": "Senior Backend Engineer - Node.js, PostgreSQL, RESTful APIs",
            "contact": {"email": "asha@example.com", "phone": "", "location": "", "links": []},
            "summary": "Backend engineer experienced with NodeJS, PostgreSQL, RESTful APIs, and CI/CD automation.",
            "skills": [{"group": "Backend", "items": ["Node.js", "PostgreSQL", "RESTful APIs", "CI/CD"]}],
            "experience": [{
                "title": "Dev", "company": "Acme", "location": "", "start": "2023", "end": "Present",
                "bullets": [
                    "Architected RESTful APIs in Node.js and PostgreSQL powering core backend services.",
                    "Automated billing test pipelines via GitHub Actions CI/CD before production deploys.",
                ],
            }],
            "projects": [],
            "education": [],
            "certifications": [],
            "other_sections": [],
            "notes": {"keywords_used": ["PostgreSQL", "NodeJS", "RESTful APIs", "CI/CD"], "not_claimed": [], "changes": "Rewrote verbatim bullets and wove CI/CD."},
        }

    llm = SimpleNamespace(ask=fake_ask)
    cfg = {"profile": {"name": "Asha"}, "ai": {"max_description_chars": 5000}}
    row = {"title": "Senior Backend Engineer", "company": "FinCo", "location": "Remote", "salary": "", "description": "PostgreSQL, NodeJS, RESTful APIs, CI/CD"}
    confirmations = {"confirmed_skills": [{"skill": "CI/CD", "placement": "experience"}]}

    doc, report = writer.tailor_resume_verified(llm, "claude-sonnet-5-5", cfg, master, row, audit=audit, confirmations=confirmations)
    assert calls["n"] == 2
    assert report["auto_polished"] is True
    assert report["coverage"]["before_pct"] == 75  # PostgreSQL, NodeJS, RESTful APIs normalized from Postgres/Node.js/REST APIs
    assert report["coverage"]["after_pct"] == 100
    assert report["unwoven_confirmed"] == []
    assert report["verbatim_pct"] == 0
    assert len(doc["experience"][0]["bullets"]) == 2
