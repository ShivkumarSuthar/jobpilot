"""Unit tests for Postgres compatibility (pg.Connection, executemany, Row, SQL translation).

Runs without requiring a live Postgres server, so regressions like missing `executemany` or
Postgres-invalid SQL (e.g. unaliased FROM subqueries) are caught in regular `pytest` runs.
"""
from __future__ import annotations

import re
from pathlib import Path
from types import SimpleNamespace

from agent import pg


class _FakePsycopgCursor:
    def __init__(self):
        self.calls: list[tuple[str, object]] = []
        self.many_calls: list[tuple[str, list]] = []
        self.rowcount = 0
        self.description = None
        self._rows: list[tuple] = []

    def execute(self, sql, params=None):
        self.calls.append((sql, params))
        if sql.strip().upper().startswith("SELECT"):
            self.description = [SimpleNamespace(name="id"), SimpleNamespace(name="name")]
            self._rows = [(7, "Asha")]
            self.rowcount = 1
        elif "RETURNING id" in sql:
            self._rows = [(42,)]
            self.rowcount = 1
        else:
            self.rowcount = 1

    def executemany(self, sql, seq):
        items = list(seq)
        self.many_calls.append((sql, items))
        self.rowcount = len(items)

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)


class _FakePsycopgConn:
    def __init__(self):
        self.cursors: list[_FakePsycopgCursor] = []
        self.scripts: list[str] = []
        self.commits = 0
        self.rollbacks = 0

    def cursor(self):
        c = _FakePsycopgCursor()
        self.cursors.append(c)
        return c

    def execute(self, script):
        self.scripts.append(script)

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1


class _FakePool:
    def __init__(self, conn):
        self._conn = conn
        self.returned = 0

    def getconn(self):
        return self._conn

    def putconn(self, conn):
        self.returned += 1


def test_pg_connection_supports_executemany_and_execute():
    raw = _FakePsycopgConn()
    pool = _FakePool(raw)
    conn = pg.Connection(pool)

    # executemany with tuples (as in jobpool.py & market.py)
    cur = conn.executemany(
        "INSERT INTO jobs (user_id, title) VALUES (?, ?)",
        [(1, "Dev"), (2, "QA")],
    )
    assert cur.rowcount == 2
    sql_sent, params_sent = raw.cursors[-1].many_calls[-1]
    assert "%s" in sql_sent and "RETURNING id" not in sql_sent
    assert params_sent == [(1, "Dev"), (2, "QA")]

    # Empty executemany is a safe no-op
    empty_cur = conn.executemany("UPDATE job_pool SET tagged = 1 WHERE job_key = ?", [])
    assert empty_cur.rowcount == -1

    # execute INSERT into ID_TABLES returns lastrowid
    ins = conn.execute("INSERT INTO users (email, name) VALUES (?, ?)", ("a@x.com", "Asha"))
    assert ins.lastrowid == 42

    # Rows work as tuples and by column name, including dict(row)
    row = conn.execute("SELECT id, name FROM users WHERE id = ?", (7,)).fetchone()
    assert row[0] == 7
    assert row["name"] == "Asha"
    assert row.keys() == ["id", "name"]
    assert dict(row) == {"id": 7, "name": "Asha"}

    conn.close()
    assert pool.returned == 1


def test_no_unaliased_from_subqueries_in_backend_sql():
    """Postgres rejects `FROM (SELECT ...) WHERE ...` without an AS alias."""
    agent_dir = Path(__file__).resolve().parent.parent / "agent"
    bad = []
    start_pat = re.compile(r"\bFROM\s*\(\s*SELECT\b", re.I)
    for py in sorted(agent_dir.glob("*.py")):
        src = py.read_text(encoding="utf-8")
        # Collapse adjacent Python string literals inside one statement so multi-line SQL joins cleanly
        collapsed = re.sub(r'"\s*\n\s*"', "", src)
        for m in start_pat.finditer(collapsed):
            depth = 1
            pos = m.end()
            while pos < len(collapsed) and depth > 0:
                if collapsed[pos] == "(":
                    depth += 1
                elif collapsed[pos] == ")":
                    depth -= 1
                pos += 1
            tail = collapsed[pos:pos + 20].lstrip()
            if not re.match(r"^(?:AS\s+)?[A-Za-z_]\w*\b", tail, re.I) or re.match(r"^(?:WHERE|ORDER|GROUP|LIMIT)\b", tail, re.I):
                bad.append((py.name, collapsed[m.start():pos + 15]))
    assert bad == []
