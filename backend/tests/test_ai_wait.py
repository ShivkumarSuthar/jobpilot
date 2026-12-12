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
