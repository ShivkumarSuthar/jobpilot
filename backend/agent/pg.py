"""Postgres support (used when DATABASE_URL is set; without it the app keeps using the SQLite file).

The app's SQL is written for SQLite. Instead of two copies of every query, this module gives the rest of the code
a connection that behaves like sqlite3's: `conn.execute(sql, params)` with `?` or `:name` placeholders, rows that
work both as tuples and by column name, `cursor.lastrowid`, `cursor.rowcount`, `executescript`. The few SQLite-only
phrases the app uses are rewritten on the way through (see `translate`).
"""
from __future__ import annotations

import re
import threading
from decimal import Decimal

import psycopg
from psycopg_pool import ConnectionPool

# Tables with an `id SERIAL` column: an INSERT into one gets `RETURNING id` so `cursor.lastrowid` works.
ID_TABLES = {"users", "jobs", "resume_scores", "payments", "passes", "admin_audit", "pass_packs", "alert_inbox",
             "coin_lots", "coin_ledger",
             "curated_jobs", "usage"}

IntegrityError = psycopg.IntegrityError


def schema_sql(sqlite_schema: str) -> str:
    """The SQLite schema, in Postgres words, plus small SQL helpers the queries use."""
    s = re.sub(r"PRAGMA[^;]*;", "", sqlite_schema)
    s = s.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY")
    s = s.replace(" COLLATE NOCASE", "")       # emails are stored and looked up lower-cased
    s = re.sub(r"\bREAL\b", "DOUBLE PRECISION", s)
    # JSON lives in TEXT columns (as in SQLite); json_array_length(text) lets queries call it the same way.
    return s + """
CREATE OR REPLACE FUNCTION json_array_length(t text) RETURNS integer
    LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN t IS NULL OR t = '' THEN NULL ELSE json_array_length(t::json) END $$;
"""


_INSERT_TABLE = re.compile(r"^\s*INSERT\s+(?:OR\s+\w+\s+)?INTO\s+(\w+)", re.I)
_NAMED = re.compile(r"(?<![:\w]):([A-Za-z_]\w*)")
_TABLE_INFO = re.compile(r"^\s*PRAGMA\s+table_info\((\w+)\)\s*$", re.I)


def translate(sql: str, params) -> tuple[str, object, bool]:
    """SQLite SQL -> Postgres SQL. Returns (sql, params, returns_id)."""
    m = _TABLE_INFO.match(sql)
    if m:  # used by migrations to see which columns exist; r[1] is the column name, as in SQLite
        return ("SELECT ordinal_position, column_name FROM information_schema.columns "
                "WHERE table_schema = current_schema() AND table_name = %s ORDER BY ordinal_position",
                (m.group(1),), False)
    insert_or_ignore = re.match(r"^\s*INSERT\s+OR\s+IGNORE\s+INTO", sql, re.I) is not None
    if insert_or_ignore:
        sql = re.sub(r"^\s*INSERT\s+OR\s+IGNORE\s+INTO", "INSERT INTO", sql, flags=re.I) + " ON CONFLICT DO NOTHING"
    sql = re.sub(r"\bLIKE\b", "ILIKE", sql)    # SQLite's LIKE ignores case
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
    return int(v) if isinstance(v, bool) else v  # SQLite stores booleans as 0/1 in INTEGER columns


def _value(v):
    if isinstance(v, Decimal):  # SUM() of integers is NUMERIC in Postgres; SQLite gives int/float
        return int(v) if v == v.to_integral_value() else float(v)
    return v


class Row(tuple):
    """Like sqlite3.Row: row[0], row["name"], dict(row), row.keys()."""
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
    """A pooled Postgres connection with sqlite3's interface. close() gives it back to the pool."""

    row_factory = None  # set by callers used to sqlite3; rows are always Row here

    def __init__(self, pool: ConnectionPool):
        self._pool = pool
        self._conn = pool.getconn()

    def execute(self, sql: str, params=None):
        if re.match(r"^\s*PRAGMA\b", sql, re.I) and not _TABLE_INFO.match(sql):
            return _Empty()  # foreign_keys / journal_mode / synchronous: SQLite only
        sql, params, returns_id = translate(sql, params)
        cur = self._conn.cursor()
        cur.execute(sql, params)
        lastrowid = None
        if returns_id:
            row = cur.fetchone()
            lastrowid = row[0] if row else None
            return Cursor(_NoRows(cur), lastrowid)
        return Cursor(cur, lastrowid)

    def executescript(self, script: str) -> None:
        self._conn.execute(script)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def close(self) -> None:
        if self._conn is None:
            return
        try:
            self._conn.rollback()  # anything uncommitted is dropped, as when a sqlite3 connection closes
        finally:
            self._pool.putconn(self._conn)
            self._conn = None

    def __del__(self):
        # A connection dropped without close() goes back to the pool, as a sqlite3 one would just be freed;
        # otherwise the pool runs dry and every later request waits.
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
    """An INSERT ... RETURNING id whose id was already read: callers see no result rows, as in SQLite."""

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
                # exist ("prepared statement _pg3_0 does not exist"). timeout: give up after 15 s instead of 30 s
                # when every pooled connection is busy.
                p = ConnectionPool(url, min_size=1, max_size=10, open=True, check=ConnectionPool.check_connection,
                                   timeout=15, kwargs={"autocommit": False, "prepare_threshold": None})
                _POOLS[url] = p
    return p


def connect(url: str) -> Connection:
    return Connection(pool(url))


def reset_schema(url: str) -> None:
    """Drop every table (tests only: each test starts with an empty database, like a new SQLite file)."""
    with pool(url).connection() as c:
        c.execute("DROP SCHEMA public CASCADE")
        c.execute("CREATE SCHEMA public")
