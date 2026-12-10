"""The resume rulebook (agent/resume_rules.py): the mistakes a hiring manager would catch, caught in code."""
from datetime import date

from agent import resume_rules as R

TODAY = date(2026, 12, 9)
CURRENT = [
    "Led core frontend modules for the university portal using Next.js, React, and TypeScript.",
    "Built reusable dashboards, tables, forms and charts with React, Next.js, and TypeScript across features.",
    "Fixed cross-browser compatibility issues to keep UI behaviour consistent across browsers.",
    "Suggested UX improvements to interactive UI behaviour while fixing bugs and building features.",
    "Connected React frontends to REST APIs, managing client-side state with Redux Toolkit and Zustand.",
    "Developed accessible UI with semantic HTML5, CSS3, Flexbox and CSS Grid.",
    "Optimized Core Web Vitals and rendering performance on desktop and mobile.",
    "Built modular e-Wizard templates integrated with Salesforce and Veeva Vault ecosystems.",
]
JD = ("You will build dashboards, tables, forms, and charts. Suggest UX improvements to interactive UI behaviour. "
      "Fix cross-browser compatibility issues to keep UI behaviour consistent across browsers.")


def resume(current, older):
    return {
        "headline": "Frontend Developer",
        "summary": "Frontend Developer with 3+ years building web apps with React and Next.js.",
        "skills": [{"group": "UI", "items": ["React", "Next.js", "TypeScript", "Bootstrap", "Figma to Code"]}],
        "experience": [
            {"title": "MERN Stack Developer", "company": "Dev Technosys Pvt Ltd", "start": "May 2024", "end": "Present",
             "bullets": list(current)},
            {"title": "React Developer", "company": "Rams Creative", "start": "Feb 2024", "end": "May 2024", "bullets": []},
            {"title": "Frontend Developer", "company": "Viseven India", "start": "Oct 2022", "end": "Jan 2024",
             "bullets": list(older)},
        ],
        "projects": [],
        "education": [{"degree": "B.Sc IT"}],
    }


MASTER = resume(CURRENT[:7], ["Built modular e-Wizard templates for Salesforce and Veeva Vault pharma clients.",
                              "Built HTML5 email templates for 20+ brands."])


def ids(issues):
    return {i["id"] for i in issues}


def test_a_line_goes_back_to_the_job_it_happened_at():
    t, moved = R.fix_moved_bullets(resume(CURRENT, []), MASTER)
    assert moved == [CURRENT[-1]]
    assert CURRENT[-1] not in t["experience"][0]["bullets"]
    assert CURRENT[-1] in t["experience"][2]["bullets"]


def test_the_mistakes_a_hiring_manager_would_catch():
    t, _ = R.fix_moved_bullets(resume(CURRENT, []), MASTER)
    found = R.check(t, MASTER, JD, TODAY)
    got = ids(found)
    assert {"role_empty", "role_thin", "jd_copied", "too_many_bullets", "years_undersold", "not_a_skill",
            "skill_no_proof", "no_numbers"} <= got
    empty = next(i for i in found if i["id"] == "role_empty")
    assert empty["severity"] == "high" and empty["fix"] == "user"  # the master has nothing for Rams either: ask
    copied = next(i for i in found if i["id"] == "jd_copied")["items"]
    assert any(x.startswith("Suggested UX improvements") for x in copied)  # "Suggested" ~ "Suggest"
    assert found[0]["severity"] == "high"  # most serious first


def test_html5_is_not_a_number_but_40_percent_is():
    bs = ["Built pages with HTML5 and CSS3.", "Wrote React components.", "Fixed API bugs."]
    t = resume(bs, ["a b c d", "e f g h"])
    t["experience"] = t["experience"][:1]
    assert "no_numbers" in ids(R.check(t, None, "", TODAY))
    t["experience"][0]["bullets"][0] = "Cut page load time by 40% with code splitting."
    assert "no_numbers" not in ids(R.check(t, None, "", TODAY))


def test_years_come_from_the_dates():
    assert R.experience_years(MASTER, TODAY) == 4.1  # Oct 2022 - Jan 2024, then Feb 2024 - now (no double count)
    t = resume(CURRENT[:3], ["x y z", "x y w"])
    t["summary"] = "Frontend Developer with 7+ years of experience."
    inflated = next(i for i in R.check(t, MASTER, "", TODAY) if i["id"] == "years_inflated")
    assert inflated["severity"] == "high"


def test_a_clean_resume_has_no_serious_issues():
    t = {
        "summary": "Frontend developer with 4 years in React.",
        "skills": [{"group": "Core", "items": ["React", "TypeScript"]}],
        "experience": [
            {"company": "Acme", "start": "Jan 2023", "end": "Present",
             "bullets": ["Built the React checkout used by 20k shoppers a month.", "Moved 40 screens to TypeScript."]},
            {"company": "Beta", "start": "Jan 2021", "end": "Dec 2022",
             "bullets": ["Shipped 12 marketing pages in React.", "Cut bundle size 30% with code splitting."]},
        ],
    }
    assert [i for i in R.check(t, None, "We need React and TypeScript.", TODAY) if i["severity"] != "low"] == []


def test_proof_counts_more_than_a_skills_list():
    t = {"skills": [{"items": ["React", "GraphQL"]}], "experience": [{"bullets": ["Built React pages."]}]}
    assert R.proven_pct(t, ["React", "GraphQL"]) == 75  # React proven (1) + GraphQL only listed (0.5)
