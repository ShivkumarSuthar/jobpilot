"""Agent runs: one at a time per user, shared by the web API and the daily scheduler.

Run status lives in memory (this process), which is what the dashboard polls.
"""
from __future__ import annotations

import logging
import threading
from collections import defaultdict
from datetime import datetime

from . import errors, pipeline
from .account import UserContext
from .pipeline import RunResult
from .providers import limits

log = logging.getLogger(__name__)


class RunState:
    def __init__(self) -> None:
        self.running = False
        self.log: list[str] = []
        self.result: dict | None = None
        self.error: str | None = None
        self.started_at: str | None = None
        self.finished_at: str | None = None
        self.trigger: str = "manual"   # 'manual' | 'auto'

    def snapshot(self) -> dict:
        return {"running": self.running, "log": self.log[-50:], "result": self.result, "error": self.error,
                "started_at": self.started_at, "finished_at": self.finished_at, "trigger": self.trigger}


RUNS: dict[int, RunState] = defaultdict(RunState)
RUNS_LOCK = threading.Lock()


def limit_reached(conn, ctx: UserContext, kind: str) -> tuple[bool, int]:
    """(over the daily limit?, the limit). Limits only apply when the platform key pays for AI."""
    lim = limits(conn, ctx)
    used, cap = (lim["runs_today"], lim["run_limit"]) if kind == "run" else (lim["kits_today"], lim["kit_limit"])
    return lim["applies"] and used >= cap, cap


def begin(user_id: int, trigger: str = "manual") -> dict | None:
    """Mark a run as started. None if this user already has one running."""
    with RUNS_LOCK:
        state = RUNS[user_id]
        if state.running:
            return None
        state.__init__()
        state.running = True
        state.trigger = trigger
        state.started_at = datetime.now().isoformat(timespec="seconds")
        return state.snapshot()


def execute(ctx: UserContext, use_ai: bool) -> RunResult | None:
    """Run the pipeline for a user whose run was `begin()`-ed. Blocks until done."""
    state = RUNS[ctx.user_id]

    def progress(msg: str) -> None:
        log.info("[user %s] %s", ctx.user_id, msg)
        with RUNS_LOCK:
            state.log.append(f"{datetime.now():%H:%M:%S}  {msg}")

    result = None
    try:
        result = pipeline.run(ctx, use_ai=use_ai, progress=progress)
        with RUNS_LOCK:
            state.result = result.to_dict()
    except Exception as e:  # surface any failure in the UI instead of dying silently
        log.exception("Run failed for user %s", ctx.user_id)
        errors.record("run", "agent run", e, user_id=ctx.user_id)
        with RUNS_LOCK:
            state.error = str(e)
    finally:
        with RUNS_LOCK:
            state.running = False
            state.finished_at = datetime.now().isoformat(timespec="seconds")
    return result


def start_background(ctx: UserContext, use_ai: bool) -> None:
    threading.Thread(target=execute, args=(ctx, use_ai), daemon=True).start()
