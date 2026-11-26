"""The agent's run for one user: fetch (shared pool) -> free filter -> dedupe -> AI score -> report."""
from __future__ import annotations

import logging
from dataclasses import asdict, dataclass, field
from typing import Callable

from . import db, jobpool
from .account import UserContext
from .llm import LLMError
from .prefilter import run_filter, signature
from .providers import choose, make_ai, no_key_message
from .scorer import build_system_prompt, score_job
from .sources import SourceKeys, plan, too_old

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
    billing: str = "none"
    cost_tracked: bool = True      # False for Gemini: the price is not known here
    sources_fetched: int = 0
    sources_cached: int = 0
    filtered_out: dict = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def source_keys(ctx: UserContext) -> SourceKeys:
    """The user's own Adzuna keys win; otherwise the platform's keys are used."""
    pk = ctx.platform_keys or {}
    own_adzuna = ctx.adzuna_app_id and ctx.adzuna_app_key
    return SourceKeys(
        adzuna_app_id=ctx.adzuna_app_id if own_adzuna else pk.get("adzuna_app_id"),
        adzuna_app_key=ctx.adzuna_app_key if own_adzuna else pk.get("adzuna_app_key"),
        jooble_key=pk.get("jooble_key"),
        jsearch_key=pk.get("jsearch_key"),
    )


def run(ctx: UserContext, use_ai: bool = True, progress: Callable[[str], None] = log.info) -> RunResult:
    res = RunResult()
    cfg, uid = ctx.cfg, ctx.user_id
    conn = db.connect()
    llm = None
    ai = None
    try:
        queries, notes = plan(cfg, source_keys(ctx))
        progress(f"Fetching jobs from {len({q.source for q in queries})} sources ({len(queries)} searches)...")
        for n in notes:
            progress(n)
        pooled = jobpool.collect(conn, queries)
        res.sources_fetched, res.sources_cached = pooled.fetched_queries, pooled.cached_queries
        if pooled.errors:
            progress(f"{len(pooled.errors)} searches failed (kept older results where possible).")
            res.errors.extend(pooled.errors[:10])
        max_days = int(cfg["search"].get("max_job_age_days") or 0)
        jobs = [j for j in pooled.jobs if not too_old(j.posted, max_days)]
        res.fetched = len(jobs)
        progress(f"{len(jobs)} recent jobs ({pooled.cached_queries} searches reused from today's shared cache).")

        progress(f"Filtering {len(jobs)} jobs (free, no AI)...")
        already = {signature(t, c) for t, c in db.job_titles(conn, uid)}
        report = run_filter(jobs, cfg, seen_signatures=already)
        kept = report.kept
        res.passed_filter = len(kept)
        res.filtered_out = dict(report.rejected)
        progress(f"Filtered out: {report.summary()}.")
        if cfg.get("profile", {}).get("experience_years") is None:
            progress("Tip: set your years of experience in Settings so too-senior jobs are filtered out.")

        known = db.known_keys(conn, uid)
        for job, matched in kept:
            if job.key not in known:
                db.insert_job(conn, uid, job, matched)
                known.add(job.key)
                res.new_jobs += 1
        progress(f"{res.passed_filter} passed the filter, {res.new_jobs} are new.")

        choice = choose(ctx) if use_ai else None
        if use_ai and not choice:
            msg = no_key_message(ctx)
            progress("AI scoring skipped: " + msg)
            res.errors.append(msg)
            use_ai = False
        if use_ai and not ctx.resume:
            progress("AI scoring skipped: " + NO_RESUME_MSG)
            res.errors.append(NO_RESUME_MSG)
            use_ai = False

        if use_ai:
            res.billing = choice.billing
            cap = int(cfg["ai"]["max_jobs_to_score_per_run"])
            if choice.billing == "platform":
                cap = min(cap, int((ctx.platform or {}).get("max_jobs_to_score_per_run", 15)))
            todo = db.unscored(conn, uid, cap)
            if todo:
                try:
                    ai = make_ai(ctx)
                except LLMError as e:
                    progress(f"AI scoring skipped: {e}")
                    res.errors.append(str(e))
                    todo = []
                else:
                    llm = ai.llm
                    who = "platform key" if ai.billing == "platform" else "your key"
                    progress(f"Using {ai.provider} ({ai.scoring_model}, {who}) for scoring.")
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
        res.cost_tracked = not (llm and llm.cost.free_calls and llm.cost.free_calls == llm.cost.calls)
        res.cost_summary = llm.cost.summary() if llm else "AI cost: $0.00 (no AI calls)"
        res.top_matches = len(db.top_matches(conn, uid, int(cfg["ai"]["show_min_score"])))
        progress(f"Done. {res.new_jobs} new jobs, {res.scored} scored by AI; {res.top_matches} good matches "
                 f"waiting for your review. {res.cost_summary}")
        return res
    finally:
        try:
            db.record_usage(conn, uid, "run", res.billing, ai.provider if ai else None,
                            ai.scoring_model if ai else None, llm.cost if llm else None)
        finally:
            conn.close()
