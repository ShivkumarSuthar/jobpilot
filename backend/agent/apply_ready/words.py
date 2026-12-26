"""Which skills a text names, and where: the app's skills dictionary plus the design skills it doesn't have.

agent.skills.extract says *whether* a skill is in a text. Ranking also needs the position ("React or Angular" asks
for one of them, "React and Angular" for both), so the same aliases are matched here with their place.
"""
from __future__ import annotations

import re

from .. import skills as S

# UI/UX roles: missing from agent.skills (it was made for developer posts).
DESIGN: dict[str, list[str]] = {
    "Wireframing": ["wireframing", "wireframes", "wireframe"],
    "Prototyping": ["prototyping", "prototypes", "interactive prototype"],
    "User research": ["user research", "ux research", "user interviews"],
    "Usability testing": ["usability testing", "usability tests"],
    "Design systems": ["design system", "design systems", "component library"],
    "Interaction design": ["interaction design", "micro-interactions", "microinteractions"],
    "Visual design": ["visual design", "ui design"],
    "UX design": ["ux design", "user experience design", "ui/ux", "ux/ui"],
    "Adobe XD": ["adobe xd"],
    "Photoshop": ["photoshop"],
    "Illustrator": ["adobe illustrator", "illustrator"],
}

_ALIAS: dict[str, str] = {}
for _name, (_cat, _aliases) in S.SKILLS.items():
    for _a in _aliases:
        _ALIAS[_a] = _name
for _name, _aliases in DESIGN.items():
    for _a in _aliases:
        _ALIAS[_a] = _name
_STACKS = S.STACK_ALIASES
# Longest first, so "react native" wins over "react".
_RX = re.compile(r"(?<![a-z0-9+#.])(" + "|".join(re.escape(a) for a in sorted([*_ALIAS, *_STACKS], key=len, reverse=True))
                 + r")(?![a-z0-9+#]|\.[a-z])", re.I)

KNOWN = {**{n.lower(): n for n in [*S.SKILLS, *DESIGN]}, **_ALIAS}

# Knowing the left one means knowing the right one too (Next.js is written in React).
IMPLIES: dict[str, list[str]] = {
    "Next.js": ["React", "JavaScript"], "React": ["JavaScript", "HTML", "CSS"], "Redux": ["React", "JavaScript"],
    "Zustand": ["React", "JavaScript"], "React Query": ["React", "JavaScript"], "React Native": ["JavaScript"],
    "Angular": ["TypeScript", "JavaScript", "HTML", "CSS"], "Vue": ["JavaScript", "HTML", "CSS"],
    "Nuxt": ["Vue", "JavaScript"], "TypeScript": ["JavaScript"], "Tailwind CSS": ["CSS"], "Sass": ["CSS"],
    "Bootstrap": ["CSS"], "Material UI": ["React"], "Express.js": ["Node.js", "JavaScript"],
    "NestJS": ["Node.js", "TypeScript"], "Node.js": ["JavaScript"], "Spring Boot": ["Java"], "Hibernate": ["Java"],
    "Django": ["Python"], "Flask": ["Python"], "FastAPI": ["Python"], "Laravel": ["PHP"],
    "Ruby on Rails": ["Ruby"], ".NET": ["C#"], "Flutter": ["Dart"], "PostgreSQL": ["SQL"], "MySQL": ["SQL"],
    "SQL Server": ["SQL"], "GitHub Actions": ["CI/CD"], "Jenkins": ["CI/CD"], "Kubernetes": ["Docker"],
    "Figma": ["Prototyping", "Wireframing"], "Adobe XD": ["Prototyping", "Wireframing"],
}


def canonical(name: str) -> str | None:
    """The dictionary's name for what a user typed ("nodejs" -> "Node.js"), or None when it isn't known."""
    return KNOWN.get(re.sub(r"\s+", " ", (name or "")).strip().lower())


def in_text(text: str) -> set[str]:
    found = S.extract(text)
    for m in _RX.finditer(text or ""):
        name = _ALIAS.get(m.group(1).lower())
        if name in DESIGN:
            found.add(name)
    return found


def spans(line: str, allowed: set[str]) -> list[tuple[int, int, list[str]]]:
    """(start, end, skills) for each skill word in a line. A stack word ("MERN") gives all its skills. `allowed` is
    in_text() of the whole post: it already dropped words that aren't about tech there ("the rest of the team")."""
    out = []
    for m in _RX.finditer(line):
        word = m.group(1).lower()
        names = list(_STACKS[word]) if word in _STACKS else [_ALIAS[word]]
        names = [n for n in names if n in allowed]
        if names:
            out.append((m.start(), m.end(), names))
    return out


def category(skill: str) -> str:
    return "design" if skill in DESIGN or skill == "Figma" else S.category(skill)
