"""SQLite storage. Every user-owned row carries user_id and every query filters on it."""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime

from .paths import DATA_DIR
from .sources import Job

DB_PATH = DATA_DIR / "app.db"

STATUSES = ["new", "shortlisted", "skipped", "applied", "interview", "rejected", "offer"]

SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT UNIQUE NOT NULL COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user',   -- 'admin' | 'user'
    disabled      INTEGER NOT NULL DEFAULT 0,
    run_limit     INTEGER,                        -- NULL = platform default
    kit_limit     INTEGER,
    email_verified INTEGER NOT NULL DEFAULT 0,
    session_epoch INTEGER NOT NULL DEFAULT 0,     -- bump to log out every session (password reset)
    last_seen_at  TEXT
);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    config_json     TEXT NOT NULL,
    resume_text     TEXT,
    resume_name     TEXT,
    anthropic_key   TEXT,   -- encrypted
    gemini_key      TEXT,   -- encrypted
    adzuna_app_id   TEXT,   -- encrypted
    adzuna_app_key  TEXT,   -- encrypted
    updated_at      TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_key       TEXT NOT NULL,
    source        TEXT,
    title         TEXT,
    company       TEXT,
    location      TEXT,
    url           TEXT,
    description   TEXT,
    salary        TEXT,
    posted        TEXT,
    fetched_at    TEXT,
    skill_matches TEXT,
    score         INTEGER,
    verdict       TEXT,
    matching      TEXT,
    missing       TEXT,
    reason        TEXT,
    status        TEXT DEFAULT 'new',
    status_at     TEXT,
    notes         TEXT,
    kit           TEXT,
    tailored_resume TEXT,               -- JSON, see writer.RESUME_SCHEMA
    cover_letter  TEXT,
    hr_email      TEXT,                 -- JSON {subject, body}
    UNIQUE (user_id, job_key)
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON jobs(user_id, status);

-- Platform-wide settings set by the admin (JSON values; API keys encrypted).
CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);

-- One row per agent run or application kit, for limits and cost reporting.
CREATE TABLE IF NOT EXISTS usage (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind          TEXT NOT NULL,        -- 'run' | 'kit'
    billing       TEXT NOT NULL,        -- 'platform' | 'own' | 'none'
    provider      TEXT,
    model         TEXT,
    calls         INTEGER DEFAULT 0,
    input_tokens  INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cost_usd      REAL DEFAULT 0,
    created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_user_time ON usage(user_id, created_at);

-- Shared job pool: each source query is fetched once and reused by every user.
CREATE TABLE IF NOT EXISTS job_pool (
    job_key     TEXT PRIMARY KEY,
    source      TEXT,
    source_id   TEXT,
    title       TEXT,
    company     TEXT,
    location    TEXT,
    url         TEXT,
    description TEXT,
    salary      TEXT,
    posted      TEXT,
    remote      INTEGER,
    fetched_at  TEXT
);
-- One-time tokens for password reset and email verification (only the SHA-256 hash is stored).
CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose    TEXT NOT NULL,          -- 'reset' | 'verify'
    expires_at TEXT NOT NULL,
    used_at    TEXT
);

CREATE TABLE IF NOT EXISTS fetch_cache (
    query_key  TEXT PRIMARY KEY,
    fetched_at TEXT NOT NULL,
    job_keys   TEXT NOT NULL            -- JSON list of job_pool keys
);
"""


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")  # runs write while the web app reads
    conn.executescript(SCHEMA)
    _migrate(conn)
    return conn


def _migrate(conn) -> None:
    """Add columns introduced after a database was first created."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(user_settings)")}
    if "gemini_key" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN gemini_key TEXT")
    jcols = {r[1] for r in conn.execute("PRAGMA table_info(jobs)")}
    for col in ("tailored_resume", "cover_letter", "hr_email"):
        if jcols and col not in jcols:
            conn.execute(f"ALTER TABLE jobs ADD COLUMN {col} TEXT")
    ucols = {r[1] for r in conn.execute("PRAGMA table_info(users)")}
    for col, ddl in (("role", "TEXT NOT NULL DEFAULT 'user'"), ("disabled", "INTEGER NOT NULL DEFAULT 0"),
                     ("run_limit", "INTEGER"), ("kit_limit", "INTEGER"),
                     ("email_verified", "INTEGER NOT NULL DEFAULT 0"),
                     ("session_epoch", "INTEGER NOT NULL DEFAULT 0"), ("last_seen_at", "TEXT")):
        if ucols and col not in ucols:
            conn.execute(f"ALTER TABLE users ADD COLUMN {col} {ddl}")
            if col == "email_verified":  # accounts made before verification existed count as verified
                conn.execute("UPDATE users SET email_verified = 1")
    # Existing installs: the oldest account becomes the admin, so its owner keeps control.
    if not conn.execute("SELECT 1 FROM users WHERE role = 'admin'").fetchone():
        conn.execute("UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users)")
    conn.commit()


# ================================================================== users
def create_user(conn, email: str, name: str, password_hash: str, config: dict, role: str = "user",
                email_verified: bool = False) -> int:
    cur = conn.execute(
        """INSERT INTO users (email, name, password_hash, created_at, role, email_verified, last_seen_at)
           VALUES (?,?,?,?,?,?,?)""",
        (email.strip().lower(), name.strip(), password_hash, _now(), role, int(email_verified), _now()),
    )
    uid = cur.lastrowid
    conn.execute(
        "INSERT INTO user_settings (user_id, config_json, updated_at) VALUES (?,?,?)",
        (uid, json.dumps(config), _now()),
    )
    conn.commit()
    return uid


def user_by_email(conn, email: str):
    return conn.execute("SELECT * FROM users WHERE email = ?", (email.strip().lower(),)).fetchone()


def user_by_id(conn, user_id: int):
    return conn.execute(
        """SELECT id, email, name, created_at, role, disabled, run_limit, kit_limit, email_verified,
                  session_epoch, last_seen_at FROM users WHERE id = ?""",
        (user_id,),
    ).fetchone()


def update_user(conn, user_id: int, **fields) -> None:
    allowed = {"role", "disabled", "run_limit", "kit_limit", "email_verified", "session_epoch",
               "last_seen_at", "password_hash"}
    bad = set(fields) - allowed
    if bad:
        raise ValueError(f"Unknown user fields: {bad}")
    if not fields:
        return
    cols = ", ".join(f"{k} = ?" for k in fields)
    conn.execute(f"UPDATE users SET {cols} WHERE id = ?", (*fields.values(), user_id))
    conn.commit()


def count_admins(conn) -> int:
    return conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0").fetchone()[0]


def count_users(conn) -> int:
    return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def settings(conn, user_id: int):
    return conn.execute("SELECT * FROM user_settings WHERE user_id = ?", (user_id,)).fetchone()


def update_settings(conn, user_id: int, **fields) -> None:
    allowed = {"config_json", "resume_text", "resume_name", "anthropic_key", "gemini_key",
               "adzuna_app_id", "adzuna_app_key"}
    bad = set(fields) - allowed
    if bad:
        raise ValueError(f"Unknown settings fields: {bad}")
    cols = ", ".join(f"{k} = ?" for k in fields)
    conn.execute(
        f"UPDATE user_settings SET {cols}, updated_at = ? WHERE user_id = ?",
        (*fields.values(), _now(), user_id),
    )
    conn.commit()


# ================================================================== jobs (always scoped by user_id)
def job_titles(conn, user_id: int) -> list[tuple[str, str]]:
    """(title, company) of every job this user already has, for cross-board duplicate checks."""
    return [(r[0] or "", r[1] or "") for r in conn.execute(
        "SELECT title, company FROM jobs WHERE user_id = ?", (user_id,))]


def known_keys(conn, user_id: int) -> set[str]:
    return {r[0] for r in conn.execute("SELECT job_key FROM jobs WHERE user_id = ?", (user_id,))}


def insert_job(conn, user_id: int, job: Job, matched: list[str]) -> int:
    cur = conn.execute(
        """INSERT OR IGNORE INTO jobs
           (user_id, job_key, source, title, company, location, url, description,
            salary, posted, fetched_at, skill_matches)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
        (user_id, job.key, job.source, job.title, job.company, job.location, job.url,
         job.description, job.salary, job.posted, _now(), json.dumps(matched)),
    )
    conn.commit()
    if cur.rowcount:
        return cur.lastrowid
    return conn.execute(
        "SELECT id FROM jobs WHERE user_id = ? AND job_key = ?", (user_id, job.key)
    ).fetchone()[0]


def unscored(conn, user_id: int, limit: int):
    return conn.execute(
        """SELECT * FROM jobs WHERE user_id = ? AND score IS NULL AND status = 'new'
           ORDER BY json_array_length(skill_matches) DESC, id DESC LIMIT ?""",
        (user_id, limit),
    ).fetchall()


def save_score(conn, user_id: int, job_id: int, result: dict):
    conn.execute(
        """UPDATE jobs SET score=?, verdict=?, matching=?, missing=?, reason=?
           WHERE id=? AND user_id=?""",
        (result["score"], result["verdict"], json.dumps(result["matching_skills"]),
         json.dumps(result["missing_skills"]), result["reason"], job_id, user_id),
    )
    conn.commit()


def set_status(conn, user_id: int, job_id: int, status: str, note: str = ""):
    conn.execute(
        """UPDATE jobs SET status=?, status_at=?, notes=COALESCE(notes,'') || ?
           WHERE id=? AND user_id=?""",
        (status, _now(), f"\n[{status}] {note}" if note else "", job_id, user_id),
    )
    conn.commit()


JOB_DOCS = {"tailored_resume", "cover_letter", "hr_email"}


def save_job_doc(conn, user_id: int, job_id: int, field: str, value) -> None:
    """Save an AI document on a job. Dicts are stored as JSON."""
    if field not in JOB_DOCS:
        raise ValueError(field)
    stored = json.dumps(value) if isinstance(value, dict) else value
    conn.execute(f"UPDATE jobs SET {field}=? WHERE id=? AND user_id=?", (stored, job_id, user_id))
    conn.commit()


def save_kit(conn, user_id: int, job_id: int, kit: str):
    conn.execute("UPDATE jobs SET kit=? WHERE id=? AND user_id=?", (kit, job_id, user_id))
    conn.commit()


def get(conn, user_id: int, job_id: int):
    return conn.execute("SELECT * FROM jobs WHERE id=? AND user_id=?", (job_id, user_id)).fetchone()


def top_matches(conn, user_id: int, min_score: int):
    return conn.execute(
        """SELECT * FROM jobs WHERE user_id = ? AND score >= ? AND status IN ('new','shortlisted')
           ORDER BY score DESC""",
        (user_id, min_score),
    ).fetchall()


def search(conn, user_id: int, status: str | None = None, min_score: int | None = None, limit: int = 300):
    where, args = ["user_id = ?"], [user_id]
    if status:
        where.append("status = ?")
        args.append(status)
    if min_score is not None:
        where.append("score >= ?")
        args.append(min_score)
    q = (f"SELECT * FROM jobs WHERE {' AND '.join(where)} "
         "ORDER BY score IS NULL, score DESC, id DESC LIMIT ?")
    return conn.execute(q, (*args, limit)).fetchall()


def counts(conn, user_id: int) -> dict:
    return dict(conn.execute(
        "SELECT status, COUNT(*) FROM jobs WHERE user_id = ? GROUP BY status", (user_id,)
    ).fetchall())


# ================================================================== app settings
def get_setting(conn, key: str):
    row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    return json.loads(row[0]) if row and row[0] is not None else None


def all_settings(conn) -> dict:
    return {k: json.loads(v) for k, v in conn.execute("SELECT key, value FROM app_settings") if v is not None}


def set_setting(conn, key: str, value) -> None:
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, json.dumps(value)),
    )
    conn.commit()


# ================================================================== usage
def today() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def month_start() -> str:
    return datetime.now().strftime("%Y-%m-01")


def record_usage(conn, user_id: int, kind: str, billing: str, provider: str | None = None,
                 model: str | None = None, cost=None) -> None:
    """`cost` is an llm.CostTracker (or None when no AI ran)."""
    conn.execute(
        """INSERT INTO usage (user_id, kind, billing, provider, model, calls, input_tokens,
                              output_tokens, cost_usd, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)""",
        (user_id, kind, billing, provider, model,
         getattr(cost, "calls", 0), getattr(cost, "input_tokens", 0), getattr(cost, "output_tokens", 0),
         round(getattr(cost, "usd", 0.0), 6), _now()),
    )
    conn.commit()


def usage_count(conn, user_id: int, kind: str | tuple, since: str, billing: str = "platform") -> int:
    kinds = (kind,) if isinstance(kind, str) else tuple(kind)
    return conn.execute(
        f"SELECT COUNT(*) FROM usage WHERE user_id = ? AND kind IN ({','.join('?' * len(kinds))}) "
        "AND billing = ? AND created_at >= ?",
        (user_id, *kinds, billing, since),
    ).fetchone()[0]


def touch_user(conn, user_id: int) -> None:
    conn.execute("UPDATE users SET last_seen_at = ? WHERE id = ?", (_now(), user_id))
    conn.commit()


# ================================================================== one-time auth tokens
def save_auth_token(conn, token_hash: str, user_id: int, purpose: str, expires_at: str) -> None:
    conn.execute("DELETE FROM auth_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL", (user_id, purpose))
    conn.execute("INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?,?,?,?)",
                 (token_hash, user_id, purpose, expires_at))
    conn.commit()


def use_auth_token(conn, token_hash: str, purpose: str) -> int | None:
    """Mark a valid, unused, unexpired token as used and return its user id (atomic)."""
    cur = conn.execute(
        "UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?",
        (_now(), token_hash, purpose, _now()),
    )
    conn.commit()
    if cur.rowcount != 1:
        return None
    return conn.execute("SELECT user_id FROM auth_tokens WHERE token_hash = ?", (token_hash,)).fetchone()[0]


# ================================================================== daily job
def claim_daily(conn, key: str, day: str) -> bool:
    """True for exactly one caller per day, even with several server processes."""
    conn.execute("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)", (key, json.dumps("")))
    cur = conn.execute("UPDATE app_settings SET value = ? WHERE key = ? AND value != ?",
                       (json.dumps(day), key, json.dumps(day)))
    conn.commit()
    return cur.rowcount == 1
