"""Auto apply's tables (all named ar_*) and the queries on them. db.connect creates them with the rest of the schema."""
from __future__ import annotations

import json
from datetime import datetime

from .. import db

# Deleting a user deletes all of it.
SCHEMA = """
CREATE TABLE IF NOT EXISTS ar_prefs (
    user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mode         TEXT NOT NULL DEFAULT 'auto' CHECK (mode IN ('auto', 'manual')),
    cover_letter INTEGER NOT NULL DEFAULT 1,
    daily_target INTEGER NOT NULL DEFAULT 15,
    max_age_days INTEGER NOT NULL DEFAULT 7,
    years        DOUBLE PRECISION,
    cities       TEXT NOT NULL DEFAULT '[]',
    remote_ok    INTEGER NOT NULL DEFAULT 1,
    updated_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ar_roles (
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name     TEXT NOT NULL,
    aliases  TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL,
    PRIMARY KEY (user_id, name)
);
CREATE TABLE IF NOT EXISTS ar_skills (
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    skill    TEXT NOT NULL,
    level    TEXT NOT NULL CHECK (level IN ('strong', 'ok', 'weak')),
    position INTEGER NOT NULL,
    PRIMARY KEY (user_id, skill)
);
CREATE TABLE IF NOT EXISTS ar_sessions (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status     TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'paused', 'done')),
    portal     TEXT NOT NULL DEFAULT 'web',
    role       TEXT NOT NULL,
    max_sparks INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    ended_at   TEXT
);
-- one session at a time: pressing Start twice (or in two tabs) goes on with the open one
CREATE UNIQUE INDEX IF NOT EXISTS idx_ar_sessions_open ON ar_sessions(user_id) WHERE status <> 'done';

-- Jobs the user opened. No job text here: it is kept only for jobs being prepared, in the jobs row
-- (job_id), where the resume, the cover letter and the tracker already live.
CREATE TABLE IF NOT EXISTS ar_items (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES ar_sessions(id) ON DELETE SET NULL,
    job_id     INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    link       TEXT NOT NULL,
    url        TEXT NOT NULL,
    apply_url  TEXT NOT NULL DEFAULT '',
    title      TEXT NOT NULL,
    company    TEXT NOT NULL,
    location   TEXT NOT NULL,
    posted_on  TEXT NOT NULL DEFAULT '',
    role       TEXT NOT NULL,
    verdict    TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'work', 'skipped', 'applied')),
    auto       INTEGER NOT NULL DEFAULT 0,
    busy_kind  TEXT,
    busy_until TEXT,
    error      TEXT NOT NULL DEFAULT '',
    opened_at  TEXT NOT NULL,
    queued_at  TEXT,
    applied_at TEXT,
    UNIQUE (user_id, link)
);
CREATE INDEX IF NOT EXISTS idx_ar_items_opened ON ar_items(user_id, opened_at);
CREATE INDEX IF NOT EXISTS idx_ar_items_job ON ar_items(job_id);
-- one line per role and day: how many jobs were in the list, how many of them fit, how many were not looked at yet
CREATE TABLE IF NOT EXISTS ar_role_days (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day     TEXT NOT NULL,
    role    TEXT NOT NULL,
    seen    INTEGER NOT NULL,
    good    INTEGER NOT NULL,
    waiting INTEGER NOT NULL,
    PRIMARY KEY (user_id, day, role)
);
CREATE TABLE IF NOT EXISTS ar_proofs (
    item_id        INTEGER PRIMARY KEY REFERENCES ar_items(id) ON DELETE CASCADE,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
    answers        TEXT NOT NULL,
    confirmed_by   TEXT NOT NULL CHECK (confirmed_by IN ('page', 'user')),
    page_url       TEXT NOT NULL,
    at             TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ar_followups (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id     INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    mode       TEXT NOT NULL CHECK (mode IN ('auto', 'ask')),
    status     TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'warned', 'asked', 'sending', 'stopped', 'failed')),
    to_name    TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL DEFAULT '',
    warned_at  TEXT,
    email_id   INTEGER,
    error      TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_ar_followups_status ON ar_followups(status);
"""

APPLIED = ("applied", "interview", "offer", "rejected")


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


# ------------------------------------------------------------------ setup
def setup(conn, uid: int) -> dict | None:
    """What the user saved, or None before the first save."""
    p = conn.execute("SELECT * FROM ar_prefs WHERE user_id = ?", (uid,)).fetchone()
    if not p:
        return None
    return {
        "mode": p["mode"], "cover_letter": bool(p["cover_letter"]), "daily_target": p["daily_target"],
        "max_age_days": p["max_age_days"], "years": p["years"], "cities": json.loads(p["cities"]), "remote_ok": bool(p["remote_ok"]),
        "roles": [{"name": r["name"], "aliases": json.loads(r["aliases"])} for r in conn.execute(
            "SELECT name, aliases FROM ar_roles WHERE user_id = ? ORDER BY position", (uid,))],
        "skills": [{"skill": r["skill"], "level": r["level"]} for r in conn.execute(
            "SELECT skill, level FROM ar_skills WHERE user_id = ? ORDER BY position", (uid,))],
    }


def save_setup(conn, uid: int, s: dict) -> None:
    # The prefs row goes first: its lock makes a second save of the same user wait, so roles never mix.
    conn.execute(
        """INSERT INTO ar_prefs (user_id, mode, cover_letter, daily_target, max_age_days, years, cities, remote_ok, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (user_id) DO UPDATE SET mode = excluded.mode,
           cover_letter = excluded.cover_letter, daily_target = excluded.daily_target, max_age_days = excluded.max_age_days,
           years = excluded.years, cities = excluded.cities, remote_ok = excluded.remote_ok, updated_at = excluded.updated_at""",
        (uid, s["mode"], int(s["cover_letter"]), s["daily_target"], s["max_age_days"], s["years"], json.dumps(s["cities"]),
         int(s["remote_ok"]), _now()))
    conn.execute("DELETE FROM ar_roles WHERE user_id = ?", (uid,))
    conn.execute("DELETE FROM ar_skills WHERE user_id = ?", (uid,))
    for i, r in enumerate(s["roles"]):
        conn.execute("INSERT INTO ar_roles (user_id, name, aliases, position) VALUES (?,?,?,?)", (uid, r["name"], json.dumps(r["aliases"]), i))
    for i, k in enumerate(s["skills"]):
        conn.execute("INSERT INTO ar_skills (user_id, skill, level, position) VALUES (?,?,?,?)", (uid, k["skill"], k["level"], i))
    conn.commit()


# ------------------------------------------------------------------ sessions
def open_session(conn, uid: int) -> dict | None:
    r = conn.execute("SELECT * FROM ar_sessions WHERE user_id = ? AND status <> 'done'", (uid,)).fetchone()
    return dict(zip(r.keys(), r)) if r else None


def session(conn, uid: int, sid: int) -> dict | None:
    r = conn.execute("SELECT * FROM ar_sessions WHERE user_id = ? AND id = ?", (uid, sid)).fetchone()
    return dict(zip(r.keys(), r)) if r else None


def start_session(conn, uid: int, role: str, max_sparks: int, portal: str = "web") -> dict:
    conn.execute("INSERT INTO ar_sessions (user_id, role, max_sparks, portal, started_at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING",
                 (uid, role, max_sparks, portal, _now()))
    conn.commit()
    return open_session(conn, uid)


def set_session(conn, uid: int, sid: int, status: str | None, role: str | None, max_sparks: int | None = None) -> dict | None:
    """A finished session stays finished."""
    conn.execute("UPDATE ar_sessions SET status = COALESCE(?, status), role = COALESCE(?, role), "
                 "max_sparks = COALESCE(?, max_sparks), ended_at = CASE WHEN ? = 'done' THEN ? ELSE ended_at END WHERE user_id = ? AND id = ? AND status <> 'done'",
                 (status, role, max_sparks, status or "", _now(), uid, sid))
    conn.commit()
    return session(conn, uid, sid)


# ------------------------------------------------------------------ the user's jobs (read only)
def applied_jobs(conn, uid: int) -> list[dict]:
    rows = conn.execute(f"SELECT title, company, location, url FROM jobs WHERE user_id = ? AND status IN ({','.join('?' * len(APPLIED))})",
                        (uid, *APPLIED))
    return [{"title": r[0], "company": r[1], "location": r[2], "url": r[3]} for r in rows]


def saved_jobs(conn, uid: int, limit: int = 300) -> list[dict]:
    """New and saved jobs, not older than what the list can use: the order is worked out on every load."""
    rows = conn.execute("SELECT id AS job_id, title, company, location, url, description, posted, score AS ai_score FROM jobs WHERE user_id = ? "
                        "AND status IN ('new', 'shortlisted') ORDER BY fetched_at DESC, id DESC LIMIT ?", (uid, limit))
    return [{**{k: r[k] or "" for k in r.keys()}, "ai_score": r["ai_score"]} for r in rows]
