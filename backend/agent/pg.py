"""The Postgres connection the whole app uses (DATABASE_URL; agent/db.py).

A small layer over a psycopg connection pool: `conn.execute(sql, params)` with `?` / `:name` placeholders (sent to
psycopg as %s / %(name)s), rows that work both as tuples and by column name, `cursor.lastrowid` (an INSERT into a
table with an `id SERIAL` column gets `RETURNING id`), `cursor.rowcount`, `executemany` and `executescript`.
"""
from __future__ import annotations

import os
import re
import threading
import weakref
from decimal import Decimal

import psycopg
from psycopg_pool import ConnectionPool

# Tables with an `id SERIAL` column: an INSERT into one gets `RETURNING id` so `cursor.lastrowid` works.
ID_TABLES = {"users", "jobs", "resume_scores", "payments", "passes", "admin_audit", "pass_packs", "alert_inbox",
             "coin_lots", "coin_ledger",
             "curated_jobs", "usage", "applications", "saved_answers", "company_catalog", "feedback",
             "auto_email_rules"}

IntegrityError = psycopg.IntegrityError

# The connection this thread used last, so a slow outside call (AI) can hand it back to the pool while it waits.
_local = threading.local()
_READ_ONLY = re.compile(r"^\s*(SELECT|SHOW)\b", re.IGNORECASE)
# reads that lock rows or change state: they must stay in their transaction, like a write
_HOLDS = re.compile(r"\bFOR\s+(UPDATE|SHARE|NO\s+KEY\s+UPDATE|KEY\s+SHARE)\b|advisory|nextval|setval", re.IGNORECASE)


def park_current() -> bool:
    """Before a slow outside call: give this thread's connection back to the pool if it holds no unsaved writes.
    The next query takes one again. With unsaved writes it is kept, exactly as before. True when parked."""
    ref = getattr(_local, "conn", None)
    conn = ref() if ref else None
    return conn.park() if conn is not None else False


def schema_sql(schema: str) -> str:
    """The schema plus small SQL helpers the queries use."""
    # JSON lives in TEXT columns; json_array_length(text) lets queries call it on them directly.
    return schema.rstrip().rstrip(";") + ";\n" + """
CREATE OR REPLACE FUNCTION json_array_length(t text) RETURNS integer
    LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN t IS NULL OR t = '' THEN NULL ELSE json_array_length(t::json) END $$;
"""


_INSERT_TABLE = re.compile(r"^\s*INSERT\s+INTO\s+(\w+)", re.I)
_NAMED = re.compile(r"(?<![:\w]):([A-Za-z_]\w*)")


def translate(sql: str, params) -> tuple[str, object, bool]:
    """Placeholders to psycopg's (? -> %s, :name -> %(name)s) and `RETURNING id` where an id is made.
    Returns (sql, params, returns_id)."""
    if params is not None:
        sql = sql.replace("%", "%%")
        if isinstance(params, dict):
            sql = _NAMED.sub(r"%(\1)s", sql)
            params = {k: _param(v) for k, v in params.items()}
        else:
            sql = sql.replace("?", "%s")
            params = tuple(_param(v) for v in params)
    t = _INSERT_TABLE.match(sql)
    returns_id = bool(t and t.group(1).lower() in ID_TABLES and not re.search(r"\bRETURNING\b", sql, re.I))
    if returns_id:
        sql += " RETURNING id"
    return sql, params, returns_id


def _param(v):
    return int(v) if isinstance(v, bool) else v  # flags are 0/1 INTEGER columns


def _value(v):
    if isinstance(v, Decimal):  # SUM() of integers is NUMERIC: callers get a plain int (or float)
        return int(v) if v == v.to_integral_value() else float(v)
    return v


class Row(tuple):
    """A result row: row[0], row["name"], dict(row), row.keys()."""
    __slots__ = ()
    _names: tuple = ()

    def __new__(cls, values, names):
        r = super().__new__(cls, values)
        return r

    def __getitem__(self, key):
        if isinstance(key, str):
            try:
                return tuple.__getitem__(self, self._index[key])
            except KeyError:
                raise IndexError(f"No such column: {key}") from None
        return tuple.__getitem__(self, key)

    def keys(self):
        return list(self._names)


def _row_class(names: tuple) -> type:
    return type("Row", (Row,), {"__slots__": (), "_names": names, "_index": {n: i for i, n in enumerate(names)}})


class Cursor:
    def __init__(self, cur, lastrowid=None):
        self._cur = cur
        self.lastrowid = lastrowid
        self.rowcount = cur.rowcount
        desc = cur.description
        self._cls = _row_class(tuple(d.name for d in desc)) if desc else None

    def _wrap(self, values):
        return None if values is None else self._cls([_value(v) for v in values], None)

    def fetchone(self):
        if self._cls is None:
            return None
        return self._wrap(self._cur.fetchone())

    def fetchall(self):
        if self._cls is None:
            return []
        return [self._wrap(v) for v in self._cur.fetchall()]

    def __iter__(self):
        return iter(self.fetchall())


class _Empty:
    lastrowid = None
    rowcount = -1

    def fetchone(self):
        return None

    def fetchall(self):
        return []

    def __iter__(self):
        return iter(())


class Connection:
    """A pooled Postgres connection. close() gives it back to the pool."""

    def __init__(self, pool: ConnectionPool):
        self._pool = pool
        self._conn = pool.getconn()
        self._dirty = False  # a write since the last commit / rollback
        self._parked = False  # handed back by park(): the next use takes a connection again
        self._req_cache: dict = {}  # per-checkout read cache, cleared on writes/commit/rollback/close

    def _c(self):
        if self._conn is None and self._parked:
            self._conn = self._pool.getconn()
            self._parked = False
        _local.conn = weakref.ref(self)
        return self._conn

    def park(self) -> bool:
        """Give the connection back to the pool for now (only with no unsaved writes); used again on the next query."""
        if self._conn is None or self._dirty:
            return False
        try:
            self._conn.rollback()  # ends the read-only transaction the last SELECT opened
        finally:
            self._pool.putconn(self._conn)
            self._conn = None
            self._parked = True
        return True

    def execute(self, sql: str, params=None):
        if not _READ_ONLY.match(sql) or _HOLDS.search(sql):
            self._dirty = True
            self._req_cache.clear()
        sql, params, returns_id = translate(sql, params)
        cur = self._c().cursor()
        cur.execute(sql, params)
        lastrowid = None
        if returns_id:
            row = cur.fetchone()
            lastrowid = row[0] if row else None
            return Cursor(_NoRows(cur), lastrowid)
        return Cursor(cur, lastrowid)

    def executemany(self, sql: str, seq_of_params):
        """The same statement for every set of parameters, in one round of calls."""
        rows = list(seq_of_params)
        if not rows:
            return _Empty()
        pg_sql, _, returns_id = translate(sql, rows[0])
        if returns_id:  # the ids of a batch aren't asked for
            pg_sql = re.sub(r"\s+RETURNING id$", "", pg_sql)
        self._dirty = True
        self._req_cache.clear()
        cur = self._c().cursor()
        cur.executemany(pg_sql, [translate(sql, p)[1] for p in rows])
        return Cursor(_NoRows(cur), None)

    def executescript(self, script: str) -> None:
        self._dirty = True
        self._req_cache.clear()
        self._c().execute(script)

    def commit(self) -> None:
        if self._conn is not None:
            self._conn.commit()
        self._dirty = False
        self._req_cache.clear()

    def rollback(self) -> None:
        if self._conn is not None:
            self._conn.rollback()
        self._dirty = False
        self._req_cache.clear()

    def close(self) -> None:
        self._parked = False
        self._dirty = False
        self._req_cache.clear()
        if self._conn is None:
            return
        try:
            self._conn.rollback()  # anything uncommitted is dropped, never left open on a pooled connection
        finally:
            self._pool.putconn(self._conn)
            self._conn = None

    def __del__(self):
        # A connection dropped without close() goes back to the pool; otherwise the pool runs dry and every
        # later request waits.
        try:
            self.close()
        except Exception:  # noqa: BLE001 - interpreter shutdown / pool already closed
            pass

    def __enter__(self):
        return self

    def __exit__(self, exc_type, *_):
        if exc_type is None:
            self.commit()
        else:
            self.rollback()
        return False


class _NoRows:
    """An INSERT ... RETURNING id whose id was already read: callers see no result rows."""

    def __init__(self, cur):
        self.rowcount = cur.rowcount
        self.description = None


_POOLS: dict[str, ConnectionPool] = {}
_POOLS_LOCK = threading.Lock()


def pool(url: str) -> ConnectionPool:
    p = _POOLS.get(url)
    if p is None:
        with _POOLS_LOCK:
            p = _POOLS.get(url)
            if p is None:
                # check=: hosted Postgres (Neon) closes idle connections; test each one before handing it out.
                # prepare_threshold=None: no server-side prepared statements. Through Neon's "-pooler" address
                # (PgBouncer) the next query can land on another server connection where that statement doesn't
                # exist ("prepared statement _pg3_0 does not exist").
                # max_size=20 (env DB_POOL_MAX) + max_idle=120 avoids PoolTimeout when scheduler/background work runs.
                min_sz = max(1, int(os.getenv("DB_POOL_MIN", "2") or 2))
                max_sz = max(min_sz, int(os.getenv("DB_POOL_MAX", "20") or 20))
                timeout_s = max(5.0, float(os.getenv("DB_POOL_TIMEOUT", "20") or 20))
                check_fn = (
                    None
                    if (os.getenv("DB_POOL_CHECK", "1") or "1").strip().lower() in ("0", "false", "no", "off")
                    else ConnectionPool.check_connection
                )
                p = ConnectionPool(
                    url,
                    min_size=min_sz,
                    max_size=max_sz,
                    open=True,
                    check=check_fn,
                    timeout=timeout_s,
                    max_idle=120,
                    max_lifetime=600,
                    kwargs=_conn_kwargs(),
                )
                _POOLS[url] = p
    return p


def _conn_kwargs() -> dict:
    """psycopg settings for every pooled connection. DB_IDLE_TX_TIMEOUT_S (off when unset/0): Postgres ends a
    transaction left open longer than this (a stuck request), so it can't hold a connection and its row locks for
    ever. Off by default: hosted poolers (Neon's PgBouncer) refuse the `options` start-up setting, and it must stay
    longer than any slow call made while a write is still uncommitted (park() keeps those connections)."""
    kw: dict = {"autocommit": False, "prepare_threshold": None}
    try:
        secs = int(float(os.getenv("DB_IDLE_TX_TIMEOUT_S", "0") or 0))
    except ValueError:
        secs = 0
    if secs > 0:
        kw["options"] = f"-c idle_in_transaction_session_timeout={secs * 1000}"
    return kw


def connect(url: str) -> Connection:
    return Connection(pool(url))


def close_pools() -> None:
    """Close all open Postgres pools so shutdown or failed startup doesn't wait 20s on worker threads."""
    with _POOLS_LOCK:
        pools = list(_POOLS.values())
        _POOLS.clear()
    for p in pools:
        try:
            p.close(timeout=1)
        except Exception:  # noqa: BLE001
            pass


_FINGERPRINT_SQL = """
SELECT (SELECT count(*) FROM pg_attribute a JOIN pg_class c ON a.attrelid = c.oid
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped),
       (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public'),
       (SELECT count(*) FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace WHERE n.nspname = 'public'),
       (SELECT string_agg(tablename, ',' ORDER BY tablename) FROM pg_tables WHERE schemaname = 'public'),
       (SELECT md5(string_agg(concat_ws('|', table_name, column_name, data_type, column_default, is_nullable), ','
                              ORDER BY table_name, column_name))
          FROM information_schema.columns WHERE table_schema = 'public'),
       (SELECT md5(string_agg(indexdef, ',' ORDER BY indexdef)) FROM pg_indexes WHERE schemaname = 'public')
"""


def schema_fingerprint(url: str) -> tuple | None:
    """Tests: a cheap summary of the tables, columns, indexes and constraints, to notice a test that changed the
    schema (dropped a column, built old-style tables) so the next test rebuilds it instead of reusing it."""
    with psycopg.connect(url, autocommit=True) as c:
        return tuple(c.execute(_FINGERPRINT_SQL).fetchone())


def empty_tables(url: str, fingerprint: tuple | None) -> bool:
    """Tests: empty the database in place when its schema is still the one built for an earlier test (same
    fingerprint): only the tables that hold rows are truncated, and used id counters restart at 1. About 20x
    cheaper than dropping and re-creating ~60 tables for every test. False = not possible, do the full reset."""
    if fingerprint is None:
        return False
    with _POOLS_LOCK:
        old = _POOLS.pop(url, None)
    if old is not None:
        old.close(timeout=0)
    with psycopg.connect(url, autocommit=True) as c:
        # an earlier test's forgotten connection may hold locks that TRUNCATE would wait on for ever
        c.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                  "WHERE datname = current_database() AND pid <> pg_backend_pid()")
        if tuple(c.execute(_FINGERPRINT_SQL).fetchone()) != fingerprint:
            return False
        tables = fingerprint[3].split(",") if fingerprint[3] else []
        if tables:
            probe = " UNION ALL ".join(f"SELECT '{t}' WHERE EXISTS (SELECT 1 FROM \"{t}\")" for t in tables)
            full = [r[0] for r in c.execute(probe).fetchall()]
            if full:
                c.execute("TRUNCATE " + ", ".join(f'"{t}"' for t in full) + " RESTART IDENTITY CASCADE")
        # a table emptied by its own test (rows added, then deleted) still has an advanced id counter
        c.execute("SELECT setval(format('%I.%I', schemaname, sequencename)::regclass, start_value, false) "
                  "FROM pg_sequences WHERE schemaname = 'public' AND last_value IS NOT NULL")
    return True


def reset_schema(url: str) -> None:
    """Drop every table (tests only: each test starts with an empty database).

    An earlier test may still hold a connection in an open transaction (a connection object not yet garbage
    collected); its locks would make DROP SCHEMA wait forever. So the pool is closed (the next connect opens a
    new one: a connection the old pool still counted as lent out would otherwise leave it short) and every other
    session on this database is ended."""
    with _POOLS_LOCK:
        old = _POOLS.pop(url, None)
    if old is not None:
        old.close(timeout=0)
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                  "WHERE datname = current_database() AND pid <> pg_backend_pid()")
        c.execute("DROP SCHEMA public CASCADE")
        c.execute("CREATE SCHEMA public")
