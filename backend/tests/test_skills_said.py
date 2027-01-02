"""What the user says they can do before a resume is written reaches the resume, letter and email (2026-12-29)."""
from agent import requirements as rq

ROW = {"title": "UI Developer", "description": "React, Vue and Bootstrap. Go to market with us.", "missing": '["Cloud deployment (AWS)"]'}


def said(label, has=1, **x):
    return {"skill_key": rq.skill_key(label), "label": label, "kind": "skill", "has": has, "source": "", "place": "", "level": "", "detail": "", **x}


def test_yes_answers_this_job_asks_for():
    bank = [said("Vue", source="work", place="Acme", detail="admin panel"), said("Bootstrap", source="project"), said("Cloud deployment (AWS)"),
            said("React", has=0), said("Kafka", source="work", place="Acme")]
    out = rq.confirmations_from_bank(None, bank, ROW)
    got = {x["skill"]: (x["placement"], x["target"]) for x in out["confirmed_skills"]}
    assert got == {"Vue": ("experience", "Acme"), "Bootstrap": ("project", ""), "Cloud deployment (AWS)": ("skills_only", "")}
    text = rq.facts_text(out)
    assert "Vue: at work (Acme); admin panel" in text and "Kafka" not in text and "React" not in text


def test_nothing_said_changes_nothing():
    assert rq.confirmations_from_bank(None, [], ROW) is None
    assert rq.confirmations_from_bank(None, [said("Vue")]) is None
    assert rq.facts_text(None) == ""
