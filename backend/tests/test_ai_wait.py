"""While an AI reply is awaited, the request's database connection waits in the pool (agent/pg.py park), and only
AI_MAX_CONCURRENT calls for people's clicks run at once (agent/llm.ai_turn)."""
import threading

import pytest

from agent import db, llm, pg


def test_idle_connection_is_parked_and_comes_back():
    conn = db.connect()
    try:
        conn.execute("SELECT 1").fetchone()
        assert conn.park() is True
        assert conn._conn is None  # back in the pool
        assert conn.execute("SELECT 2").fetchone()[0] == 2  # the next query takes one again
    finally:
        conn.close()


def test_unsaved_write_keeps_the_connection():
    conn = db.connect()
    try:
        conn.execute("CREATE TEMP TABLE IF NOT EXISTS park_t (x int)")
        conn.execute("INSERT INTO park_t VALUES (1)")
        assert conn.park() is False  # parking would roll the insert back
        assert conn.execute("SELECT count(*) FROM park_t").fetchone()[0] == 1
        conn.commit()
        assert conn.park() is True
    finally:
        conn.close()


@pytest.mark.parametrize("sql", ["SELECT x FROM park_l FOR UPDATE", "SELECT pg_advisory_xact_lock(4242)"])
def test_locking_reads_keep_the_connection(sql):
    conn = db.connect()
    try:
        conn.execute("CREATE TEMP TABLE IF NOT EXISTS park_l (x int)")
        conn.commit()
        conn.execute(sql).fetchall()
        assert conn.park() is False  # parking would drop the lock
    finally:
        conn.close()


def test_ai_turn_parks_this_threads_connection():
    conn = db.connect()
    try:
        conn.execute("SELECT 1").fetchone()
        with llm.ai_turn():
            assert conn._conn is None
        assert conn.execute("SELECT 3").fetchone()[0] == 3
    finally:
        conn.close()


def test_full_queue_answers_busy(monkeypatch):
    monkeypatch.setattr(llm, "_SLOTS", threading.BoundedSemaphore(1))
    monkeypatch.setattr(llm, "AI_QUEUE_WAIT_SECONDS", 0.05)
    assert llm._SLOTS.acquire(timeout=1)  # someone else's call is running
    try:
        with pytest.raises(llm.LLMError) as e:
            with llm.ai_turn():
                pass
        assert str(e.value) == llm.BUSY_MSG
    finally:
        llm._SLOTS.release()
    with llm.ai_turn():  # free again
        pass


def test_background_runs_skip_the_queue(monkeypatch):
    monkeypatch.setattr(llm, "_SLOTS", threading.BoundedSemaphore(1))
    monkeypatch.setattr(llm, "AI_QUEUE_WAIT_SECONDS", 0.05)
    assert llm._SLOTS.acquire(timeout=1)
    out = []

    def work():
        with llm.ai_turn():
            out.append("ran")

    try:
        t = threading.Thread(target=work, name="daily-run_0")
        t.start()
        t.join(5)
    finally:
        llm._SLOTS.release()
    assert out == ["ran"]


def test_interactive_timeout_bounds():
    assert llm.is_background_thread() is False
    assert llm.call_timeout(streaming=False) == llm.AI_INTERACTIVE_TIMEOUT_SECONDS
    assert llm.call_timeout(streaming=True) == llm.AI_STREAM_TIMEOUT_SECONDS
    c = llm.Claude("fake-key")
    fg = c.client.with_options(timeout=llm.call_timeout(streaming=False), max_retries=0)
    assert fg.timeout == llm.AI_INTERACTIVE_TIMEOUT_SECONDS and fg.max_retries == 0

    bg_val = []

    def bg():
        bg_val.append((llm.is_background_thread(), llm.call_timeout(streaming=False)))

    t = threading.Thread(target=bg, name="daily-run-check")
    t.start()
    t.join(5)
    assert bg_val == [(True, llm.AI_TIMEOUT_SECONDS)]


def test_claude_ask_disables_thinking_for_none_and_haiku_medium():
    from types import SimpleNamespace

    captured: list[dict] = []

    class FakeMessages:
        def create(self, **kw):
            captured.append(kw)
            return SimpleNamespace(
                model=kw["model"],
                usage=SimpleNamespace(input_tokens=10, output_tokens=20, cache_read_input_tokens=0, cache_creation_input_tokens=0),
                stop_reason="end_turn",
                content=[SimpleNamespace(type="text", text='{"ok": true}')],
            )

    msgs = FakeMessages()
    c = llm.Claude("fake-key")
    c.client = SimpleNamespace(messages=msgs, beta=SimpleNamespace(messages=msgs))

    # effort="none" disables thinking on any model and keeps format schema
    out = c.ask(
        model="claude-sonnet-5-5",
        system="sys",
        user="usr",
        effort="none",
        schema={"type": "object"},
    )
    assert out == {"ok": True}
    assert captured[-1]["thinking"] == {"type": "disabled"}
    assert captured[-1]["output_config"] == {"format": {"type": "json_schema", "schema": {"type": "object"}}}

    # Haiku with effort="medium" clamps to thinking disabled so it doesn't burn max_tokens thinking
    c.ask(model="claude-haiku-5-5", system="sys", user="usr", effort="medium")
    assert captured[-1]["thinking"] == {"type": "disabled"}
    assert "output_config" not in captured[-1]

    # Haiku with effort="low" keeps low effort (e.g. lightweight scoring)
    c.ask(model="claude-haiku-5-5", system="sys", user="usr", effort="low")
    assert "thinking" not in captured[-1]
    assert captured[-1]["output_config"] == {"effort": "low"}
