"""Agent runs: one at a time per user, shared by the web API and the daily scheduler.

The run's status lives in memory in the process that runs it (fast, what the dashboard polls), and is also saved
in the database (table run_state), so that:
  - the last run's result still shows after the server restarts;
  - a run that dies with its process (restart, redeploy, a free host going to sleep) shows as stopped, with a
    message to run it again, instead of disappearing or spinning forever;
  - another server process (if there ever is one) sees that a run is going and doesn't start a second one.
While a run is going, its row is refreshed every HEARTBEAT_SECONDS; a "running" row older than STALE_SECONDS
belonged to a process that is gone.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Callable

from . import activity, db, errors, pipeline
from .account import UserContext
from .pipeline import RunResult

log = logging.getLogger(__name__)

HEARTBEAT_SECONDS = 20
STALE_SECONDS = 120
SAVE_EVERY_SECONDS = 3  # progress lines are saved at most this often (the final state is always saved)
FIRST_SCORES = 10  # how many of the best jobs the first search scores (1 score each, charged as usual)
INTERRUPTED_MSG = ("The search stopped because our server restarted. Jobs it already found are saved. "
                   "Press \"Find jobs now\" to run it again.")


class RunState:
    def __init__(self) -> None:
        self.running = False
        self.log: list[str] = []
        self.result: dict | None = None
        self.error: str | None = None
        self.started_at: str | None = None
        self.finished_at: str | None = None
        self.trigger: str = "manual"   # 'manual' | 'auto' | 'first' (right after setup: also scores the best jobs)
        # Numbers for the live progress screen: phase (search / filter / score / done), searched, searches, found,
        # fit, new, scored, to_score, `seen` / `fits`: found and fitting so far while searching, `waiting`: names of jobs found but not scored yet, and `ranked`: the scored
        # jobs so far, best first.
        self.live: dict = {}

    def snapshot(self) -> dict:
        live = dict(self.live)
        if self.running and self.started_at:  # seconds so far, by the server's clock (the browser's may be off)
            live["elapsed"] = int((datetime.now() - datetime.fromisoformat(self.started_at)).total_seconds())
        return {"running": self.running, "log": self.log[-50:], "result": self.result, "error": self.error,
                "started_at": self.started_at, "finished_at": self.finished_at, "trigger": self.trigger,
                "live": live}


RUNS: dict[int, RunState] = defaultdict(RunState)
RUNS_LOCK = threading.Lock()

_EMPTY = RunState().snapshot()


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


# ------------------------------------------------------------------ database copy
def _save(user_id: int, snap: dict) -> None:
    """Write the user's run snapshot. Never breaks a run: a failed write is logged and skipped."""
    try:
        conn = db.connect()
        try:
            conn.execute("INSERT INTO run_state (user_id, state, updated_at) VALUES (?, ?, ?) "
                         "ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
                         (user_id, json.dumps(snap), _now()))
            conn.commit()
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - the user still sees the in-memory status
        log.warning("Couldn't save run state for user %s", user_id, exc_info=True)


def _load(user_id: int) -> dict | None:
    """The saved snapshot, with a dead run (not refreshed for STALE_SECONDS) turned into a stopped one."""
    try:
        conn = db.connect()
        try:
            row = conn.execute("SELECT state, updated_at FROM run_state WHERE user_id = ?", (user_id,)).fetchone()
        finally:
            conn.close()
    except Exception:  # noqa: BLE001
        log.warning("Couldn't read run state for user %s", user_id, exc_info=True)
        return None
    if not row:
        return None
    try:
        snap = {**_EMPTY, **json.loads(row["state"])}
    except (TypeError, ValueError):
        return None
    if snap["running"] and _stale(row["updated_at"]):
        snap.update(running=False, error=INTERRUPTED_MSG, finished_at=row["updated_at"])
        snap["log"] = (snap.get("log") or []) + [f"{datetime.fromisoformat(row['updated_at']):%H:%M:%S}  Stopped: the server restarted"]
        _save(user_id, snap)
    return snap


def _stale(updated_at: str) -> bool:
    try:
        return datetime.fromisoformat(updated_at) < datetime.now() - timedelta(seconds=STALE_SECONDS)
    except (TypeError, ValueError):
        return True


# ------------------------------------------------------------------ runs
def status(user_id: int) -> dict:
    """What the dashboard shows: this process's run if it has one, else the saved one."""
    with RUNS_LOCK:
        state = RUNS.get(user_id)
        if state is not None and state.started_at:
            return state.snapshot()
    return _load(user_id) or dict(_EMPTY)


def begin(user_id: int, trigger: str = "manual") -> dict | None:
    """Mark a run as started. None if this user already has one running (here or in another live process)."""
    with RUNS_LOCK:
        state = RUNS[user_id]
        if state.running:
            return None
    saved = _load(user_id)
    with RUNS_LOCK:
        if state.running or (saved and saved["running"]):
            return None
        state.__init__()
        state.running = True
        state.trigger = trigger
        state.started_at = _now()
        snap = state.snapshot()
    _save(user_id, snap)
    return snap


def _score_best(uid: int, score: Callable, step: Callable[..., None], result: dict) -> None:
    """After the first search: AI-score the best skill matches one by one, showing each as it comes, so the list is
    in a real order before the person starts reading. `score(conn, job_id)` -> (done, why not), and charges as usual.
    Stops at the first sign it can't go on (no sparks, AI down): the found jobs are there either way."""
    from .coins import NotEnoughCoins

    conn = db.connect()
    try:
        todo = db.unscored(conn, uid, FIRST_SCORES, skip=pipeline.not_worth_scoring)
        step(phase="score", scored=0, to_score=len(todo), ranked=[])
        ranked: list[dict] = []
        failed_in_a_row = 0
        for i, row in enumerate(todo):
            step(now={"title": row["title"], "company": row["company"]},
                 waiting=[{"title": r["title"], "company": r["company"], "location": r["location"]}
                          for r in todo[i + 1:]])
            try:
                ok, why = score(conn, row["id"])
            except NotEnoughCoins:
                result["no_sparks"] = True
                break
            if not ok:
                log.warning("First scores: job %s for user %s: %s", row["id"], uid, why)
                result["failed"] = result.get("failed", 0) + 1
                failed_in_a_row += 1
                if failed_in_a_row == 2:
                    break
                continue
            failed_in_a_row = 0
            got = db.get(conn, uid, row["id"])
            ranked.append({"id": got["id"], "title": got["title"], "company": got["company"],
                           "location": got["location"], "score": got["score"],
                           "skills": json.loads(got["skill_matches"] or "[]")[:3]})
            ranked.sort(key=lambda j: -(j["score"] or 0))
            result["scored"] = len(ranked)
            step(scored=len(ranked), ranked=list(ranked))
        step(now=None, waiting=[])
    except Exception as e:  # noqa: BLE001 - the search itself worked: its jobs must not look like a failed run
        log.exception("First scores failed for user %s", uid)
        errors.record("run", "first scores", e, user_id=uid)
    finally:
        conn.close()


def execute(ctx: UserContext, use_ai: bool, *, client: str = "server", score: Callable | None = None) -> RunResult | None:
    """Run the pipeline for a user whose run was `begin()`-ed. Blocks until done. `score`: also score the best jobs
    found (the first search, _score_best)."""
    uid = ctx.user_id
    state = RUNS[uid]
    last_save = [0.0]
    done = threading.Event()

    def save(force: bool = False) -> None:
        if not force and time.monotonic() - last_save[0] < SAVE_EVERY_SECONDS:
            return
        last_save[0] = time.monotonic()
        with RUNS_LOCK:
            snap = state.snapshot()
        _save(uid, snap)

    def heartbeat() -> None:  # keeps the saved row fresh during long steps with no progress lines
        while not done.wait(HEARTBEAT_SECONDS):
            save(force=True)

    def progress(msg: str) -> None:
        log.info("[user %s] %s", uid, msg)
        with RUNS_LOCK:
            state.log.append(f"{datetime.now():%H:%M:%S}  {msg}")
        save()

    def step(**numbers) -> None:
        with RUNS_LOCK:
            state.live = {**state.live, **numbers}
        save()

    threading.Thread(target=heartbeat, daemon=True).start()
    result = None
    try:
        result = pipeline.run(ctx, use_ai=use_ai, progress=progress, step=step)
        out = result.to_dict()
        if score:
            _score_best(uid, score, step, out)
        with RUNS_LOCK:
            state.result = out
            state.live = {**state.live, "phase": "done"}
    except Exception as e:  # surface any failure in the UI instead of dying silently
        log.exception("Run failed for user %s", uid)
        errors.record("run", "agent run", e, user_id=uid)
        with RUNS_LOCK:
            state.error = str(e)
    finally:
        done.set()
        with RUNS_LOCK:
            state.running = False
            state.finished_at = _now()
        save(force=True)
        # Admin -> Users -> Activity: how the search ended (0 new jobs is a common reason to leave). From the saved
        # result dict; the daily search is the "auto" trigger (scheduler).
        with RUNS_LOCK:
            got, failed, daily = state.result or {}, state.error, state.trigger == "auto"
        if failed or not got:
            activity.note(uid, "search_failed", client=client, detail="the search stopped with an error")
        else:
            errs = got.get("errors") or []
            activity.note(uid, "daily_search_done" if daily else "search_done", client=client,
                          detail=f"{got.get('new_jobs', 0)} new jobs" + (f", {len(errs)} sources failed" if errs else ""))
    return result


def start_background(ctx: UserContext, use_ai: bool, client: str = "web", score: Callable | None = None) -> None:
    threading.Thread(target=execute, args=(ctx, use_ai), kwargs={"client": client, "score": score}, name="user-run",
                     daemon=True).start()


def forget(user_id: int) -> None:
    """Drop a user's run from memory (account deleted; the saved row goes with the account)."""
    with RUNS_LOCK:
        RUNS.pop(user_id, None)
