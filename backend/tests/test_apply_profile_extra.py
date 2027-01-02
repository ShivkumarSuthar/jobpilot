"""Apply profile: yes / no answers for common questions, and years per skill worked out from the resume's jobs."""
import pytest

from agent import apply


def test_yes_no_fields_and_skill_years_are_validated():
    p = apply.clean({"first_name": "A", "work_authorized": "yes", "bond_ok": "no",
                     "skill_years": [{"skill": " React ", "years": "3.5"}, {"skill": "react", "years": 1}, {"skill": "", "years": 2}]})
    assert p["work_authorized"] == "yes" and p["bond_ok"] == "no" and p["shifts_ok"] == ""
    assert p["skill_years"] == [{"skill": "React", "years": 3.5}]  # duplicates and blanks dropped
    assert apply.clean({"graduation_month": "6"})["graduation_month"] == 6
    with pytest.raises(apply.ApplyError):
        apply.clean({"graduation_month": 13})
    with pytest.raises(apply.ApplyError):
        apply.clean({"office_ok": "maybe"})
    with pytest.raises(apply.ApplyError):
        apply.clean({"skill_years": [{"skill": "Go", "years": 99}]})


def test_skill_years_from_resume_jobs():
    resume = {"experience": [
        {"title": "Frontend Developer", "start": "Jan 2020", "end": "Dec 2022", "bullets": ["Built React apps in TypeScript"]},
        {"title": "Web Developer", "start": "06/2019", "end": "Dec 2019", "bullets": ["React.js, jQuery"]},
        {"title": "Intern", "start": "Jan 2019", "end": "May 2019", "bullets": ["Wrote Python scripts"]},
    ]}
    got = {r["skill"]: r["years"] for r in apply.skill_years_from_resume(resume, ["React", "TypeScript", "Python", "Java"], 10)}
    assert got == {"React": 3.5, "TypeScript": 3, "Python": 0.5}  # Java is in no job: not guessed
    capped = apply.skill_years_from_resume(resume, ["React"], 2)
    assert capped == [{"skill": "React", "years": 2}]  # never above total experience
    assert apply.skill_years_from_resume(None, ["React"]) == []


def test_fill_stats_by_site():
    from datetime import datetime

    from agent import db
    conn = db.connect()
    uid = conn.execute("INSERT INTO users (email, name, password_hash, created_at) VALUES ('fs@x.com', 'f', 'x', ?) "
                       "RETURNING id", (datetime.now().isoformat(),)).fetchone()[0]
    jid = conn.execute("INSERT INTO jobs (user_id, job_key, source, title, company) VALUES (?, 'k', 'manual', 'Dev', 'Acme') "
                       "RETURNING id", (uid,)).fetchone()[0]
    a = apply.record(conn, uid, jid, "master", {"text": "x"}, "cv.pdf", "https://acme.wd3.myworkdayjobs.com/apply")
    apply.report_fill(conn, uid, a, 6, True, from_memory=2, left_empty=5)
    apply.report_fill(conn, uid, a, 6, True, from_memory=2, left_empty=2)  # next step: fewer left, counts stay
    b = apply.record(conn, uid, jid, "master", {"text": "x"}, "cv.pdf", "https://boards.greenhouse.io/acme/jobs/1")
    apply.report_fill(conn, uid, b, 0, False, left_empty=4)
    apply.set_submitted(conn, uid, a, True)

    s = apply.fill_stats(conn, 30)
    rows = {r["ats"]: r for r in s["items"]}
    assert rows["Workday"]["fill_rate"] == 80 and rows["Workday"]["submit_rate"] == 100  # 8 filled, 2 left
    assert rows["Greenhouse"]["fill_rate"] == 0 and rows["Greenhouse"]["nothing"] == 1
    assert s["forms"] == 2 and s["fill_rate"] == 57  # 8 of 14


def test_work_history_for_repeat_sections():
    h = apply.work_history({
        "experience": [
            {"title": "Frontend Developer", "company": "Acme", "location": "Pune", "start": "Jan 2021", "end": "Present",
             "bullets": ["Built React apps", "Led the move to Next.js"]},
            {"title": "Web Developer", "company": "Globex", "start": "06/2019", "end": "2020", "bullets": []},
        ],
        "education": [{"degree": "B.Tech in Computer Science", "school": "Pune University", "year": "2016 - 2020"},
                      {"degree": "MBA", "school": "IIM", "year": "2023"}],
    })
    a, b = h["experience"]
    assert (a["start_year"], a["start_month"], a["current"], a["end_year"]) == (2021, 1, True, None)
    assert a["description"] == "Built React apps\nLed the move to Next.js"
    assert (b["start_month"], b["end_year"], b["end_month"], b["current"]) == (6, 2020, None, False)  # no month: none made up
    e1, e2 = h["education"]
    assert (e1["level"], e1["field"], e1["start_year"], e1["end_year"]) == ("Bachelor", "Computer Science", 2016, 2020)
    assert (e2["level"], e2["start_year"], e2["end_year"]) == ("Master", None, 2023)
    assert apply.work_history(None) == {"experience": [], "education": [], "skills": []}


def test_skills_for_a_forms_skills_box():
    """Workday's "Type to add skills": the resume's own skills, each once, at most 15."""
    h = apply.work_history({"skills": [{"group": "Languages", "items": ["Python", "python", " SQL ", ""]}, "odd",
                                       {"items": [f"Tool {i}" for i in range(20)]}]})
    assert h["skills"][:3] == ["Python", "SQL", "Tool 0"] and len(h["skills"]) == 15
