"""The agent's run for one user: fetch (shared pool) -> free filter -> dedupe -> AI score -> report."""
from __future__ import annotations

import logging
from dataclasses import asdict, dataclass, field
from typing import Callable

from . import catalog, curated, db, jobpool
from .dedupe import Seen, dedupe
from .account import UserContext
from .llm import LLMError
from .prefilter import prefilter
from .providers import choose, make_ai, no_key_message
from .scorer import build_system_prompt, score_job
from .sources import SourceKeys, plan, too_old
from .trust import is_scam_text, too_little_to_score

log = logging.getLogger(__name__)

NO_RESUME_MSG = "Upload your resume on the Resume page so the AI can score jobs."


@dataclass
class RunResult:
    fetched: int = 0
    passed_filter: int = 0
    new_jobs: int = 0
    duplicates: int = 0            # same job found again (other search/source/ID), not saved twice
    scored: int = 0
    failed: int = 0
    top_matches: int = 0
    cost_usd: float = 0.0
    cost_summary: str = ""
    billing: str = "none"
    cost_tracked: bool = True      # False for Gemini: the price is not known here
    sources_fetched: int = 0
    sources_cached: int = 0
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def source_keys(ctx: UserContext) -> SourceKeys:
    """Job-source keys always come from the platform (set by the admin)."""
    pk = ctx.platform_keys or {}
    return SourceKeys(
        adzuna_app_id=pk.get("adzuna_app_id"),
        adzuna_app_key=pk.get("adzuna_app_key"),
        jooble_key=pk.get("jooble_key"),
        jsearch_key=pk.get("jsearch_key"),
        dataforseo_login=pk.get("dataforseo_login"),
        dataforseo_password=pk.get("dataforseo_password"),
        careerjet_affid=pk.get("careerjet_affid"),
        site_url=(ctx.platform or {}).get("app_url") or "",
    )


def quotas(ctx: UserContext) -> dict[str, jobpool.Quota]:
    """Request limits for the platform's paid/limited API keys."""
    plat = ctx.platform or {}
    return {
        "jsearch": jobpool.Quota(int(plat.get("jsearch_monthly_limit", 200)), "month"),
        "adzuna": jobpool.Quota(int(plat.get("adzuna_daily_limit", 200)), "day"),
        "dataforseo": jobpool.Quota(int(plat.get("dataforseo_daily_limit", 300)), "day"),
    }


def not_worth_scoring(row) -> bool:
    """Obvious scams (fee requests, WhatsApp-only contact) aren't worth AI money, and a listing without a real
    description would get a guess, not a score."""
    return is_scam_text(row) or too_little_to_score(row)


PEEK = 7  # rows of the progress screen's list


def _peek(cfg: dict, step: Callable[..., None]) -> Callable[[list], None]:
    """The jobs that fit, shown by name while the other searches are still going (the search takes a minute or two and
    an empty list looks broken). Only a preview: the real filter runs on everything at the end."""
    max_days = int(cfg["search"].get("max_job_age_days") or 0)
    best: dict[tuple[str, str], tuple[int, dict]] = {}
    seen: set[str] = set()

    def found(jobs: list) -> None:
        seen.update(j.key for j in jobs)
        for job, matched in prefilter([j for j in jobs if not too_old(j.posted, max_days)], cfg):
            row = {"title": job.title, "company": job.company, "description": job.description}
            if is_scam_text(row):
                continue
            best.setdefault((job.title.lower(), job.company.lower()),
                            (len(matched), {"title": job.title, "company": job.company, "location": job.location}))
        top = sorted(best.values(), key=lambda x: -x[0])[:PEEK]
        step(seen=len(seen), fits=len(best), waiting=[r for _n, r in top])

    return found


def run(ctx: UserContext, use_ai: bool = True, progress: Callable[[str], None] = log.info,
        step: Callable[..., None] = lambda **k: None) -> RunResult:
    """`step(phase=..., searched=..., ...)` gets the numbers the live progress screen shows (runs.RunState.live);
    `progress` gets the same story as log lines."""
    res = RunResult()
    cfg, uid = ctx.cfg, ctx.user_id
    queries, notes = plan(cfg, source_keys(ctx))
    progress(f"Fetching jobs from {len({q.source for q in queries})} sources ({len(queries)} searches)...")
    for n in notes:
        progress(n)
    step(phase="search", searched=0, searches=len(queries))
    # What is stored already, whoever's search brought it: on the screen in the first second, before any job site answers.
    conn = db.connect()
    try:
        systems = [r["system"] for r in conn.execute("SELECT DISTINCT system FROM company_catalog")]
        stored = jobpool.matching(conn, cfg, skip_sources=systems)
        if cfg["sources"].get("company_list", True):  # companies in the shared catalog, read once a day for everyone
            stored += catalog.jobs_for(conn, cfg)
    finally:
        conn.close()
    peek = _peek(cfg, step)
    if stored:
        peek(stored)
    pooled = jobpool.collect(None, queries, quotas(ctx), open_conn=db.connect,
                             on_search=lambda done, total: step(searched=done, searches=total),
                             on_found=peek)
    conn = db.connect()
    llm = None
    ai = None
    try:
        for n in pooled.notes:
            progress(n)
            res.errors.append(n)
        res.sources_fetched, res.sources_cached = pooled.fetched_queries, pooled.cached_queries
        if pooled.errors:
            progress(f"{len(pooled.errors)} searches failed (kept older results where possible).")
            res.errors.extend(pooled.errors[:10])
        have = {j.key for j in pooled.jobs}
        extra = [j for j in {j.key: j for j in stored}.values() if j.key not in have]
        if extra:
            progress(f"{len(extra)} more jobs we already had could fit your search.")
        pooled.jobs.extend(extra)
        max_days = int(cfg["search"].get("max_job_age_days") or 0)
        jobs = [j for j in pooled.jobs if not too_old(j.posted, max_days)]
        res.fetched = len(jobs)
        progress(f"{len(jobs)} recent jobs ({pooled.cached_queries} searches reused from today's shared cache).")

        progress(f"Filtering {len(jobs)} jobs (free, no AI)...")
        step(phase="filter", searched=len(queries), found=len(jobs))
        kept = prefilter(jobs, cfg)
        res.passed_filter = len(kept)

        known = db.known_keys(conn, uid)
        fresh = [(job, matched) for job, matched in kept if job.key not in known]
        # The same posting under another ID - from another search today, or saved on an earlier day.
        seen = Seen()
        for row in db.job_fingerprints(conn, uid):
            seen.add(row["title"], row["company"], row["location"], row["source"] or "")
        fresh, res.duplicates = dedupe(fresh, seen)
        if res.duplicates:  # Admin -> Sources shows how many copies dedupe saved users from
            db.record_source_usage(conn, "dedupe", jobs=res.duplicates)
        for job, matched in fresh:
            db.insert_job(conn, uid, job, matched)
            res.new_jobs += 1
        # Jobs the admin posted for users (from sites ApplyAlter doesn't fetch) that fit this user's search.
        res.new_jobs += curated.deliver_to(conn, uid, cfg, curated.active(conn))
        step(fit=res.passed_filter, new=res.new_jobs)
        dup_note = f" ({res.duplicates} duplicates skipped)" if res.duplicates else ""
        progress(f"{res.passed_filter} passed the filter, {res.new_jobs} are new{dup_note}.")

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
            cap = int(cfg["ai"]["max_jobs_to_score_per_run"])  # admin's setting (account.context applies it)
            # The extension scores listings without a description on the job's own page instead.
            todo = db.unscored(conn, uid, cap, skip=not_worth_scoring)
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
