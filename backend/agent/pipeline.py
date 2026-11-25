"""The agent's run for one user: fetch -> free filter -> dedupe -> AI score -> report."""
from __future__ import annotations

import logging
from dataclasses import asdict, dataclass, field
from typing import Callable

from . import db
from .account import UserContext
from .llm import LLMError
from .providers import key_for, make_ai, no_key_message
from .prefilter import prefilter
from .scorer import build_system_prompt, score_job
from .sources import fetch_all

log = logging.getLogger(__name__)

NO_RESUME_MSG = "Upload your resume in Settings so the AI can score jobs."


@dataclass
class RunResult:
    fetched: int = 0
    passed_filter: int = 0
    new_jobs: int = 0
    scored: int = 0
    failed: int = 0
    top_matches: int = 0
    cost_usd: float = 0.0
    cost_summary: str = ""
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def run(ctx: UserContext, use_ai: bool = True, progress: Callable[[str], None] = log.info) -> RunResult:
    res = RunResult()
    cfg, uid = ctx.cfg, ctx.user_id
    conn = db.connect()
    try:
        progress("Fetching jobs from sources...")
        jobs = fetch_all(cfg, (ctx.adzuna_app_id, ctx.adzuna_app_key))
        res.fetched = len(jobs)

        progress(f"Filtering {len(jobs)} jobs (free, no AI)...")
        kept = prefilter(jobs, cfg)
        res.passed_filter = len(kept)

        known = db.known_keys(conn, uid)
        for job, matched in kept:
            if job.key not in known:
                db.insert_job(conn, uid, job, matched)
                known.add(job.key)
                res.new_jobs += 1
        progress(f"{res.passed_filter} passed the filter, {res.new_jobs} are new.")

        if use_ai and not key_for(ctx):
            msg = no_key_message(cfg)
            progress("AI scoring skipped: " + msg)
            res.errors.append(msg)
            use_ai = False
        if use_ai and not ctx.resume:
            progress("AI scoring skipped: " + NO_RESUME_MSG)
            res.errors.append(NO_RESUME_MSG)
            use_ai = False

        llm = None
        if use_ai:
            todo = db.unscored(conn, uid, int(cfg["ai"]["max_jobs_to_score_per_run"]))
            if todo:
                try:
                    ai = make_ai(ctx)
                except LLMError as e:
                    progress(f"AI scoring skipped: {e}")
                    res.errors.append(str(e))
                    todo = []
                else:
                    llm = ai.llm
                    progress(f"Using {ai.provider} ({ai.scoring_model}) for scoring.")
                system_prompt = build_system_prompt(cfg, ctx.resume)
                for i, row in enumerate(todo, 1):
                    progress(f"AI scoring {i}/{len(todo)}: {row['title']} @ {row['company']}")
                    try:
                        db.save_score(conn, uid, row["id"], score_job(llm, ai.scoring_model, cfg, system_prompt, row))
                        res.scored += 1
                    except LLMError as e:
                        res.failed += 1
                        res.errors.append(f"{row['title']}: {e}")
                        log.warning("Scoring failed for job %s: %s", row["id"], e)
                        if "limit reached" in str(e):
                            progress("Stopping: AI provider limit reached. Remaining jobs will be scored next run.")
                            break
            else:
                progress("Nothing new to score.")

        res.cost_usd = round(llm.cost.usd, 4) if llm else 0.0
        res.cost_summary = llm.cost.summary() if llm else "AI cost: $0.00 (no AI calls)"
        res.top_matches = len(db.top_matches(conn, uid, int(cfg["ai"]["show_min_score"])))
        progress(f"Done. {res.top_matches} good matches. {res.cost_summary}")
        return res
    finally:
        conn.close()
