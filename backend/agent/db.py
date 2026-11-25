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
    created_at    TEXT NOT NULL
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
    UNIQUE (user_id, job_key)
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON jobs(user_id, status);
"""


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    _migrate(conn)
    return conn


def _migrate(conn) -> None:
    """Add columns introduced after a database was first created."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(user_settings)")}
    if "gemini_key" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN gemini_key TEXT")
        conn.commit()


# ================================================================== users
def create_user(conn, email: str, name: str, password_hash: str, config: dict) -> int:
    cur = conn.execute(
        "INSERT INTO users (email, name, password_hash, created_at) VALUES (?,?,?,?)",
        (email.strip().lower(), name.strip(), password_hash, _now()),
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
    return conn.execute("SELECT id, email, name, created_at FROM users WHERE id = ?", (user_id,)).fetchone()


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
