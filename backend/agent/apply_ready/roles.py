"""The roles a user can pick, the other names employers use for them, and the skills that make someone fit."""
from __future__ import annotations

import re

from .. import dedupe

# name -> (other titles, core skills: the role is suggested when the user is good at these)
CATALOG: dict[str, tuple[list[str], list[str]]] = {
    "Frontend Developer": (["Frontend Engineer", "UI Developer", "UI Engineer", "Web Developer"], ["JavaScript", "HTML", "CSS"]),
    "React Developer": (["React Engineer", "ReactJS Developer", "React.js Developer"], ["React", "JavaScript"]),
    "Next.js Developer": (["NextJS Developer", "Next.js Engineer"], ["Next.js", "React"]),
    "Angular Developer": (["Angular Engineer", "AngularJS Developer"], ["Angular", "TypeScript"]),
    "Vue Developer": (["Vue.js Developer", "VueJS Developer"], ["Vue", "JavaScript"]),
    "MERN Stack Developer": (["MERN Developer", "MERN Full Stack Developer"], ["React", "Node.js", "Express.js", "MongoDB"]),
    "MEAN Stack Developer": (["MEAN Developer"], ["Angular", "Node.js", "Express.js", "MongoDB"]),
    "Full Stack Developer": (["Full Stack Engineer", "Fullstack Developer"], ["React|Angular|Vue", "Node.js|Python|Java|PHP|.NET", "MongoDB|PostgreSQL|MySQL"]),
    "Backend Developer": (["Backend Engineer", "API Developer", "Server Side Developer"], ["Node.js|Python|Java|PHP|.NET|Go", "REST APIs", "MongoDB|PostgreSQL|MySQL"]),
    "Node.js Developer": (["NodeJS Developer", "Node Developer", "Node.js Engineer"], ["Node.js", "Express.js|NestJS"]),
    "Python Developer": (["Python Engineer", "Django Developer"], ["Python", "Django|Flask|FastAPI"]),
    "Java Developer": (["Java Engineer", "Spring Boot Developer"], ["Java", "Spring Boot"]),
    ".NET Developer": (["Dot Net Developer", "ASP.NET Developer", "C# Developer"], [".NET", "C#"]),
    "PHP Developer": (["Laravel Developer"], ["PHP", "Laravel|MySQL"]),
    "React Native Developer": (["React Native Engineer"], ["React Native", "React"]),
    "Flutter Developer": (["Flutter Engineer"], ["Flutter"]),
    "Android Developer": (["Android Engineer"], ["Android", "Kotlin|Java"]),
    "iOS Developer": (["iOS Engineer"], ["iOS", "Swift"]),
    "UI/UX Designer": (["UX Designer", "UI Designer", "Product Designer", "UX/UI Designer"], ["Figma", "Wireframing", "Prototyping"]),
    "DevOps Engineer": (["Site Reliability Engineer", "Cloud Engineer"], ["Docker", "Kubernetes", "AWS|Azure|GCP"]),
    "Data Analyst": (["Business Analyst", "BI Analyst"], ["SQL", "Excel|Power BI|Tableau"]),
    "Data Engineer": (["Big Data Engineer", "ETL Developer"], ["SQL", "Python", "Spark|Airflow|ETL"]),
    "Machine Learning Engineer": (["ML Engineer", "AI Engineer", "Data Scientist"], ["Python", "Machine learning"]),
    "QA Engineer": (["Software Tester", "Test Engineer", "Automation Tester", "SDET"], ["Selenium|Cypress|Playwright"]),
}
MAX_SUGGESTED = 8
VALUE = {"strong": 1.0, "ok": 0.7, "weak": 0.2}


def catalog() -> list[dict]:
    return [{"name": n, "aliases": a} for n, (a, _) in CATALOG.items()]


def aliases_for(name: str) -> list[str]:
    return list(CATALOG.get(name, ([], []))[0])


def suggest(levels: dict[str, str]) -> list[str]:
    """Roles the user can do now, best first. Every core skill must be at least "ok": someone whose Node.js is weak
    is offered React and Next.js, not MERN (they can still add it)."""
    scored = []
    for i, (name, (_, core)) in enumerate(CATALOG.items()):
        vals = [max(VALUE.get(levels.get(s, ""), 0.0) for s in need.split("|")) for need in core]
        if min(vals) >= VALUE["ok"]:
            scored.append((-sum(vals) / len(vals), i, name))
    return [name for _, _, name in sorted(scored)][:MAX_SUGGESTED]


def _key(title: str) -> str:
    t = re.sub(r"\b(react|next|node|vue|angular)[\s.]*js\b", r"\1", (title or "").lower())
    return f" {dedupe.title_key(t)} "


def matching(title: str, roles: list[dict]) -> list[str]:
    """Which of the user's roles a job title belongs to: one of the role's names, whole words, in any part of it."""
    t = _key(title)
    return [r["name"] for r in roles if any(_key(n) in t for n in [r["name"], *(r.get("aliases") or [])])]
