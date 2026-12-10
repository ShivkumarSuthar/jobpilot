from agent.writer import stronger_questions


class FakeLLM:
    def __init__(self, out):
        self.out = out

    def ask(self, **kw):
        assert kw["schema"]
        return self.out


CFG = {"ai": {"max_description_chars": 4000}, "profile": {}}
from collections import defaultdict
ROW = defaultdict(str, {"title": "Frontend Developer", "company": "X", "description": "React"})


def test_cleans_and_drops_bad_questions():
    out = FakeLLM({"questions": [
        {"job": "Dev Technosys · 2024", "q": "Which part was yours?", "why": "w", "tip": "t", "multi": False,
         "options": [{"label": "Dashboard", "hint": "", "line": "Built the {f} dashboard."},
                     {"label": "Admin", "hint": "h", "line": "Built the admin panel."}],
         "follow": {"q": "How?", "options": [{"label": "From scratch", "hint": ""}]}},
        {"job": "Y", "q": "", "why": "", "tip": "", "multi": False, "options": [], "follow": {"q": "", "options": []}},
        {"job": "Y", "q": "Mentoring?", "why": "", "tip": "", "multi": True,
         "options": [{"label": "Reviews", "hint": "", "line": ""}, {"label": "Onboarding", "hint": "", "line": ""}],
         "follow": {"q": "How many?", "options": [{"label": "2", "hint": ""}]}},
    ]})
    qs = stronger_questions(out, "m", CFG, "resume", {"name": "A"}, ROW)
    assert [q["q"] for q in qs] == ["Which part was yours?", "Mentoring?"]
    assert qs[0]["follow"]["options"][0]["label"] == "From scratch"
    assert qs[1]["follow"] is None  # multi questions have no follow-up
