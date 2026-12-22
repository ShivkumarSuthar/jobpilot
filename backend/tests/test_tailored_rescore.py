"""The tailored resume's match % (writer.rescore_tailored): it must see the whole resume and be judged against the
first score, so tailoring doesn't "lower" a match for no real reason (user report, 2026-12-21)."""
from collections import defaultdict

from agent.writer import rescore_tailored, tailored_resume_text

CFG = {"ai": {"max_description_chars": 4000}, "profile": {}, "search": {"locations": ["Jaipur"], "remote_ok": True}}

RESUME = {
    "name": "Asha", "headline": "Frontend Developer",
    "contact": {"location": "Jaipur, India"},
    "summary": "3 years building React apps.",
    "skills": [{"group": "Frontend", "items": ["React", "TypeScript"]}],
    "experience": [{"title": "Developer", "company": "Dev Technosys", "location": "Jaipur", "start": "2022", "end": "Present",
                    "bullets": ["Built 12 dashboards in React."]}],
    "projects": [],
    "education": [{"degree": "B.Tech", "school": "RTU", "year": "2021", "details": "CGPA 8.1"}],
    "certifications": ["AWS Cloud Practitioner"],
    "other_sections": [{"title": "Languages", "items": ["Hindi", "English"]}],
}


class FakeLLM:
    def __init__(self, score=80):
        self.score = score
        self.system = ""

    def ask(self, **kw):
        self.system = kw["system"]
        return {"score": self.score, "verdict": "good", "reason": "fits", "matching_skills": [], "missing_skills": []}


def _row(score):
    return defaultdict(str, {"title": "Frontend Developer", "company": "X", "location": "Jaipur",
                             "description": "React", "score": score})


def test_scorer_sees_every_part_of_the_resume():
    text = tailored_resume_text(RESUME)
    for part in ("Jaipur, India", "Dev Technosys, Jaipur", "CGPA 8.1", "AWS Cloud Practitioner", "LANGUAGES", "Hindi",
                 "Frontend: React, TypeScript"):
        assert part in text


def test_first_score_is_the_reference():
    llm = FakeLLM()
    out = rescore_tailored(llm, "m", CFG, RESUME, _row(72))
    assert out == {"score": 80, "reason": "fits"}
    assert "scored 72 for this job" in llm.system


def test_no_first_score_no_reference():
    llm = FakeLLM()
    rescore_tailored(llm, "m", CFG, RESUME, _row(None))
    assert "scored" not in llm.system.split("</candidate_preferences>")[-1]


def test_failure_is_none_not_an_error():
    class Broken:
        def ask(self, **kw):
            raise RuntimeError("down")

    assert rescore_tailored(Broken(), "m", CFG, RESUME, _row(70)) is None
