"""AI step 2 (on demand only): tailored resume points, cover letter, HR message."""
from __future__ import annotations

import re

from .scorer import format_job


def build_writer_prompt(cfg: dict, resume: str) -> str:
    name = cfg["profile"].get("name") or "the candidate"
    return f"""You help {name} apply for jobs. You write in clear, simple, professional English.

<candidate_resume>
{resume}
</candidate_resume>

Hard rules:
- Never invent experience, companies, job titles, employment dates, degrees or metrics. Use only facts from the resume plus any facts explicitly provided in <confirmed_additions>.
- If the job needs a skill the candidate neither has in the resume nor confirmed in <confirmed_additions>, do not claim it; you may mention willingness to learn in the summary only when appropriate.
- No cliches like "I am writing to express my interest" or "passionate team player"."""


TASK = """Prepare an application kit for this job.

<job>
{job}
</job>

Return Markdown with exactly these sections:

## 1. Resume tweaks
5-7 bullet points rewritten from the candidate's real experience, using the job's keywords where they truthfully apply. Then a one-line suggested resume summary.

## 2. Cover letter
Under 220 words. Specific to this company and role.

## 3. LinkedIn / email message to HR
Under 80 words.

## 4. Gaps and how to address them
Missing skills from the job, and one honest line for each on how to handle it in an interview."""


def write_application(llm, model: str, cfg: dict, resume: str, row) -> str:
    """Returns the application kit as Markdown. `llm` is a Claude or Gemini client."""
    text = llm.ask(
        model=model,
        system=build_writer_prompt(cfg, resume),
        user=TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
        effort="medium",
        max_tokens=16000,
    )
    score = row["score"] if row["score"] is not None else "not scored"
    header = "\n".join([
        f"# {row['title']} - {row['company']}",
        "",
        f"- Location: {row['location']}",
        f"- Apply: {row['url']}",
        f"- Match score: {score}",
        "",
        "---",
        "",
    ])
    return header + "\n" + text + "\n"


# ================================================================== full tailored resume (on demand)
_STR = {"type": "string"}
_STRS = {"type": "array", "items": _STR}


def _obj(**props) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


RESUME_SCHEMA = _obj(
    name=_STR,
    headline={
        "type": "string",
        "description": "Tailored target role headline matching this job's title and core matching stack",
    },
    contact=_obj(email=_STR, phone=_STR, location=_STR, links=_STRS),
    summary={
        "type": "string",
        "description": "2-3 crisp sentences directly addressing this job's requirements, years/scope, and real matching experience",
    },
    skills={
        "type": "array",
        "items": _obj(group=_STR, items=_STRS),
        "description": "Grouped skills mirrored to the job description's terminology and priority order. Trim off-target clutter.",
    },
    experience={
        "type": "array",
        "items": _obj(title=_STR, company=_STR, location=_STR, start=_STR, end=_STR, bullets=_STRS),
        "description": "Work history with bullets reordered by job relevance and actively rewritten using the job's terminology.",
    },
    projects={
        "type": "array",
        "items": _obj(name=_STR, link=_STR, tech=_STRS, bullets=_STRS),
        "description": "Projects ordered by relevance to this job, with tech tags and bullets rewritten around the job's stack.",
    },
    education={"type": "array", "items": _obj(degree=_STR, school=_STR, year=_STR, details=_STR)},
    certifications={"type": "array", "items": _STR, "description": "Relevant and user-confirmed certifications only."},
    other_sections={"type": "array", "items": _obj(title=_STR, items=_STRS),
                    "description": "Any other resume sections worth keeping (awards, languages...)"},
    layout={"type": "string", "enum": ["experience_first", "projects_first"],
            "description": "Use 'projects_first' when career-switching or projects match the job much better than work history; otherwise 'experience_first'"},
    notes=_obj(
        keywords_used={"type": "array", "items": _STR,
                       "description": "Job keywords naturally worked into summary, skills, experience, or projects"},
        not_claimed={"type": "array", "items": _STR,
                     "description": "Skills/requirements the job asks for that were NOT confirmed and are honestly left out"},
        changes={"type": "string", "description": "2-3 sentences: specific sections, bullets, and projects tailored for this job"},
        fit_warning={"type": "string", "description": "1 concise honest warning ONLY if there is a major experience gap (e.g. 2 yr vs 5+ yr) or domain mismatch (non-tech vs tech); empty string otherwise"},
        shortlist_tip={"type": "string", "description": "1 short practical tip to boost shortlist odds for this specific job"},
    ),
)

TAILOR_DESC_CAP = 12000

TAILOR_AUDIT_SCHEMA = _obj(
    fit_tier={"type": "string", "enum": ["strong", "partial_gap", "experience_gap", "domain_mismatch"]},
    match_pct={"type": "integer", "description": "Realistic 0-100 JD fit percentage based on the candidate's current resume"},
    jd_target_title=_STR,
    jd_required_years=_STR,
    candidate_years=_STR,
    headline_summary={"type": "string", "description": "1-2 direct sentences explaining fit, major gaps (e.g. years or domain), and what will help get shortlisted"},
    warnings=_STRS,
    must_have_skills={"type": "array", "items": _STR, "description": "Top concrete skills/tools/concepts required by this job (up to 15)"},
    missing_skills={
        "type": "array",
        "items": _obj(
            skill=_STR,
            importance={"type": "string", "enum": ["must_have", "nice_to_have"]},
            suggested_targets=_STRS,
            question=_STR,
        ),
    },
    experience_prompts={
        "type": "array",
        "items": _obj(id=_STR, label=_STR, question=_STR, quick_options=_STRS, placeholder=_STR),
    },
    project_prompts={
        "type": "array",
        "items": _obj(id=_STR, target_project=_STR, question=_STR, quick_options=_STRS, suggestion=_STR),
    },
    cert_suggestions={
        "type": "array",
        "items": _obj(name=_STR, why=_STR, question=_STR),
    },
    metric_prompts={
        "type": "array",
        "items": _obj(bullet=_STR, question=_STR),
    },
    shortlist_advice=_STRS,
)

TAILOR_AUDIT_TASK = """Audit how well the candidate's resume fits this job BEFORE rewriting, so we can be honest about gaps and ask the candidate for confirmation instead of fabricating facts.

<job>
{job}
</job>

Instructions:
1. Identify the job's target role title, required years of experience, candidate's visible years of experience, and the top concrete must_have_skills (up to 15).
2. Classify fit_tier:
   - "domain_mismatch": Candidate's background is in a different field (e.g. non-tech applying to software engineering, or unrelated stack with <30% core overlap).
   - "experience_gap": Core stack aligns reasonably, OR transferable, but candidate's visible years are meaningfully below what the job requires (e.g. ~2 yrs vs 5+ yrs) or lacks senior ownership signals.
   - "partial_gap": Right domain & level, but missing 2+ important skills, a relevant project example, metrics, or certifications asked by the JD.
   - "strong": Core stack, domain, and experience level fit well with minimal or zero blockers.
3. warnings: Be direct and honest. Explicitly call out domain mismatches ("Non-tech background vs Tech role — rewriting wording alone won't pass technical screening without verified projects/skills") or experience gaps ("JD asks for 5+ yrs; resume shows ~X yrs — strict ATS may filter unless hidden experience or senior ownership is highlighted"). Keep empty if none.
4. missing_skills (up to 8 most impactful missing JD skills): For each, say if it is "must_have" or "nice_to_have", give 2-3 suggested_targets from the candidate's actual resume (e.g. "Experience: <Company>", "Projects: <Project>", "Skills & Summary") where it could be woven if true, and ask a short direct question ("Have you used Docker in work, freelance, or personal projects?").
5. experience_prompts (up to 3): Only when experience/seniority/domain has a gap — ask about unlisted internships, freelance, open-source, transferable duties, or senior ownership (architecture, PR reviews, mentoring, incident debugging). ALWAYS include 2-4 crisp 1-tap `quick_options` (short factual phrases the candidate can click instead of typing, e.g. "Owned end-to-end feature delivery to production", "Debugged production incidents & performance bottlenecks").
6. project_prompts (up to 3): Check if the candidate's Projects section lacks proof of the JD's core stack/architecture. Either ask if an existing project used that tech/feature, or ask if they have a side/course/GitHub project to add, ALWAYS include 2-3 clickable `quick_options` (angles or features they can tick for that project), and provide a concrete shortlist suggestion.
7. cert_suggestions (up to 3): Only if the JD asks for or strongly benefits from certifications/courses (cloud, security, data, tech stack).
8. metric_prompts (up to 3): Pick the weakest resume bullets that lack measurable numbers and ask what real result/number they can confirm.
9. shortlist_advice (2-4 crisp actionable bullets): Concrete steps to maximize shortlist odds for THIS specific job."""


TAILOR_TASK = """Rewrite and deeply tailor the candidate's COMPLETE resume specifically for this job. Do NOT return a near-clone of the master resume: every section must visibly adapt to THIS job description while staying 100% truthful.

<job>
{job}
</job>
{score_hints_block}{confirmations_block}
Strict tailoring rules (every section):
1. HEADLINE: Write a fresh target headline matching THIS job's exact title/focus + top 3-4 matching tools/skills (do NOT copy the master headline unchanged unless it already matches 100%).
2. SUMMARY: Write 2-3 punchy, job-specific sentences addressing THIS job's top requirements, verified years/scope, and matching stack (never reuse the master summary verbatim; if career-transition/gap strategy was chosen, highlight transferable ownership + confirmed projects/learning).
3. SKILLS: Mirror the job description's exact skill terminology and order the job's highest-priority stack FIRST. Prune or condense off-target/irrelevant skills that weaken ATS focus for THIS role. Include all user-confirmed skills.
4. EXPERIENCE:
   - Keep real employers, job titles, and dates truthful (NEVER invent employers, titles, or employment dates).
   - Do NOT copy-paste bullets verbatim from <candidate_resume>: actively REORDER and REWRITE bullets in the most relevant roles so they lead with responsibilities and outcomes matching THIS job's vocabulary and domain (keeping original numbers truthful + applying user-confirmed metrics).
   - Example of truthful reframing: "Built UI components in React" -> for a JD asking for "scalable design systems & frontend performance", rewrite as "Engineered reusable React UI components supporting scalable frontend architecture" (same real fact, JD-aligned phrasing).
   - IMPORTANT: Weave every confirmed skill placed in Experience directly into concrete bullets of that role (never leave confirmed skills only in the Skills section).
   - Condense old or unrelated roles (or non-tech roles during a transition) to 1-2 short transferable bullets.
5. PROJECTS:
   - Reorder projects so the closest match to THIS job is #1.
   - Rewrite project tech tags and bullets around THIS job's stack/requirements.
   - Include any new or expanded project details confirmed in <confirmed_additions>.
6. CERTIFICATIONS: Include relevant certifications and any user-confirmed certifications/courses.
7. LENGTH & NOTES: Fit cleanly on 1-2 pages. Leave absent sections empty. Populate notes.keywords_used with JD keywords worked into bullets/projects/summary, notes.not_claimed with unconfirmed/missing JD requirements honestly omitted, and notes.changes with exact sections/bullets/projects modified."""


def _format_score_hints(row) -> str:
    try:
        keys = row.keys() if hasattr(row, "keys") else ()
        if not keys:
            return ""
        import json as _json
        matching = _json.loads(row["matching"]) if ("matching" in keys and row["matching"]) else []
        missing = _json.loads(row["missing"]) if ("missing" in keys and row["missing"]) else []
        reason = str(row["reason"] or "").strip() if "reason" in keys else ""
        if not matching and not missing and not reason:
            return ""
        lines = ["\n<prior_fit_analysis>"]
        if matching:
            lines.append(f"- Matching JD skills to spotlight in headline, summary & top bullets: {', '.join(str(x) for x in matching[:15])}")
        if missing:
            lines.append(f"- Missing JD skills (DO NOT claim unless confirmed in <confirmed_additions>): {', '.join(str(x) for x in missing[:15])}")
        if reason:
            lines.append(f"- Fit note: {reason[:400]}")
        lines.append("</prior_fit_analysis>\n")
        return "\n".join(lines)
    except Exception:
        return ""


def _format_confirmations(confirmations: dict | None) -> str:
    if not confirmations or not isinstance(confirmations, dict):
        return ""
    lines: list[str] = ["\n<confirmed_additions>",
                        "The candidate explicitly confirmed these additional TRUE facts to include and weave into the resume:"]
    strategy = str(confirmations.get("strategy") or "").strip()
    if strategy == "hybrid_projects_first":
        lines.append("- Layout/focus preference: Prioritize verified Projects and Technical Skills ahead of unrelated work history.")
    elif strategy == "transferable":
        lines.append("- Framing preference: Emphasize transferable analytical/technical/product ownership from prior roles alongside confirmed tech skills/projects.")

    for item in confirmations.get("confirmed_skills") or []:
        if not isinstance(item, dict) or not str(item.get("skill") or "").strip():
            continue
        sk = str(item["skill"]).strip()
        pl = str(item.get("placement") or "experience").strip()
        ctx_note = str(item.get("context") or "").strip()
        target = str(item.get("target") or "").strip()
        detail = f" — Placement: {pl}" + (f" ({target})" if target else "") + (f"; Real context: {ctx_note}" if ctx_note else "")
        lines.append(f"- Confirmed skill: {sk}{detail}")

    for item in confirmations.get("experience_notes") or []:
        if isinstance(item, dict) and str(item.get("answer") or "").strip():
            lbl = str(item.get("label") or "Confirmed experience detail").strip()
            lines.append(f"- {lbl}: {str(item['answer']).strip()}")

    for item in confirmations.get("project_updates") or []:
        if isinstance(item, dict) and str(item.get("answer") or "").strip():
            tgt = str(item.get("target_project") or "Project").strip()
            lines.append(f"- Project ({tgt}): {str(item['answer']).strip()}")

    for cert in confirmations.get("confirmed_certs") or []:
        if str(cert or "").strip():
            lines.append(f"- Confirmed certification/course: {str(cert).strip()}")

    for item in confirmations.get("metric_answers") or []:
        if isinstance(item, dict) and str(item.get("answer") or "").strip():
            b = str(item.get("bullet") or "").strip()
            ans = str(item["answer"]).strip()
            lines.append(f"- Confirmed metric for bullet \"{b[:140]}\": {ans}")

    extra = str(confirmations.get("custom_notes") or "").strip()
    if extra:
        lines.append(f"- Additional candidate note: {extra[:1000]}")

    lines.append("</confirmed_additions>\n")
    return "\n".join(lines) if len(lines) > 3 else ""


def clean_tailor_audit(data) -> dict:
    """Validate Step 1 JD fit audit payload."""
    if not isinstance(data, dict):
        raise ValueError("Tailor audit must be an object")

    def s(v, n=600):
        return str(v or "").strip()[:n]

    def slist(v, limit=15, maxlen=240):
        return [s(x, maxlen) for x in (v if isinstance(v, list) else []) if s(x, maxlen)][:limit]

    tier = str(data.get("fit_tier") or "partial_gap").strip()
    if tier not in ("strong", "partial_gap", "experience_gap", "domain_mismatch"):
        tier = "partial_gap"
    try:
        pct = max(0, min(100, int(data.get("match_pct") or 0)))
    except (TypeError, ValueError):
        pct = 0

    missing_skills = []
    for x in (data.get("missing_skills") or [])[:10]:
        if isinstance(x, dict) and s(x.get("skill"), 100):
            imp = "must_have" if x.get("importance") == "must_have" else "nice_to_have"
            missing_skills.append({
                "skill": s(x.get("skill"), 100),
                "importance": imp,
                "suggested_targets": slist(x.get("suggested_targets"), 4, 120),
                "question": s(x.get("question"), 300),
            })

    exp_prompts = []
    for i, x in enumerate((data.get("experience_prompts") or [])[:4]):
        if isinstance(x, dict) and s(x.get("question"), 400):
            exp_prompts.append({
                "id": s(x.get("id") or f"exp_{i+1}", 60),
                "label": s(x.get("label") or "Experience detail", 140),
                "question": s(x.get("question"), 400),
                "quick_options": slist(x.get("quick_options"), 5, 160),
                "placeholder": s(x.get("placeholder"), 200),
            })

    proj_prompts = []
    for i, x in enumerate((data.get("project_prompts") or [])[:4]):
        if isinstance(x, dict) and s(x.get("question"), 400):
            proj_prompts.append({
                "id": s(x.get("id") or f"proj_{i+1}", 60),
                "target_project": s(x.get("target_project") or "New project", 140),
                "question": s(x.get("question"), 400),
                "quick_options": slist(x.get("quick_options"), 5, 160),
                "suggestion": s(x.get("suggestion"), 300),
            })

    certs = []
    for x in (data.get("cert_suggestions") or [])[:4]:
        if isinstance(x, dict) and s(x.get("name"), 140):
            certs.append({
                "name": s(x.get("name"), 140),
                "why": s(x.get("why"), 250),
                "question": s(x.get("question"), 300),
            })

    metrics = []
    for x in (data.get("metric_prompts") or [])[:4]:
        if isinstance(x, dict) and s(x.get("bullet"), 300) and s(x.get("question"), 300):
            metrics.append({
                "bullet": s(x.get("bullet"), 300),
                "question": s(x.get("question"), 300),
            })

    out = {
        "fit_tier": tier,
        "match_pct": pct,
        "jd_target_title": s(data.get("jd_target_title"), 160),
        "jd_required_years": s(data.get("jd_required_years"), 80),
        "candidate_years": s(data.get("candidate_years"), 80),
        "headline_summary": s(data.get("headline_summary"), 500),
        "warnings": slist(data.get("warnings"), 6, 350),
        "must_have_skills": slist(data.get("must_have_skills"), 15, 100),
        "missing_skills": missing_skills,
        "experience_prompts": exp_prompts,
        "project_prompts": proj_prompts,
        "cert_suggestions": certs,
        "metric_prompts": metrics,
        "shortlist_advice": slist(data.get("shortlist_advice"), 6, 350),
    }
    out["needs_confirmation"] = bool(
        tier != "strong"
        or out["warnings"]
        or missing_skills
        or exp_prompts
        or proj_prompts
        or certs
        or metrics
    )
    return out


def analyze_tailor_fit(llm, model: str, cfg: dict, resume: str, row) -> dict:
    """Step 1: Audit fit & gaps between the candidate's resume and job description before rewriting."""
    max_chars = max(int(cfg["ai"]["max_description_chars"]), TAILOR_DESC_CAP)
    raw = llm.ask(
        model=model,
        system=build_writer_prompt(cfg, resume),
        user=TAILOR_AUDIT_TASK.format(job=format_job(row, max_chars)),
        effort="low",
        max_tokens=4500,
        schema=TAILOR_AUDIT_SCHEMA,
    )
    return clean_tailor_audit(raw)


def _resume_dict_text(r: dict) -> str:
    parts = [r.get("headline") or "", r.get("summary") or ""]
    for g in r.get("skills") or []:
        parts.append(g.get("group") or "")
        parts.extend(g.get("items") or [])
    for e in r.get("experience") or []:
        parts.extend([e.get("title") or "", *(e.get("bullets") or [])])
    for p in r.get("projects") or []:
        parts.extend([p.get("name") or "", *(p.get("tech") or []), *(p.get("bullets") or [])])
    parts.extend(r.get("certifications") or [])
    return "\n".join(str(x) for x in parts if x)


def compute_jd_coverage(master_resume: str, tailored: dict, must_have_skills: list[str] | None = None, row=None) -> dict:
    """Deterministic keyword coverage before vs after tailoring (0 AI calls)."""
    keywords = [str(k).strip() for k in (must_have_skills or []) if str(k).strip()]
    if not keywords and row:
        try:
            raw_m = row["matching"] if "matching" in row.keys() else None
            raw_x = row["missing"] if "missing" in row.keys() else None
            import json as _json
            for blob in (raw_m, raw_x):
                if blob:
                    for item in _json.loads(blob):
                        if str(item).strip() and str(item).strip() not in keywords:
                            keywords.append(str(item).strip())
        except Exception:
            pass
    if not keywords:
        notes = tailored.get("notes") or {}
        keywords = list(dict.fromkeys([
            *[str(k).strip() for k in (notes.get("keywords_used") or []) if str(k).strip()],
            *[str(k).strip() for k in (notes.get("not_claimed") or []) if str(k).strip()],
        ]))
    keywords = keywords[:18]
    if not keywords:
        return {"before_pct": None, "after_pct": None, "matched": [], "missing": [], "total_keywords": 0}

    master_low = (master_resume or "").lower()
    after_low = _resume_dict_text(tailored).lower()

    def _has(blob: str, kw: str) -> bool:
        k = kw.lower().strip()
        if not k:
            return False
        if len(k) <= 3 and k.isalnum():
            return bool(re.search(rf"(?<![a-z0-9]){re.escape(k)}(?![a-z0-9])", blob))
        return k in blob

    before_hits = [k for k in keywords if _has(master_low, k)]
    after_hits = [k for k in keywords if _has(after_low, k)]
    after_missing = [k for k in keywords if k not in after_hits]
    return {
        "before_pct": round(100 * len(before_hits) / len(keywords)),
        "after_pct": round(100 * len(after_hits) / len(keywords)),
        "matched": after_hits,
        "missing": after_missing,
        "total_keywords": len(keywords),
    }


REFINE_TASK = """Update the candidate's current tailored resume to incorporate their newly confirmed updates, skills, projects, certifications, metrics, or layout preference for this job.

<job>
{job}
</job>

<current_tailored_resume>
{current_resume}
</current_tailored_resume>
{requested_updates}
Rules:
- Preserve everything strong from <current_tailored_resume> (same real employers, titles, dates, education) while cleanly integrating every item in <confirmed_additions>.
- NEVER leave newly confirmed skills only in the Skills section: weave each confirmed skill (`placement = experience` or `project`) into a concrete, natural bullet of the target role or project using the job description's language.
- Add any confirmed projects/project updates to `projects`, any confirmed certifications to `certifications`, and apply confirmed metrics to matching bullets.
- Move resolved items from `notes.not_claimed` into `notes.keywords_used`, and keep genuinely unconfirmed JD requirements in `notes.not_claimed`.
- Set `layout` to `'projects_first'` if the candidate requested `hybrid_projects_first`, else keep `'experience_first'` (unless `layout_preference` specifies otherwise).
- Summarize exact refinements made in `notes.changes`."""


def tailor_resume(llm, model: str, cfg: dict, resume: str, row, confirmations: dict | None = None) -> dict:
    """A complete resume tailored to one job, as structured data (rendered and edited in the web app)."""
    max_chars = max(int(cfg["ai"]["max_description_chars"]), TAILOR_DESC_CAP)
    return llm.ask(
        model=model,
        system=build_writer_prompt(cfg, resume),
        user=TAILOR_TASK.format(
            job=format_job(row, max_chars),
            score_hints_block=_format_score_hints(row),
            confirmations_block=_format_confirmations(confirmations),
        ),
        effort="high",
        max_tokens=16000,
        schema=RESUME_SCHEMA,
    )


def refine_resume(llm, model: str, cfg: dict, resume: str, current_resume: dict, row, updates: dict) -> dict:
    """Surgically update an existing tailored resume with user-confirmed skills, projects, metrics, or layout."""
    import json as _json

    max_chars = max(int(cfg["ai"]["max_description_chars"]), TAILOR_DESC_CAP)
    return llm.ask(
        model=model,
        system=build_writer_prompt(cfg, resume),
        user=REFINE_TASK.format(
            job=format_job(row, max_chars),
            current_resume=_json.dumps(current_resume, ensure_ascii=False),
            requested_updates=_format_confirmations(updates) or "\n<confirmed_additions>\nApply layout/formatting refresh.\n</confirmed_additions>\n",
        ),
        effort="high",
        max_tokens=16000,
        schema=RESUME_SCHEMA,
    )


def clean_resume(data) -> dict:
    """Validate a tailored resume (from the AI or edited by the user) into the expected shape."""
    def s(v, n=2000):
        return str(v or "").strip()[:n]

    def lst(v, n=60):
        return [s(x, 600) for x in (v if isinstance(v, list) else []) if str(x or "").strip()][:n]

    def objs(v, fields, lists=()):
        out = []
        for o in (v if isinstance(v, list) else [])[:40]:
            if isinstance(o, dict):
                out.append({**{f: s(o.get(f)) for f in fields}, **{f: lst(o.get(f)) for f in lists}})
        return out

    if not isinstance(data, dict):
        raise ValueError("Resume must be an object")
    c = data.get("contact") if isinstance(data.get("contact"), dict) else {}
    n = data.get("notes") if isinstance(data.get("notes"), dict) else {}
    return {
        "name": s(data.get("name"), 120),
        "headline": s(data.get("headline"), 200),
        "contact": {"email": s(c.get("email"), 200), "phone": s(c.get("phone"), 60),
                    "location": s(c.get("location"), 120), "links": lst(c.get("links"), 8)},
        "summary": s(data.get("summary"), 1500),
        "skills": objs(data.get("skills"), ["group"], ["items"]),
        "experience": objs(data.get("experience"), ["title", "company", "location", "start", "end"], ["bullets"]),
        "projects": objs(data.get("projects"), ["name", "link"], ["tech", "bullets"]),
        "education": objs(data.get("education"), ["degree", "school", "year", "details"]),
        "certifications": lst(data.get("certifications"), 30),
        "other_sections": objs(data.get("other_sections"), ["title"], ["items"]),
        "layout": "projects_first" if data.get("layout") == "projects_first" else "experience_first",
        "notes": {
            "keywords_used": lst(n.get("keywords_used"), 40),
            "not_claimed": lst(n.get("not_claimed"), 40),
            "changes": s(n.get("changes"), 1000),
            "fit_warning": s(n.get("fit_warning"), 400),
            "shortlist_tip": s(n.get("shortlist_tip"), 400),
        },
    }


# ================================================================== cover letter + email to HR (on demand)
COVER_TASK = """Write a cover letter for this job.

<job>
{job}
</job>

- 200-280 words, plain text, no Markdown.
- Start with "Dear Hiring Manager," (or the hiring team of the company), end with "Sincerely," and the
  candidate's name from the resume on the next line.
- Paragraph 1: the role and one specific reason this company/role fits. Paragraph 2-3: two or three
  concrete achievements from the resume that match the job's needs. Last paragraph: short, confident close.
- Only facts from the resume. Specific to this company and role, not generic."""

EMAIL_SCHEMA = {
    "type": "object",
    "properties": {
        "subject": {"type": "string", "description": "Email subject line, under 80 characters"},
        "body": {"type": "string", "description": "Plain-text email body"},
    },
    "required": ["subject", "body"],
    "additionalProperties": False,
}

EMAIL_TASK = """Write a short email to the recruiter / HR for this job, sent together with the resume.

<job>
{job}
</job>

- Subject: role name + candidate name, e.g. "Application: Frontend Developer - Asha Sharma".
- Body: 90-140 words, plain text. Greeting ("Hi Hiring Team,"), why the candidate fits in 2-3 sentences
  with one concrete fact from the resume, mention the resume is attached, a polite call to action,
  and a sign-off with the candidate's name (and phone/email if the resume has them).
- Only facts from the resume."""


def write_cover_letter(llm, model: str, cfg: dict, resume: str, row) -> str:
    return llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="medium", max_tokens=8000,
        user=COVER_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
    ).strip()


def write_hr_email(llm, model: str, cfg: dict, resume: str, row) -> dict:
    out = llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="medium", max_tokens=8000,
        user=EMAIL_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
        schema=EMAIL_SCHEMA,
    )
    return clean_email(out)


def clean_email(data) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Email must be an object")
    return {"subject": str(data.get("subject") or "").strip()[:300],
            "body": str(data.get("body") or "").strip()[:10000]}


# ================================================================== LinkedIn connection note (on demand)
NOTE_LIMIT = 300  # LinkedIn's limit for a connection-request note

NOTE_TASK = """Write a LinkedIn connection-request note from the candidate to {who} about this job.

<job>
{job}
</job>

- At most 280 characters (LinkedIn allows 300). Plain text, no emoji, no hashtags, no links.
- Greet the person by first name if given ("Hi Priya,"), otherwise "Hi,".
- Name the role, give ONE concrete reason the candidate fits (a fact from the resume), and ask politely
  if they'd be open to a quick look at the profile / to connect. No begging, no "Dear Sir/Madam".
- Only facts from the resume. Return only the note text."""


def write_connection_note(llm, model: str, cfg: dict, resume: str, row, name: str = "", headline: str = "") -> str:
    who = f"{name} ({headline})" if name and headline else (name or "a recruiter at the company")
    text = llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="low", max_tokens=2000,
        user=NOTE_TASK.format(who=who, job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
    )
    return clean_note(text)


def clean_note(text) -> str:
    """Plain text within LinkedIn's limit; cut at a sentence/word end, never mid-word."""
    t = re.sub(r"\s+", " ", str(text or "")).strip().strip('"').strip()
    if len(t) <= NOTE_LIMIT:
        return t
    cut = t[:NOTE_LIMIT]
    end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
    return cut[:end + 1] if end > 150 else cut[:cut.rfind(" ")].rstrip(",;:") + "…"


# ================================================================== answers for application-form questions (on demand)
FORM_ANSWERS_SCHEMA = {
    "type": "object",
    "properties": {
        "answers": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "ref": {"type": "string", "description": "The question's ref, exactly as given"},
                    "answer": {"type": "string", "description": "The answer, or an empty string to leave it to the candidate"},
                },
                "required": ["ref", "answer"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["answers"],
    "additionalProperties": False,
}

FORM_ANSWERS_TASK = """The candidate is filling in the application form for this job. Write their answers to the
questions below, in the first person, as the candidate.

<job>
{job}
</job>

<candidate_details>
{details}
</candidate_details>

<questions>
{questions}
</questions>

Rules:
- Use only facts from the resume and the candidate details. Never invent experience, numbers, employers or skills.
- Make each answer specific to this company and role, using the job post. Plain text, no Markdown, no greeting.
- Keep each answer within its max_chars. Short-answer questions get one or two sentences.
- If answering needs a fact you don't have (salary, visa or work permit, availability or joining date, willingness
  to relocate or work shifts, personal details, references, yes/no eligibility), return an empty answer: the
  candidate answers it.
- Return every ref once."""


def write_form_answers(llm, model: str, cfg: dict, resume: str, row, details: dict, questions: list[dict]) -> dict:
    """{ref: answer} for open questions on an application form. Empty answers mean "the candidate answers this"."""
    qs = "\n".join(
        f'<question ref="{q["ref"]}" max_chars="{q["max_chars"]}">{q["question"]}</question>' for q in questions)
    info = "\n".join(f"{k}: {v}" for k, v in details.items() if v not in ("", None))
    out = llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="medium", max_tokens=8000,
        user=FORM_ANSWERS_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"])),
                                      details=info or "(none)", questions=qs),
        schema=FORM_ANSWERS_SCHEMA,
    )
    if not isinstance(out, dict) or not isinstance(out.get("answers"), list):
        raise ValueError("Form answers must be an object with answers")
    limits = {q["ref"]: q["max_chars"] for q in questions}
    answers = {}
    for a in out["answers"]:
        if isinstance(a, dict) and a.get("ref") in limits:
            text = re.sub(r"\s+\n", "\n", str(a.get("answer") or "")).strip()
            answers[a["ref"]] = text[: limits[a["ref"]]].rstrip()
    return answers
