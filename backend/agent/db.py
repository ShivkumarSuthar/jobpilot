"""Storage: Postgres (DATABASE_URL), the same database in development, tests and production.
Every user-owned row carries user_id and every query filters on it.

Queries are Postgres SQL with `?` (positional) or `:name` (named) placeholders; agent/pg.py passes them to
psycopg as %s / %(name)s."""
from __future__ import annotations

import json
import os
import re
import threading
import time
from datetime import datetime, timedelta

from .sources import Job

# postgresql://user:password@host/db. Required: development (docker-compose.dev.yml), tests and production.
DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip()
# Tests only (tests/conftest.py): a name per test. Each new name starts on an empty database at its first connect.
TEST_SCOPE: str | None = None
# Tests: the fingerprint of the schema built for an earlier test (pg.schema_fingerprint), so the next test only
# empties the tables (pg.empty_tables) instead of rebuilding them. None = rebuild.
_TEST_SCHEMA: dict = {"fp": None}

NO_DATABASE_MSG = ("DATABASE_URL is not set. ApplyAlter runs on Postgres: set DATABASE_URL to the database "
                   "(see DEPLOY.md). In development it defaults to the local one that `npm run db` starts.")


def is_postgres() -> bool:
    return True

STATUSES = ["new", "shortlisted", "skipped", "applied", "interview", "rejected", "offer"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    email         TEXT UNIQUE NOT NULL,              -- always stored lower-cased
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user',   -- 'admin' | 'user'
    disabled      INTEGER NOT NULL DEFAULT 0,
    run_limit     INTEGER,                        -- NULL = platform default
    kit_limit     INTEGER,
    email_verified INTEGER NOT NULL DEFAULT 0,
    session_epoch INTEGER NOT NULL DEFAULT 0,     -- bump to log out every session (password reset)
    last_seen_at  TEXT,
    plan_chosen   INTEGER NOT NULL DEFAULT 0,     -- picked Free or bought a plan (asked once, before the app opens)
    act_as_user   INTEGER NOT NULL DEFAULT 0,     -- admin only: use the app as a normal user (coins are charged)
    totp_secret   TEXT,                           -- Fernet-encrypted RFC 6238 secret
    totp_enabled  INTEGER NOT NULL DEFAULT 0,     -- 1 once verified by the user
    totp_last_step INTEGER,                       -- last accepted 30 s step: a code works only once
    mfa_recovery  TEXT,                           -- JSON list of sha256 hashes of unused recovery codes
    ai_source     TEXT,                           -- sign-up came from an AI answer: 'chatgpt', 'perplexity', ...
    ai_landing    TEXT,                           -- ... and the page it landed on (path only)
    phone         TEXT,                           -- +91XXXXXXXXXX, set only once an SMS code proved it
    phone_verified INTEGER NOT NULL DEFAULT 0,
    phone_legacy  INTEGER NOT NULL DEFAULT 0,     -- joined before phone checks: may skip until the rollout deadline
    -- where they are (agent/geo.py, from the IP; the IP itself is never stored) and how they found us
    signup_country TEXT, signup_region TEXT, signup_city TEXT,
    last_country  TEXT, last_region TEXT, last_city TEXT, last_geo_at TEXT,
    signup_source TEXT, signup_medium TEXT, signup_campaign TEXT, signup_referrer TEXT, signup_landing TEXT,
    -- invite a friend (agent/referral.py): this user's own link code, who invited them, when both got the bonus
    referral_code TEXT, referred_by INTEGER, referral_rewarded_at TEXT
);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    config_json     TEXT NOT NULL,
    resume_text     TEXT,
    resume_name     TEXT,
    resume_json     TEXT,
    resume_template TEXT NOT NULL DEFAULT 'classic',
    resume_file_b64 TEXT,
    resume_file_mime TEXT,
    anthropic_key   TEXT,   -- unused: users can't add their own keys (always NULL)
    gemini_key      TEXT,   -- unused
    adzuna_app_id   TEXT,   -- unused
    adzuna_app_key  TEXT,   -- unused
    updated_at      TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
    id            SERIAL PRIMARY KEY,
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
    tailor_audit  TEXT,                 -- JSON, Step 1 JD fit audit + coin session state
    cover_letter  TEXT,
    hr_email      TEXT,                 -- JSON {subject, body}
    interview_prep TEXT,                -- JSON, see interview.PREP_PACK_SCHEMA
    mock_history  TEXT,                 -- JSON list of mock interview sessions
    ai_flags      TEXT,                 -- JSON list: fake-hiring red flags the AI noticed while scoring
    UNIQUE (user_id, job_key)
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON jobs(user_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_user_url ON jobs(user_id, url);
-- the jobs list (newest first / best score first) and the daily list (found since the run started)
CREATE INDEX IF NOT EXISTS idx_jobs_user_fetched ON jobs(user_id, fetched_at);
CREATE INDEX IF NOT EXISTS idx_jobs_user_score ON jobs(user_id, score DESC, id DESC);

-- Resume market score history (agent/market.py): one row per new score.
CREATE TABLE IF NOT EXISTS resume_scores (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at          TEXT NOT NULL,
    total       INTEGER NOT NULL,
    parts       TEXT NOT NULL,
    resume_hash TEXT NOT NULL,
    role        TEXT,
    years       DOUBLE PRECISION,
    sample      INTEGER
);

-- Pro pass purchases (agent/billing.py).
CREATE TABLE IF NOT EXISTS payments (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,  -- NULL: the account was deleted (delete_user)
    order_id     TEXT NOT NULL UNIQUE,
    payment_id   TEXT,
    amount_paise INTEGER NOT NULL,
    days         INTEGER NOT NULL,
    status       TEXT NOT NULL,          -- created / paid / partially_refunded / refunded
    created_at   TEXT NOT NULL,
    paid_at      TEXT,
    item         TEXT,                   -- coin pack code (agent/coins.py); older rows: a plan or pack code
    refunded_paise INTEGER,              -- money given back (Razorpay's amount_refunded), billing._refund
    refunded_at  TEXT,                   -- when the (latest) refund was recorded: Revenue counts it in that month
    replaces_pass INTEGER,               -- (old plans) upgrade: the pass this one replaces
    pass_id      INTEGER,                -- (old plans) pack: the pass it is added to
    coins        INTEGER                 -- coin pack: the coins this order gives (fixed when the order is made)
);

-- Old plan passes (before coins, see agent/coins.py). Kept so older payments and exports still read; only the
-- one-time migration of the old Pro pass below (users.pro_until) adds rows.
CREATE TABLE IF NOT EXISTS passes (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan         TEXT NOT NULL,
    starts_at    TEXT NOT NULL,
    ends_at      TEXT NOT NULL,
    order_id     TEXT,
    amount_paise INTEGER NOT NULL DEFAULT 0,
    source       TEXT NOT NULL DEFAULT 'payment',   -- payment / admin / legacy
    status       TEXT NOT NULL DEFAULT 'active',    -- active / replaced / refunded
    created_at   TEXT NOT NULL,
    reminded_soon_at TEXT,                          -- "ends in 2 days" email sent
    reminded_end_at  TEXT                           -- "has ended" email sent
);
CREATE INDEX IF NOT EXISTS idx_passes_user ON passes(user_id, ends_at);

-- What admins did (plans given, users disabled, settings changed...): who, what, to whom, when.
CREATE TABLE IF NOT EXISTS admin_audit (
    id          SERIAL PRIMARY KEY,
    admin_id    INTEGER,
    admin_email TEXT,
    action      TEXT NOT NULL,
    target_user INTEGER,
    target_email TEXT,
    detail      TEXT,
    created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON admin_audit(created_at);

-- Money the business spends outside the app (domain, email, marketing, tools...), entered by an admin.
-- Subtracted from profit on the Admin Revenue page.
CREATE TABLE IF NOT EXISTS expenses (
    id           SERIAL PRIMARY KEY,
    spent_on     TEXT NOT NULL,          -- YYYY-MM-DD
    category     TEXT NOT NULL,
    note         TEXT NOT NULL DEFAULT '',
    amount_paise INTEGER NOT NULL,
    created_by   INTEGER,
    created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_expenses_day ON expenses(spent_on);

-- Add-on packs bought for one pass (extra AI scores, applications...).
CREATE TABLE IF NOT EXISTS pass_packs (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pass_id      INTEGER NOT NULL REFERENCES passes(id) ON DELETE CASCADE,
    pack         TEXT NOT NULL,
    order_id     TEXT,
    amount_paise INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL
);

-- Coins (agent/coins.py). A lot is one batch of coins with its own expiry: the signup gift, a purchase, an
-- admin gift, a reward. expires_at = coins.NEVER when it never expires. Spending takes from the lot that expires
-- first.
CREATE TABLE IF NOT EXISTS coin_lots (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source       TEXT NOT NULL,          -- signup / purchase / admin / reward / daily / daily_bonus
    coins        INTEGER NOT NULL,
    remaining    INTEGER NOT NULL CONSTRAINT coin_lots_remaining_ok CHECK (remaining >= 0),
    expires_at   TEXT NOT NULL,
    order_id     TEXT,                   -- purchase: the Razorpay order
    note         TEXT,
    created_at   TEXT NOT NULL,
    reminded_at  TEXT                    -- "your coins expire soon" email sent
);
CREATE INDEX IF NOT EXISTS idx_coin_lots_user ON coin_lots(user_id, expires_at);
-- Daily coins (coins.claim_daily): one row per user per India day they claimed, Monday to Friday only. The key
-- makes a second claim on the same day impossible, even from two tabs at once. streak: weekdays claimed in a row.
CREATE TABLE IF NOT EXISTS daily_claims (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day        TEXT NOT NULL,              -- YYYY-MM-DD in India time
    streak     INTEGER NOT NULL,
    coins      INTEGER NOT NULL,
    bonus      INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, day)
);
-- Sparks a user owes (coins.settle_extra): an AI action whose real cost was more than their whole balance. It was
-- finished anyway; the rest comes out of their next daily sparks (coins.claim_daily) until owed is 0.
CREATE TABLE IF NOT EXISTS spark_debts (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    owed       INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

-- Daily job search (scheduler.py): one row per user, rewritten each India day. Claiming a user for today is an
-- UPDATE that only succeeds when run_date isn't today yet, so with several server processes only one runs them.
-- started_at also marks which jobs that run found (jobs.fetched_at >= started_at), for the in-app daily list.
CREATE TABLE IF NOT EXISTS daily_runs (
    user_id          INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    run_date         TEXT NOT NULL,             -- YYYY-MM-DD in India time
    status           TEXT NOT NULL DEFAULT 'queued',  -- queued | running | done | skipped | failed
    reason           TEXT,                      -- why it was skipped (no_role, unverified, email, busy) or the error
    started_at       TEXT,
    finished_at      TEXT,
    new_jobs         INTEGER NOT NULL DEFAULT 0,
    emailed          INTEGER NOT NULL DEFAULT 0,
    paused_notice_at TEXT,                      -- "your daily search is paused" email (away 14 days) sent
    claimed_at       TEXT                       -- when it was booked (claim_daily_run): a booking from before a
                                                -- restart was lost with that process and is claimed again
);

-- Accounts that were deleted (delete_user): a keyed hash (security.keyed_hash, the server secret) of the email and
-- of the verified mobile number, never the readable values. Signing up again with either gets no second welcome
-- sparks and no invite bonus (coins.ensure_signup, referral.maybe_reward), so delete + sign up isn't free sparks.
CREATE TABLE IF NOT EXISTS deleted_identities (
    kind       TEXT NOT NULL,                   -- 'email' / 'phone'
    hash       TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    PRIMARY KEY (kind, hash)
);

-- Logins ended by "Log out" (sha256 of the cookie), kept until the token would have expired anyway. Only that
-- one browser is logged out; a password reset (session_epoch) ends all of them.
CREATE TABLE IF NOT EXISTS revoked_sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at TEXT NOT NULL
);

-- The bell (notify.py): things about this user that just happened and need a look. One row per key (a newer
-- event with the same key replaces it and makes it unread again); rows go when the thing is done or after 30 days.
CREATE TABLE IF NOT EXISTS notifications (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,                  -- daily_ready, followup, payment, ... (admin ones start with admin_)
    key         TEXT NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT NOT NULL DEFAULT '',
    link        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    read_at     TEXT,
    UNIQUE (user_id, key)
);
-- Kinds a user turned off in the bell (comma list).
CREATE TABLE IF NOT EXISTS notify_prefs (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    off     TEXT NOT NULL DEFAULT ''
);

-- Every coin movement, for the Account page: + added (signup, purchase, admin, refund of a failed AI call),
-- - spent (one row per AI action) or revoked (a refunded purchase).
CREATE TABLE IF NOT EXISTS coin_ledger (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta        INTEGER NOT NULL,
    kind         TEXT NOT NULL,          -- signup / purchase / admin / refund / revoked / an AI action (score, resume...)
    job_id       INTEGER,
    lots         TEXT,                   -- spend: JSON [[lot_id, coins], ...] so a refund goes back to the same lots
    refunded     INTEGER NOT NULL DEFAULT 0,
    note         TEXT,
    created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_user ON coin_ledger(user_id, id);

-- Job-alert emails received at a user's forwarding address (agent/alerts.py): last few, for the setup screen.
CREATE TABLE IF NOT EXISTS alert_inbox (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    received_at  TEXT NOT NULL,
    subject      TEXT,
    found        INTEGER NOT NULL DEFAULT 0,
    added        INTEGER NOT NULL DEFAULT 0,
    confirmation TEXT,
    site         TEXT,                       -- linkedin / naukri / indeed ... (agent/alerts.py PORTALS)
    left_out     INTEGER NOT NULL DEFAULT 0  -- jobs for another role, city or level
);
-- user_id indexes for tables read by user or emptied by delete_user's cascade (tables whose primary key or unique
-- key starts with user_id already have one).
CREATE INDEX IF NOT EXISTS idx_alert_inbox_user ON alert_inbox(user_id, id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_resume_scores_user ON resume_scores(user_id, at);
CREATE INDEX IF NOT EXISTS idx_pass_packs_user ON pass_packs(user_id);

-- Unexpected errors, grouped (agent/errors.py).
CREATE TABLE IF NOT EXISTS app_errors (
    fingerprint TEXT PRIMARY KEY,
    source      TEXT NOT NULL,      -- 'api', 'run', 'scheduler', 'browser'
    place       TEXT NOT NULL,      -- 'POST /api/jobs/{id}/resume', 'jobs/[id] page', ...
    kind        TEXT NOT NULL,      -- exception class
    message     TEXT NOT NULL,
    detail      TEXT,               -- traceback / stack (secrets scrubbed)
    count       INTEGER NOT NULL DEFAULT 1,
    first_at    TEXT NOT NULL,
    last_at     TEXT NOT NULL,
    last_user   INTEGER,
    emailed_at  TEXT,
    issue_at    TEXT,               -- auto-fix issue claimed/opened (agent/autofix.py)
    issue_url   TEXT
);

-- Every email the app sends (agent/mailer.py): the queue for general (Brevo) emails, which go out within the
-- provider's daily limit, and the record behind the admin's "sent today" figures. Account (Resend) emails are sent
-- at once and only recorded: their body (a one-time link) is never stored. Bodies are cleared once an email is done.
CREATE TABLE IF NOT EXISTS email_queue (
    id          SERIAL PRIMARY KEY,
    channel     TEXT NOT NULL,                  -- 'auth' (Resend) / 'general' (Brevo)
    kind        TEXT NOT NULL,                  -- 'verify', 'reset', 'alert', 'digest', 'announcement', 'contact', ...
    to_email    TEXT NOT NULL,
    subject     TEXT NOT NULL,
    body_text   TEXT NOT NULL DEFAULT '',
    body_html   TEXT,
    reply_to    TEXT,
    unsubscribe TEXT,                           -- one-click unsubscribe URL (List-Unsubscribe header)
    priority    INTEGER NOT NULL DEFAULT 5,     -- lower goes first when the daily limit is short
    status      TEXT NOT NULL DEFAULT 'queued', -- queued / sending / sent / failed / expired
    attempts    INTEGER NOT NULL DEFAULT 0,
    transport   TEXT,                           -- 'resend' / 'brevo' / 'smtp'
    provider_id TEXT,
    last_error  TEXT,
    created_at  TEXT NOT NULL,
    send_after  TEXT NOT NULL,
    expires_at  TEXT,
    claimed_at  TEXT,
    sent_at     TEXT,
    delivery    TEXT                            -- what Resend said later: delivered / delayed / bounced / complained / failed
);
CREATE INDEX IF NOT EXISTS email_queue_due ON email_queue (status, priority, id);
CREATE INDEX IF NOT EXISTS email_queue_created ON email_queue (created_at);

-- Every answer to "may we email you reminders and tips?" (agent/auto_emails.py). The newest row counts; the older
-- ones stay as the record of what was agreed to, where, and in which words. No row = never asked.
CREATE TABLE IF NOT EXISTS email_consents (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    yes        INTEGER NOT NULL,
    source     TEXT NOT NULL,                   -- signup / prompt / settings / unsubscribe
    wording    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS email_consents_user ON email_consents (user_id, id);

-- Who agreed to the Terms and Privacy Policy, when, where, and which version of each (account.record_terms).
CREATE TABLE IF NOT EXISTS terms_consents (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source          TEXT NOT NULL,              -- signup (ticked the box) / google (the line under the button)
    terms_version   TEXT NOT NULL,              -- the "Last updated" date shown on that page
    privacy_version TEXT NOT NULL,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS terms_consents_user ON terms_consents (user_id, id);

-- Emails the admin sets up (Admin -> Auto emails): who, when, and the text.
CREATE TABLE IF NOT EXISTS auto_email_rules (
    id           SERIAL PRIMARY KEY,
    name         TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 0,
    enabled_at   TEXT,
    conditions   TEXT NOT NULL,                 -- JSON [{key, value?}], all must be true (auto_emails.CONDITIONS)
    after_days   INTEGER NOT NULL DEFAULT 1,    -- days after sign-up
    new_only     INTEGER NOT NULL DEFAULT 1,    -- only people who signed up after it was switched on
    subject      TEXT NOT NULL,
    body         TEXT NOT NULL,
    button_label TEXT NOT NULL DEFAULT '',
    button_path  TEXT NOT NULL DEFAULT '',
    reasons      TEXT NOT NULL DEFAULT '[]',    -- JSON list of answers to click
    created_at   TEXT NOT NULL
);

-- One row per person per rule (so nobody gets the same one twice), with their answer if they gave one.
CREATE TABLE IF NOT EXISTS auto_email_sends (
    id         SERIAL PRIMARY KEY,
    rule_id    INTEGER NOT NULL REFERENCES auto_email_rules(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sent_at    TEXT NOT NULL,
    reasons    TEXT NOT NULL DEFAULT '[]',      -- the answers offered in that email
    reason     TEXT,
    note       TEXT,
    replied_at TEXT,
    UNIQUE (rule_id, user_id)
);
CREATE INDEX IF NOT EXISTS auto_email_sends_user ON auto_email_sends (user_id, sent_at);

-- Jobs the admin posts for users (found on LinkedIn, Naukri, groups... anywhere ApplyAlter doesn't fetch).
CREATE TABLE IF NOT EXISTS curated_jobs (
    id          SERIAL PRIMARY KEY,
    title       TEXT NOT NULL,
    company     TEXT NOT NULL,
    location    TEXT,
    url         TEXT,
    description TEXT NOT NULL,
    posted      TEXT,
    audience    TEXT NOT NULL DEFAULT 'match',   -- 'match': users whose search fits; 'all': everyone
    created_at  TEXT NOT NULL,
    created_by  INTEGER,
    removed_at  TEXT
);

-- Requests to each job source per day: API quotas (JSearch, Adzuna) and source health for the admin.
CREATE TABLE IF NOT EXISTS source_usage (
    day     TEXT NOT NULL,
    source  TEXT NOT NULL,
    calls   INTEGER NOT NULL DEFAULT 0,
    jobs    INTEGER NOT NULL DEFAULT 0,
    errors  INTEGER NOT NULL DEFAULT 0,
    skipped INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, source)
);

-- Platform-wide settings set by the admin (JSON values; API keys encrypted).
CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);

-- Companies whose career boards ApplyAlter reads every day for all users (agent/catalog.py): a hiring system
-- (greenhouse, lever, ashby, recruitee, smartrecruiters, workable, zoho) with the company's board id, or "careers"
-- with the address of the company's own careers page.
CREATE TABLE IF NOT EXISTS company_catalog (
    id              SERIAL PRIMARY KEY,
    name            TEXT NOT NULL,
    system          TEXT NOT NULL,
    ident           TEXT NOT NULL,
    active          INTEGER NOT NULL DEFAULT 1,
    added_by        INTEGER,                 -- the admin who added it; NULL = came with ApplyAlter
    created_at      TEXT NOT NULL,
    last_fetched_at TEXT,
    last_jobs       INTEGER,                 -- jobs on the board at the last read
    last_india_jobs INTEGER,                 -- of those, in India or remote
    last_error      TEXT,
    UNIQUE (system, ident)
);

-- What the extension fills into job application forms (agent/apply.py): one JSON object per user.
CREATE TABLE IF NOT EXISTS apply_profiles (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    remember_answers INTEGER NOT NULL DEFAULT 1   -- save answers the user gives on forms, to fill them next time
);

-- Answers the user gave to application-form questions (agent/apply.py), filled again when the same question comes
-- up. company = '' for answers that fit any job; a company name for answers that mention that company.
-- What a job-board search page showed (the extension's match % on its cards, no AI): one row per search page,
-- so the Portals page can rank the sites whose searches bring this user good matches.
CREATE TABLE IF NOT EXISTS portal_results (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    host       TEXT NOT NULL,
    url        TEXT NOT NULL,
    cards      INTEGER NOT NULL,
    avg_match  INTEGER NOT NULL,
    good       INTEGER NOT NULL,          -- cards at 70% match or more
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_results_user ON portal_results(user_id, created_at);

-- The job titles a user's portal searches use (agent/search_titles.py): AI titles for the profile, and the
-- titles the user switched off or added on the Portals page. One JSON object per user.
CREATE TABLE IF NOT EXISTS search_titles (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Sending the recruiter mail from the user's own Gmail (agent/mail_send.py): the connection (refresh token,
-- encrypted) and every mail sent, for "Sent to ... on ..." and the daily cap.
CREATE TABLE IF NOT EXISTS mail_accounts (
    user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider      TEXT NOT NULL,
    email         TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    connected_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mail_sends (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id      INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    from_addr   TEXT NOT NULL,
    to_addr     TEXT NOT NULL,
    subject     TEXT NOT NULL,
    attachments TEXT,
    message_id  TEXT,                  -- Gmail's id of the sent message
    thread_id   TEXT,                  -- Gmail thread: follow-ups are sent into it
    rfc_message_id TEXT,               -- our Message-ID header: follow-ups reply to it (In-Reply-To)
    sent_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mail_sends_user ON mail_sends(user_id, sent_at);

-- People the user asked to connect on LinkedIn, per job, and how far each one is (agent/outreach.py). No messages.
CREATE TABLE IF NOT EXISTS outreach (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id     INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    url        TEXT NOT NULL,
    name       TEXT NOT NULL,
    headline   TEXT NOT NULL DEFAULT '',
    tag        TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL,             -- sent, accepted, messaged, replied, answered, closed
    asked      TEXT NOT NULL DEFAULT '',  -- what kind of question they asked ("notice"), never their words
    with_note  INTEGER NOT NULL DEFAULT 0,
    nudges     INTEGER NOT NULL DEFAULT 0,
    messaged   INTEGER NOT NULL DEFAULT 0, -- a message of ours went (with the resume): don't send the file twice
    sent_at    TEXT NOT NULL,
    status_at  TEXT NOT NULL,             -- reminders count from the last change
    checked_at TEXT,
    UNIQUE(user_id, job_id, url)
);

CREATE TABLE IF NOT EXISTS saved_answers (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question     TEXT NOT NULL,
    question_key TEXT NOT NULL,          -- normalised question, for matching
    answer       TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'text',   -- text / textarea / select / radio / checkbox
    company      TEXT NOT NULL DEFAULT '',
    uses         INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    UNIQUE (user_id, question_key, company)
);

-- What the user told us they can do beyond their resume (agent/requirements.py): one row per skill (or duty), so the
-- next job doesn't ask again. has = 0 is a "no", kept so we don't keep asking.
CREATE TABLE IF NOT EXISTS skill_bank (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    skill_key  TEXT NOT NULL,                 -- one key per skill however it is spelled (requirements.skill_key)
    label      TEXT NOT NULL,                 -- as the user saw it ("Next.js")
    kind       TEXT NOT NULL DEFAULT 'skill', -- skill / duty / experience / domain / education / other
    has        INTEGER NOT NULL DEFAULT 1,
    source     TEXT NOT NULL DEFAULT '',      -- work / freelance / project / course
    place      TEXT NOT NULL DEFAULT '',      -- company or project name
    level      TEXT NOT NULL DEFAULT '',      -- basic / regular / expert
    detail     TEXT NOT NULL DEFAULT '',      -- what they did with it, in their words
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, skill_key)
);

-- A job a user added by hand, waiting for an admin to check it. Until approved only that user sees it (it is in
-- their own jobs list); approving turns it into a curated post (agent/curated.py) that reaches every user whose
-- search fits. Rejecting keeps it private to the user.
CREATE TABLE IF NOT EXISTS job_submissions (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id      INTEGER NOT NULL,              -- the job in the user's own list
    title       TEXT NOT NULL,
    company     TEXT NOT NULL,
    location    TEXT NOT NULL DEFAULT '',
    url         TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    posted      TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending', -- pending / approved / rejected
    reason      TEXT NOT NULL DEFAULT '',        -- why it was rejected, shown to the user
    curated_id  INTEGER,                         -- the curated post made on approval
    created_at  TEXT NOT NULL,
    reviewed_at TEXT,
    reviewed_by INTEGER,
    UNIQUE (user_id, job_id)
);

-- Each time the extension filled an application form: which resume went into it (the exact content, so the
-- user can see and download what they sent), on which site, and whether the form was submitted.
CREATE TABLE IF NOT EXISTS applications (
    id            SERIAL PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id        INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    resume_kind   TEXT NOT NULL,          -- tailored / master
    resume_json   TEXT NOT NULL,          -- tailored: the resume JSON; master: {"name", "text"}
    file_name     TEXT NOT NULL,
    page_url      TEXT,
    site          TEXT,
    fields_filled INTEGER NOT NULL DEFAULT 0,
    resume_attached INTEGER NOT NULL DEFAULT 0,
    cover_letter  TEXT,                   -- the cover letter that went in (text), if one did
    cover_letter_attached INTEGER NOT NULL DEFAULT 0,
    from_memory   INTEGER NOT NULL DEFAULT 0,   -- answers filled from saved answers
    by_ai         INTEGER NOT NULL DEFAULT 0,   -- answers written by AI
    left_empty    INTEGER NOT NULL DEFAULT 0,   -- questions and required fields still empty after the last fill
    filled_at     TEXT NOT NULL,
    submitted_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_applications_job ON applications(user_id, job_id);

-- Each user's latest agent run (agent/runs.py): what the dashboard shows, kept across server restarts.
-- While a run is going, updated_at is refreshed every few seconds; a "running" row that stops being refreshed
-- belonged to a server process that died (restart, redeploy, a free host going to sleep).
CREATE TABLE IF NOT EXISTS run_state (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    state      TEXT NOT NULL,        -- JSON snapshot (runs.RunState.snapshot)
    updated_at TEXT NOT NULL
);

-- One row per agent run or application kit, for limits and cost reporting.
CREATE TABLE IF NOT EXISTS usage (
    id            SERIAL PRIMARY KEY,
    user_id       INTEGER REFERENCES users(id) ON DELETE CASCADE,  -- NULL: the account was deleted (delete_user)
    kind          TEXT NOT NULL,        -- 'run' | 'kit'
    billing       TEXT NOT NULL,        -- 'platform' | 'own' | 'none'
    provider      TEXT,
    model         TEXT,
    calls         INTEGER DEFAULT 0,
    input_tokens  INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cost_usd      DOUBLE PRECISION DEFAULT 0,
    created_at    TEXT NOT NULL,
    job_id        INTEGER               -- the job an AI document / score was for (plan counting)
);
CREATE INDEX IF NOT EXISTS idx_usage_user_time ON usage(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_billing_time ON usage(billing, created_at);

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
    fetched_at  TEXT,                   -- last time any search returned it
    first_seen  TEXT                    -- first time any search returned it (fake-hiring check)
);
-- Recruiter / hiring-manager search results per company (agent/people.py), shared by all users.
CREATE TABLE IF NOT EXISTS people_cache (
    cache_key  TEXT PRIMARY KEY,
    fetched_at TEXT NOT NULL,
    data       TEXT NOT NULL           -- JSON list of {name, headline, url, snippet}
);
-- Verified work emails of those people (agent/contact_email.py), shared by all users. Never guessed.
CREATE TABLE IF NOT EXISTS contact_emails (
    profile_url TEXT PRIMARY KEY,      -- https://www.linkedin.com/in/<handle>
    email       TEXT,
    status      TEXT NOT NULL,         -- 'valid' | 'none' (no verified email) | 'bad' (a user's mail bounced)
    source      TEXT NOT NULL,         -- 'hunter'
    checked_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contact_emails_email ON contact_emails(email);
-- Opt-in public talent page (agent/talent.py). Nothing is visible until published = 1; listed = 1 lets search
-- engines index it (sitemap, no noindex). data: JSON {about, skills, projects, github}.
CREATE TABLE IF NOT EXISTS talent_pages (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    slug       TEXT NOT NULL UNIQUE,
    published  INTEGER NOT NULL DEFAULT 0,
    listed     INTEGER NOT NULL DEFAULT 0,
    data       TEXT NOT NULL DEFAULT '{}',
    views      INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
-- Public GitHub repos per username, shared by everyone, refreshed after 24 h (agent/talent.py).
CREATE TABLE IF NOT EXISTS github_cache (
    username   TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);
-- When the user last updated each job-portal profile (agent/freshness.py): recruiters' search favours fresh ones.
CREATE TABLE IF NOT EXISTS portal_refresh_log (
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    portal       TEXT NOT NULL,          -- 'naukri' | 'linkedin' | 'instahyre' | 'foundit'
    refreshed_at TEXT NOT NULL,
    via          TEXT NOT NULL,          -- 'web' (Mark updated) | 'extension' (saved after the profile audit)
    PRIMARY KEY (user_id, portal)
);
-- Users flagging fake hiring. Shared: reports on a job_key are seen by every user who has that job.
-- What users think of ApplyAlter (agent/feedback.py). public_ok = they agreed to show it on the site; it shows
-- only after an admin approves it. status 'dismissed' rows only remember "Not now" (no rating).
CREATE TABLE IF NOT EXISTS feedback (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating       INTEGER,                -- 1..5; NULL on a dismissal
    body         TEXT NOT NULL DEFAULT '',
    public_ok    INTEGER NOT NULL DEFAULT 0,
    display_name TEXT NOT NULL DEFAULT '',
    role_label   TEXT NOT NULL DEFAULT '',
    reason       TEXT NOT NULL DEFAULT '', -- the moment it was asked: offer | interview | tailored | manual
    status       TEXT NOT NULL DEFAULT 'new', -- new | approved | hidden | dismissed
    created_at   TEXT NOT NULL,
    reviewed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status, created_at);
CREATE TABLE IF NOT EXISTS job_reports (
    job_key    TEXT NOT NULL,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason     TEXT NOT NULL,          -- 'scam' | 'not_hiring' | 'closed'
    created_at TEXT NOT NULL,
    PRIMARY KEY (job_key, user_id)
);
CREATE INDEX IF NOT EXISTS idx_job_reports_user_key ON job_reports(user_id, job_key);
-- SMS codes that prove a mobile number (agent/sms_otp.py). Only an HMAC of the code is stored.
CREATE TABLE IF NOT EXISTS phone_otps (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    phone      TEXT NOT NULL,
    code_hash  TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    used       INTEGER NOT NULL DEFAULT 0,
    ip         TEXT
);
CREATE INDEX IF NOT EXISTS idx_phone_otps_user ON phone_otps(user_id, id);
CREATE INDEX IF NOT EXISTS idx_phone_otps_phone ON phone_otps(phone, created_at);

-- 6-digit email verification codes (agent/email_otp.py): only an HMAC hash of the code is stored.
CREATE TABLE IF NOT EXISTS email_otps (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email      TEXT NOT NULL,
    code_hash  TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    used       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_email_otps_user ON email_otps(user_id, id);

-- One-time tokens for password reset and email verification (only the SHA-256 hash is stored).
CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose    TEXT NOT NULL,          -- 'reset' | 'verify'
    expires_at TEXT NOT NULL,
    used_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);

CREATE TABLE IF NOT EXISTS fetch_cache (
    query_key  TEXT PRIMARY KEY,
    fetched_at TEXT NOT NULL,
    job_keys   TEXT NOT NULL,           -- JSON list of job_pool keys
    quiet      INTEGER NOT NULL DEFAULT 0  -- 1 = the last answer had nothing new: wait longer before asking again
);

-- CMS Pages & per-page SEO settings (agent/cms_seo.py): manages built-in routes and custom CMS pages.
CREATE TABLE IF NOT EXISTS cms_pages (
    id               SERIAL PRIMARY KEY,
    slug             TEXT NOT NULL UNIQUE,
    builtin_key      TEXT UNIQUE,
    title            TEXT NOT NULL,
    excerpt          TEXT NOT NULL DEFAULT '',
    content_html     TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL DEFAULT 'published',  -- 'draft' | 'published'
    is_public        INTEGER NOT NULL DEFAULT 1,
    seo_title        TEXT NOT NULL DEFAULT '',
    meta_description TEXT NOT NULL DEFAULT '',
    focus_keyword    TEXT NOT NULL DEFAULT '',
    canonical_url    TEXT NOT NULL DEFAULT '',
    robots_index     INTEGER NOT NULL DEFAULT 1,
    robots_follow    INTEGER NOT NULL DEFAULT 1,
    og_title         TEXT NOT NULL DEFAULT '',
    og_description   TEXT NOT NULL DEFAULT '',
    og_image         TEXT NOT NULL DEFAULT '',
    og_image_alt     TEXT NOT NULL DEFAULT '',
    schema_type      TEXT NOT NULL DEFAULT 'WebPage',
    schema_json      TEXT NOT NULL DEFAULT '',
    audit_summary    TEXT NOT NULL DEFAULT '',
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    published_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_cms_pages_status ON cms_pages(status, is_public, robots_index);
CREATE INDEX IF NOT EXISTS idx_cms_pages_canonical ON cms_pages(canonical_url);

-- Header & navigation structure (agent/cms_seo.py): parent menus, submenus, ordering, page assignments.
CREATE TABLE IF NOT EXISTS cms_nav_items (
    id              SERIAL PRIMARY KEY,
    menu_group      TEXT NOT NULL DEFAULT 'main',        -- 'main' | 'tools' | 'pages_guide' | 'pages_legal'
    parent_id       INTEGER REFERENCES cms_nav_items(id) ON DELETE CASCADE,
    label           TEXT NOT NULL,
    subtitle        TEXT NOT NULL DEFAULT '',
    page_id         INTEGER REFERENCES cms_pages(id) ON DELETE SET NULL,
    external_url    TEXT NOT NULL DEFAULT '',
    sort_order      INTEGER NOT NULL DEFAULT 0,
    visible         INTEGER NOT NULL DEFAULT 1,
    open_in_new_tab INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cms_nav_group_order ON cms_nav_items(menu_group, parent_id, sort_order, id);

-- URL Redirects (agent/cms_seo.py): enforced server-side in Next.js middleware with loop & chain guards.
CREATE TABLE IF NOT EXISTS seo_redirects (
    id              SERIAL PRIMARY KEY,
    source_path     TEXT NOT NULL UNIQUE,
    destination_url TEXT NOT NULL,
    status_code     INTEGER NOT NULL DEFAULT 301,        -- 301 | 302
    enabled         INTEGER NOT NULL DEFAULT 1,
    hits            INTEGER NOT NULL DEFAULT 0,
    note            TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    last_hit_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_seo_redirects_enabled ON seo_redirects(enabled, source_path);

-- Blog & Latest News posts (agent/cms_blog.py): rich articles, categories, FAQ JSON-LD, SEO metadata.
CREATE TABLE IF NOT EXISTS cms_posts (
    id               SERIAL PRIMARY KEY,
    slug             TEXT NOT NULL UNIQUE,
    post_type        TEXT NOT NULL DEFAULT 'blog',          -- 'blog' | 'news'
    category         TEXT NOT NULL DEFAULT 'Career Guides',
    tags_json        TEXT NOT NULL DEFAULT '[]',
    title            TEXT NOT NULL,
    excerpt          TEXT NOT NULL DEFAULT '',
    content_html     TEXT NOT NULL DEFAULT '',
    cover_image      TEXT NOT NULL DEFAULT '',
    cover_image_alt  TEXT NOT NULL DEFAULT '',
    author_name      TEXT NOT NULL DEFAULT 'ApplyAlter Editorial',
    reading_time_min INTEGER NOT NULL DEFAULT 3,
    featured         INTEGER NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'draft',         -- 'draft' | 'published'
    seo_title        TEXT NOT NULL DEFAULT '',
    meta_description TEXT NOT NULL DEFAULT '',
    focus_keyword    TEXT NOT NULL DEFAULT '',
    canonical_url    TEXT NOT NULL DEFAULT '',
    robots_index     INTEGER NOT NULL DEFAULT 1,
    robots_follow    INTEGER NOT NULL DEFAULT 1,
    og_title         TEXT NOT NULL DEFAULT '',
    og_description   TEXT NOT NULL DEFAULT '',
    og_image         TEXT NOT NULL DEFAULT '',
    og_image_alt     TEXT NOT NULL DEFAULT '',
    faq_json         TEXT NOT NULL DEFAULT '[]',
    schema_type      TEXT NOT NULL DEFAULT 'BlogPosting',   -- 'BlogPosting' | 'NewsArticle'
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    published_at     TEXT,
    content_updated_at TEXT                                  -- last real change to title/body/excerpt/FAQ
);
CREATE INDEX IF NOT EXISTS idx_cms_posts_status ON cms_posts(status, post_type, published_at);
CREATE INDEX IF NOT EXISTS idx_cms_posts_category ON cms_posts(category);

-- Uploaded CMS images stored directly in Postgres so container restarts never wipe media.
CREATE TABLE IF NOT EXISTS cms_media (
    id          SERIAL PRIMARY KEY,
    filename    TEXT NOT NULL,
    mime_type   TEXT NOT NULL,
    size_bytes  INTEGER NOT NULL,
    alt_text    TEXT NOT NULL DEFAULT '',
    data        BYTEA NOT NULL,
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_messages (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL,
    topic_id    TEXT NOT NULL DEFAULT 'other',
    topic_label TEXT NOT NULL DEFAULT '',
    message     TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'new', -- 'new' | 'replied' | 'archived'
    admin_note  TEXT NOT NULL DEFAULT '',
    emailed     INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contact_messages_status_time ON contact_messages(status, created_at);
-- What each signed-in person does, website and extension (agent/activity.py): every action they take (from the API
-- itself) and the screens they open. Never resume text, typed answers or email bodies: only names and short ids.
CREATE TABLE IF NOT EXISTS user_events (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client     TEXT NOT NULL,          -- 'web' | 'extension'
    sid        TEXT NOT NULL DEFAULT '', -- the visit it belongs to (user_sessions.sid); '' when the API saw it alone
    event      TEXT NOT NULL,          -- 'view' (a screen), 'action' (an API call that changes something), or a name
    page       TEXT NOT NULL DEFAULT '', -- screen path / extension view, or the API path with ids as {id}
    detail     TEXT NOT NULL DEFAULT '', -- short: HTTP status, method, a label
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_events_user_time ON user_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_user_events_time ON user_events(created_at);
-- One row per visit: opened -> 30 minutes without activity ends it. active_seconds counts only time the screen was
-- in front and the person did something in the last minute (heartbeats), so a forgotten tab adds nothing.
CREATE TABLE IF NOT EXISTS user_sessions (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client         TEXT NOT NULL,
    sid            TEXT NOT NULL,
    started_at     TEXT NOT NULL,
    last_at        TEXT NOT NULL,
    active_seconds INTEGER NOT NULL DEFAULT 0,
    views          INTEGER NOT NULL DEFAULT 0,
    actions        INTEGER NOT NULL DEFAULT 0,
    UNIQUE (user_id, client, sid)
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_time ON user_sessions(user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_user_sessions_time ON user_sessions(started_at);
"""


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


_READY: set[str] = set()      # databases whose schema/migrations already ran in this process
_RESET: set[str] = set()      # tests: databases already emptied (an "old database" test builds its tables first)
_READY_LOCK = threading.Lock()
_REVOKED_LOCK = threading.Lock()
_REVOKED_CACHE: dict[str, tuple[float, set[str]]] = {}
_REVOKED_TTL = 30.0
_APP_SETTINGS_LOCK = threading.Lock()
_APP_SETTINGS_CACHE: dict[str, tuple[float, dict]] = {}
_APP_SETTINGS_TTL = 30.0
_COST_LOCK = threading.Lock()
_COST_CACHE: dict[tuple[str, str], tuple[float, float]] = {}
_COST_TTL = 10.0


def scope() -> str:
    """Which database is in use: "app", or one per test (caches keyed on the database use this)."""
    return f"test:{TEST_SCOPE}" if TEST_SCOPE else "app"


def columns(conn, table: str) -> set[str]:
    """The table's column names (empty if it doesn't exist yet), for migrations."""
    return {r[0] for r in conn.execute("SELECT column_name FROM information_schema.columns "
                                       "WHERE table_schema = current_schema() AND table_name = ?", (table,))}


def connect():
    """A pooled Postgres connection (agent/pg.py). Creating tables and checking migrations is done once per
    database per process (it used to run on every request: most of a fast request's time)."""
    if not DATABASE_URL:
        raise RuntimeError(NO_DATABASE_MSG)
    from . import pg

    key = scope()
    if key not in _READY:
        with _READY_LOCK:
            if key not in _READY:
                fresh = False
                if TEST_SCOPE and key not in _RESET:  # tests: empty first (it ends every other session)
                    _RESET.add(key)
                    with _REVOKED_LOCK:
                        _REVOKED_CACHE.pop(key, None)
                    with _APP_SETTINGS_LOCK:
                        _APP_SETTINGS_CACHE.pop(key, None)
                    with _COST_LOCK:
                        for ck in [k for k in _COST_CACHE if k[0] == key]:
                            _COST_CACHE.pop(ck, None)
                    if pg.empty_tables(DATABASE_URL, _TEST_SCHEMA["fp"]):  # schema still as built: just empty it
                        _READY.add(key)
                        return pg.connect(DATABASE_URL)
                    pg.reset_schema(DATABASE_URL)
                    fresh = True
                conn = pg.connect(DATABASE_URL)
                conn.executescript(pg.schema_sql(SCHEMA))
                _migrate(conn)
                _READY.add(key)
                if fresh:
                    # only a schema built from nothing is reused: one upgraded from a test's old-style tables
                    # (start_empty) differs in details a fingerprint can't see, such as column defaults
                    _TEST_SCHEMA["fp"] = pg.schema_fingerprint(DATABASE_URL)
                return conn
    return pg.connect(DATABASE_URL)


def start_empty() -> None:
    """Tests: empty the database now, so a test can create old-style tables before the app's first connect
    (which then upgrades them, as on a real server)."""
    from . import pg

    _TEST_SCHEMA["fp"] = None  # the next test rebuilds the schema from scratch
    key = scope()
    with _READY_LOCK:
        pg.reset_schema(DATABASE_URL)
        _RESET.add(key)
        _READY.discard(key)
    with _REVOKED_LOCK:
        _REVOKED_CACHE.pop(key, None)
    with _APP_SETTINGS_LOCK:
        _APP_SETTINGS_CACHE.pop(key, None)
    with _COST_LOCK:
        for ck in [k for k in _COST_CACHE if k[0] == key]:
            _COST_CACHE.pop(ck, None)


def reset_ready() -> None:
    """Run schema setup again on the next connect (after a restore, or in tests)."""
    _TEST_SCHEMA["fp"] = None
    with _READY_LOCK:
        _READY.clear()
    with _REVOKED_LOCK:
        _REVOKED_CACHE.clear()
    with _APP_SETTINGS_LOCK:
        _APP_SETTINGS_CACHE.clear()
    with _COST_LOCK:
        _COST_CACHE.clear()


def _migrate(conn) -> None:
    """Add columns introduced after a database was first created."""
    ecols = columns(conn, "app_errors")
    for col in ("issue_at", "issue_url"):
        if ecols and col not in ecols:
            conn.execute(f"ALTER TABLE app_errors ADD COLUMN {col} TEXT")
    qcols = columns(conn, "email_queue")
    if qcols and "delivery" not in qcols:
        conn.execute("ALTER TABLE email_queue ADD COLUMN delivery TEXT")
    acols = columns(conn, "applications")
    for col, decl in (("cover_letter", "TEXT"), ("cover_letter_attached", "INTEGER NOT NULL DEFAULT 0"),
                      ("from_memory", "INTEGER NOT NULL DEFAULT 0"), ("by_ai", "INTEGER NOT NULL DEFAULT 0")):
        if acols and col not in acols:
            conn.execute(f"ALTER TABLE applications ADD COLUMN {col} {decl}")
    pcols = columns(conn, "apply_profiles")
    if pcols and "remember_answers" not in pcols:
        conn.execute("ALTER TABLE apply_profiles ADD COLUMN remember_answers INTEGER NOT NULL DEFAULT 1")
    cols = columns(conn, "user_settings")
    if "gemini_key" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN gemini_key TEXT")
    if cols and "resume_json" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN resume_json TEXT")
    if cols and "resume_template" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN resume_template TEXT NOT NULL DEFAULT 'classic'")
    if cols and "resume_file_b64" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN resume_file_b64 TEXT")
    if cols and "resume_file_mime" not in cols:
        conn.execute("ALTER TABLE user_settings ADD COLUMN resume_file_mime TEXT")
    # Users can no longer bring their own API keys (only the admin's platform keys are used), so keys saved
    # before that change are wiped: an unused secret should not sit in the database or in backups.
    key_cols = [c for c in ("anthropic_key", "gemini_key", "adzuna_app_id", "adzuna_app_key")
                if c in cols or c == "gemini_key"]
    if cols:
        conn.execute(f"UPDATE user_settings SET {', '.join(f'{c} = NULL' for c in key_cols)} "
                     f"WHERE {' OR '.join(f'{c} IS NOT NULL' for c in key_cols)}")
    mcols = columns(conn, "mail_sends")
    for col in ("thread_id", "rfc_message_id"):  # same-thread follow-ups (agent/mail_send.py)
        if mcols and col not in mcols:
            conn.execute(f"ALTER TABLE mail_sends ADD COLUMN {col} TEXT")
    jcols = columns(conn, "jobs")
    for col in ("tailored_resume", "tailor_audit", "jd_requirements", "cover_letter", "hr_email", "interview_prep", "mock_history", "ai_flags"):
        if jcols and col not in jcols:
            conn.execute(f"ALTER TABLE jobs ADD COLUMN {col} TEXT")
    for col in ("live_state", "live_reason", "live_checked_at"):  # "is it still open?" (agent/liveness.py)
        if jcols and col not in jcols:
            conn.execute(f"ALTER TABLE jobs ADD COLUMN {col} TEXT")
    # Results funnel: when each stage was first reached (status alone forgets "had an interview, then rejected").
    new_stage_cols = [c for c in FUNNEL_COLS if jcols and c not in jcols]
    for col in new_stage_cols:
        conn.execute(f"ALTER TABLE jobs ADD COLUMN {col} {'INTEGER NOT NULL DEFAULT 0' if col == 'followup_count' else 'TEXT'}")
    if "applied_at" in new_stage_cols:  # best guess for jobs moved before this existed
        conn.execute("""UPDATE jobs SET applied_at = status_at
                        WHERE status IN ('applied','interview','offer','rejected')""")
        conn.execute("""UPDATE jobs SET replied_at = status_at
                        WHERE status IN ('interview','offer','rejected')""")
        conn.execute("UPDATE jobs SET interview_at = status_at WHERE status IN ('interview','offer')")
        conn.execute("UPDATE jobs SET offer_at = status_at WHERE status = 'offer'")
        conn.execute("UPDATE jobs SET rejected_at = status_at WHERE status = 'rejected'")
    pcols = columns(conn, "job_pool")
    for col, ddl in (("skills", "TEXT"), ("exp_min", "DOUBLE PRECISION"), ("exp_max", "DOUBLE PRECISION"), ("tagged", "INTEGER NOT NULL DEFAULT 0")):
        if pcols and col not in pcols:  # resume market score (agent/market.py)
            conn.execute(f"ALTER TABLE job_pool ADD COLUMN {col} {ddl}")
    ccols = columns(conn, "fetch_cache")
    if ccols and "quiet" not in ccols:
        conn.execute("ALTER TABLE fetch_cache ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pool_tagged ON job_pool(tagged)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pool_fetched ON job_pool(fetched_at)")  # market score: recent posts
    if pcols and "first_seen" not in pcols:
        conn.execute("ALTER TABLE job_pool ADD COLUMN first_seen TEXT")
        conn.execute("UPDATE job_pool SET first_seen = fetched_at")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pool_company ON job_pool(company)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pool_company_title ON job_pool(company, title)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_user_url ON jobs(user_id, url)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_user_fetched ON jobs(user_id, fetched_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_user_score ON jobs(user_id, score DESC, id DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_usage_billing_time ON usage(billing, created_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_job_reports_user_key ON job_reports(user_id, job_key)")
    acols = columns(conn, "alert_inbox")
    for col, ddl in (("site", "TEXT"), ("left_out", "INTEGER NOT NULL DEFAULT 0")):
        if acols and col not in acols:
            conn.execute(f"ALTER TABLE alert_inbox ADD COLUMN {col} {ddl}")
    ucols = columns(conn, "users")
    for col, ddl in (("role", "TEXT NOT NULL DEFAULT 'user'"), ("disabled", "INTEGER NOT NULL DEFAULT 0"),
                     ("run_limit", "INTEGER"), ("kit_limit", "INTEGER"),
                     ("email_verified", "INTEGER NOT NULL DEFAULT 0"),
                     ("session_epoch", "INTEGER NOT NULL DEFAULT 0"), ("last_seen_at", "TEXT"),
                     ("alert_token", "TEXT"), ("alert_setup", "TEXT"), ("pro_until", "TEXT"),
                     ("plan_chosen", "INTEGER NOT NULL DEFAULT 0"),
                     ("act_as_user", "INTEGER NOT NULL DEFAULT 0"),
                     ("totp_secret", "TEXT"),
                     ("totp_enabled", "INTEGER NOT NULL DEFAULT 0"),
                     ("totp_last_step", "INTEGER"), ("mfa_recovery", "TEXT"),
                     ("ai_source", "TEXT"), ("ai_landing", "TEXT"),
                     ("phone", "TEXT"), ("phone_verified", "INTEGER NOT NULL DEFAULT 0"),
                     ("phone_legacy", "INTEGER NOT NULL DEFAULT 0"),
                     *((c, "TEXT") for c in ("signup_country", "signup_region", "signup_city", "last_country",
                                             "last_region", "last_city", "last_geo_at", "signup_source",
                                             "signup_medium", "signup_campaign", "signup_referrer",
                                             "signup_landing", "referral_code", "referral_rewarded_at")),
                     ("referred_by", "INTEGER")):
        if ucols and col not in ucols:
            conn.execute(f"ALTER TABLE users ADD COLUMN {col} {ddl}")
            if col == "email_verified":  # accounts made before verification existed count as verified
                conn.execute("UPDATE users SET email_verified = 1")
            if col == "phone_legacy":  # people who joined before phone checks get a grace period (agent/account.py)
                conn.execute("UPDATE users SET phone_legacy = 1 WHERE email_verified = 1")
            if col == "plan_chosen":  # anyone who already paid has chosen; the rest pick once at next visit
                conn.execute("UPDATE users SET plan_chosen = 1 WHERE id IN (SELECT user_id FROM passes)")
    gcols = columns(conn, "usage")
    if gcols and "job_id" not in gcols:
        conn.execute("ALTER TABLE usage ADD COLUMN job_id INTEGER")
    paycols = columns(conn, "payments")
    for col in ("item", "replaces_pass", "pass_id", "coins", "refunded_paise", "refunded_at"):
        if paycols and col not in paycols:
            conn.execute(f"ALTER TABLE payments ADD COLUMN {col} {'TEXT' if col in ('item', 'refunded_at') else 'INTEGER'}")
            if col == "refunded_paise":  # earlier full refunds: the whole amount, dated at purchase (best known)
                conn.execute("UPDATE payments SET refunded_paise = amount_paise, refunded_at = COALESCE(paid_at, "
                             "created_at) WHERE status = 'refunded'")
    if paycols:
        # money records outlive a deleted account (delete_user unlinks them instead of letting them cascade)
        conn.execute("ALTER TABLE payments ALTER COLUMN user_id DROP NOT NULL")
        conn.execute("ALTER TABLE usage ALTER COLUMN user_id DROP NOT NULL")
    appcols = columns(conn, "applications")
    if appcols and "left_empty" not in appcols:
        conn.execute("ALTER TABLE applications ADD COLUMN left_empty INTEGER NOT NULL DEFAULT 0")
    postcols = columns(conn, "cms_posts")
    if postcols and "content_updated_at" not in postcols:
        conn.execute("ALTER TABLE cms_posts ADD COLUMN content_updated_at TEXT")
    passcols = columns(conn, "passes")
    for col in ("reminded_soon_at", "reminded_end_at"):
        if passcols and col not in passcols:
            conn.execute(f"ALTER TABLE passes ADD COLUMN {col} TEXT")
    drcols = columns(conn, "daily_runs")
    if drcols and "claimed_at" not in drcols:  # lost bookings after a restart (claim_daily_run)
        conn.execute("ALTER TABLE daily_runs ADD COLUMN claimed_at TEXT")
    # A lot's remaining sparks can never go below 0 (coins._drain_lots also checks it in its UPDATE). Old databases:
    # clamp any bad row first, add the rule without checking old rows, then check them (no long lock on the table).
    if columns(conn, "coin_lots") and not conn.execute(
            "SELECT 1 FROM pg_constraint WHERE conname = 'coin_lots_remaining_ok'").fetchone():
        conn.execute("UPDATE coin_lots SET remaining = 0 WHERE remaining < 0")
        conn.execute("ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_remaining_ok CHECK (remaining >= 0) NOT VALID")
        conn.execute("ALTER TABLE coin_lots VALIDATE CONSTRAINT coin_lots_remaining_ok")
    # The old single "Pro pass" (users.pro_until) becomes a Max 30 days pass until the same date, once.
    if ucols and "pro_until" in columns(conn, "users"):
        now = _now()
        for r in conn.execute("SELECT id, pro_until FROM users WHERE pro_until > ? AND id NOT IN "
                              "(SELECT user_id FROM passes)", (now,)).fetchall():
            conn.execute("INSERT INTO passes (user_id, plan, starts_at, ends_at, source, status, created_at) "
                         "VALUES (?, 'month', ?, ?, 'legacy', 'active', ?)", (r[0], now, r[1], now))
    if ucols:
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_alert_token ON users(alert_token) WHERE alert_token IS NOT NULL")
        # one verified mobile number, one account
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code) "
                     "WHERE referral_code IS NOT NULL")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by) WHERE referred_by IS NOT NULL")
    if ucols:
        # 2-step login is for admin accounts only (2026-12-24): a regular user's old setup is switched off, so they
        # are never asked for a code they no longer manage anywhere. Runs until no such row is left.
        conn.execute("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = NULL, "
                     "mfa_recovery = NULL WHERE role <> 'admin' AND (totp_enabled = 1 OR totp_secret IS NOT NULL)")
    if "ip" in columns(conn, "phone_otps"):
        # The privacy page promises no IP address is kept: old code rows had one (the limit per network is in memory).
        conn.execute("UPDATE phone_otps SET ip = NULL WHERE ip IS NOT NULL")
    # Names saved with LinkedIn's follower count ("Acme91 followers"): the letter and the people search used them.
    for table in ("jobs", "job_submissions"):
        if "company" in columns(conn, table):
            conn.execute(f"UPDATE {table} SET company = regexp_replace(company, ?, '') "
                         "WHERE company ~ ? AND regexp_replace(company, ?, '') <> ''", (_FOLLOWERS,) * 3)
    # No admin yet (installs from before roles existed): only the owner's ADMIN_EMAILS accounts become admin.
    # Never "the oldest account" or "whoever signed up first"; without ADMIN_EMAILS, use `npm run admin`.
    if not conn.execute("SELECT 1 FROM users WHERE role = 'admin'").fetchone():
        raw = ",".join(v for v in (os.getenv("ADMIN_EMAILS"), os.getenv("ADMIN_EMAIL")) if v)
        for email in {e.strip().lower() for e in raw.split(",") if e.strip()}:
            conn.execute("UPDATE users SET role = 'admin', email_verified = 1 WHERE email = ?", (email,))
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
                  session_epoch, last_seen_at, plan_chosen, act_as_user, totp_enabled,
                  phone, phone_verified, phone_legacy FROM users WHERE id = ?""",
        (user_id,),
    ).fetchone()


def user_auth_by_id(conn, user_id: int):
    """Sensitive auth columns (password_hash, totp_secret) kept separate from user_by_id."""
    return conn.execute(
        """SELECT id, email, role, password_hash, disabled, session_epoch, totp_secret, totp_enabled,
                  totp_last_step, mfa_recovery
           FROM users WHERE id = ?""",
        (user_id,),
    ).fetchone()


def update_user(conn, user_id: int, **fields) -> None:
    allowed = {"role", "disabled", "run_limit", "kit_limit", "email_verified", "session_epoch",
               "last_seen_at", "password_hash", "plan_chosen", "name", "act_as_user",
               "totp_secret", "totp_enabled", "totp_last_step", "mfa_recovery",
               "phone", "phone_verified", "phone_legacy", "email"}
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


def settings(conn, user_id: int, *, include_file: bool = False):
    cols = "*" if include_file else "user_id, config_json, resume_text, resume_name, resume_json, resume_template, updated_at"
    return conn.execute(f"SELECT {cols} FROM user_settings WHERE user_id = ?", (user_id,)).fetchone()


def update_settings(conn, user_id: int, **fields) -> None:
    allowed = {"config_json", "resume_text", "resume_name", "resume_json", "resume_template",
               "resume_file_b64", "resume_file_mime"}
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
def platform_cost_since(conn, since: str) -> float:
    """AI cost paid with the platform's key since a date, all users together."""
    sc = scope()
    if not TEST_SCOPE:
        now_m = time.monotonic()
        with _COST_LOCK:
            hit = _COST_CACHE.get((sc, since))
            if hit and now_m < hit[0]:
                return hit[1]
    row = conn.execute(
        "SELECT COALESCE(SUM(cost_usd), 0) FROM usage WHERE billing = 'platform' AND created_at >= ?", (since,)
    ).fetchone()
    val = float(row[0] or 0)
    if not TEST_SCOPE:
        with _COST_LOCK:
            _COST_CACHE[(sc, since)] = (time.monotonic() + _COST_TTL, val)
    return val


def known_keys(conn, user_id: int) -> set[str]:
    return {r[0] for r in conn.execute("SELECT job_key FROM jobs WHERE user_id = ?", (user_id,))}


def job_fingerprints(conn, user_id: int):
    """Title/company/location of every saved job, for spotting the same posting under a new ID."""
    return conn.execute("SELECT title, company, location, source FROM jobs WHERE user_id = ?", (user_id,)).fetchall()


# LinkedIn shows "91 followers" right behind a company's name, and older extensions read both as the name.
_FOLLOWERS = r"\s*[0-9]{1,3}(,[0-9]{2,3})*(\.[0-9]+)?[KkMm]?\+?\s+[Ff]ollowers?\s*$"


def company_name(name: str | None) -> str:
    """A company's name without the follower count, or as it was when that is all there is."""
    name = (name or "").strip()
    return re.sub(_FOLLOWERS, "", name) or name


def insert_job(conn, user_id: int, job: Job, matched: list[str]) -> int:
    job.company = company_name(job.company)
    cur = conn.execute(
        """INSERT INTO jobs
           (user_id, job_key, source, title, company, location, url, description,
            salary, posted, fetched_at, skill_matches)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING""",
        (user_id, job.key, job.source, job.title, job.company, job.location, job.url,
         job.description, job.salary, job.posted, _now(), json.dumps(matched)),
    )
    conn.commit()
    if cur.rowcount:
        return cur.lastrowid
    return conn.execute(
        "SELECT id FROM jobs WHERE user_id = ? AND job_key = ?", (user_id, job.key)
    ).fetchone()[0]


def unscored(conn, user_id: int, limit: int, skip=None):
    """Jobs waiting for an AI score, best keyword match first. `skip(row)` drops rows (e.g. obvious scams)
    without counting them towards the limit."""
    out = []
    for row in conn.execute(
        """SELECT * FROM jobs WHERE user_id = ? AND score IS NULL AND status = 'new'
           ORDER BY json_array_length(skill_matches) DESC, id DESC""",
        (user_id,),
    ):
        if skip and skip(row):
            continue
        out.append(row)
        if len(out) >= limit:
            break
    return out


def report_job(conn, user_id: int, job_key: str, reason: str | None) -> None:
    """Save (or with reason=None remove) this user's fake-hiring report on a job."""
    if reason is None:
        conn.execute("DELETE FROM job_reports WHERE job_key = ? AND user_id = ?", (job_key, user_id))
    else:
        conn.execute(
            """INSERT INTO job_reports (job_key, user_id, reason, created_at) VALUES (?,?,?,?)
               ON CONFLICT(job_key, user_id) DO UPDATE SET reason=excluded.reason, created_at=excluded.created_at""",
            (job_key, user_id, reason, _now()),
        )
    conn.commit()


def save_score(conn, user_id: int, job_id: int, result: dict):
    conn.execute(
        """UPDATE jobs SET score=?, verdict=?, matching=?, missing=?, reason=?, ai_flags=?
           WHERE id=? AND user_id=?""",
        (result["score"], result["verdict"], json.dumps(result["matching_skills"]),
         json.dumps(result["missing_skills"]), result["reason"], json.dumps(result.get("red_flags") or []),
         job_id, user_id),
    )
    conn.commit()


FUNNEL_COLS = ("applied_at", "replied_at", "interview_at", "offer_at", "rejected_at", "apply_meta",
               "followup_at", "followup_count")

# Moving to a status sets the first-reached time of that stage and the stages it implies (an interview means
# you applied and they replied). Moving back undoes later stages, so a mis-click doesn't stay in the numbers.
# Stages: (set if empty, clear).
_STAGES = {
    "new": ((), ("applied_at", "replied_at", "interview_at", "offer_at", "rejected_at", "apply_meta",
                      "followup_at")),
    "shortlisted": ((), ("applied_at", "replied_at", "interview_at", "offer_at", "rejected_at", "apply_meta",
                      "followup_at")),
    "skipped": ((), ("applied_at", "replied_at", "interview_at", "offer_at", "rejected_at", "apply_meta",
                      "followup_at")),
    "applied": (("applied_at",), ("interview_at", "offer_at", "rejected_at")),
    "interview": (("applied_at", "replied_at", "interview_at"), ("offer_at", "rejected_at")),
    "offer": (("applied_at", "replied_at", "interview_at", "offer_at"), ("rejected_at",)),
    "rejected": (("applied_at", "replied_at", "rejected_at"), ()),
}


def set_status(conn, user_id: int, job_id: int, status: str, note: str = ""):
    now = _now()
    set_cols, clear_cols = _STAGES.get(status, ((), ()))
    parts = [f"{c} = COALESCE({c}, :now)" for c in set_cols] + [f"{c} = NULL" for c in clear_cols]
    if "applied_at" in clear_cols:
        parts.append("followup_count = 0")
    if "applied_at" in set_cols:
        # What the application went out with, frozen now so later edits don't rewrite history.
        parts.append("""apply_meta = COALESCE(apply_meta, json_build_object(
            'tailored', (tailored_resume IS NOT NULL)::int, 'email', (hr_email IS NOT NULL)::int)::text)""")
    extra = (", " + ", ".join(parts)) if parts else ""
    conn.execute(
        f"""UPDATE jobs SET status = :status, status_at = :now, notes = COALESCE(notes,'') || :note{extra}
            WHERE id = :id AND user_id = :uid""",
        {"status": status, "now": now, "note": f"\n[{status}] {note}" if note else "", "id": job_id, "uid": user_id},
    )
    conn.commit()


def set_live(conn, user_id: int, job_id: int, state: str, reason: str) -> None:
    conn.execute("UPDATE jobs SET live_state = ?, live_reason = ?, live_checked_at = ? WHERE id = ? AND user_id = ?",
                 (state, reason[:300], _now(), job_id, user_id))
    conn.commit()


def mark_followup(conn, user_id: int, job_id: int) -> None:
    """The user sent a follow-up: count it and restart the wait."""
    conn.execute(
        "UPDATE jobs SET followup_at = ?, followup_count = followup_count + 1 "
        "WHERE id = ? AND user_id = ? AND applied_at IS NOT NULL",
        (_now(), job_id, user_id),
    )
    conn.commit()


def set_replied(conn, user_id: int, job_id: int, replied: bool) -> None:
    """A recruiter answered (before any interview). Only meaningful once applied."""
    conn.execute(
        "UPDATE jobs SET replied_at = CASE WHEN ? = 1 THEN COALESCE(replied_at, ?) "
        "WHEN interview_at IS NOT NULL OR rejected_at IS NOT NULL THEN replied_at ELSE NULL END "
        "WHERE id = ? AND user_id = ? AND applied_at IS NOT NULL",
        (int(replied), _now(), job_id, user_id),
    )
    conn.commit()


JOB_DOCS = {"tailored_resume", "tailor_audit", "jd_requirements", "cover_letter", "hr_email", "interview_prep", "mock_history"}


def update_job_details(conn, user_id: int, job_id: int, *, description: str,
                       title: str | None = None, company: str | None = None,
                       location: str | None = None) -> None:
    """Update a saved job's description (and optional metadata) and clear stale tailor audit cache."""
    sets = ["description = ?", "tailor_audit = NULL"]
    params: list = [description]
    if title is not None and title.strip():
        sets.append("title = ?")
        params.append(title.strip()[:200])
    if company is not None and company.strip():
        sets.append("company = ?")
        params.append(company_name(company)[:120])
    if location is not None:
        sets.append("location = ?")
        params.append(location.strip()[:120])
    params.extend([job_id, user_id])
    conn.execute(f"UPDATE jobs SET {', '.join(sets)} WHERE id = ? AND user_id = ?", params)
    conn.commit()


def save_job_doc(conn, user_id: int, job_id: int, field: str, value) -> None:
    """Save an AI document on a job. Dicts and lists are stored as JSON."""
    if field not in JOB_DOCS:
        raise ValueError(field)
    stored = json.dumps(value) if isinstance(value, (dict, list)) else value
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


# Big per-job documents the job list never shows: the list reads only whether each one exists ('1' or NULL),
# instead of carrying every tailored resume and prep pack from the database just to drop it.
LIST_SKIPS = ("kit", "tailored_resume", "tailor_audit", "cover_letter", "hr_email", "interview_prep", "mock_history")
_job_list_cols: str | None = None


def _job_list_select(conn) -> str:
    global _job_list_cols
    if _job_list_cols is None:
        cols = sorted(columns(conn, "jobs"))
        _job_list_cols = ", ".join(
            f"CASE WHEN {c} IS NOT NULL AND {c} <> '' THEN '1' END AS {c}" if c in LIST_SKIPS else c for c in cols)
    return _job_list_cols


TRACKED_STATUSES = ("applied", "interview", "offer", "rejected")


def search(conn, user_id: int, status: str | None = None, min_score: int | None = None, limit: int = 300,
           tracked: bool = False, tailored: bool = False):
    """The user's jobs for list views: every field, but LIST_SKIPS only as '1' (exists) or None.
    tracked: only jobs in the Tracker (applied and later), which must never fall off a capped list;
    tailored: only jobs with a tailored resume."""
    where, args = ["user_id = ?"], [user_id]
    if status:
        where.append("status = ?")
        args.append(status)
    if tracked:
        where.append(f"status IN ({','.join('?' * len(TRACKED_STATUSES))})")
        args.extend(TRACKED_STATUSES)
    if tailored:
        where.append("tailored_resume IS NOT NULL AND tailored_resume <> ''")
    if min_score is not None:
        where.append("score >= ?")
        args.append(min_score)
    q = (f"SELECT {_job_list_select(conn)} FROM jobs WHERE {' AND '.join(where)} "
         "ORDER BY score IS NULL, score DESC, COALESCE(json_array_length(skill_matches), 0) DESC, id DESC LIMIT ?")
    return conn.execute(q, (*args, limit)).fetchall()


def counts(conn, user_id: int) -> dict:
    return dict(conn.execute(
        "SELECT status, COUNT(*) FROM jobs WHERE user_id = ? GROUP BY status", (user_id,)
    ).fetchall())


# ================================================================== app settings
def delete_user(conn, user_id: int) -> None:
    """Delete an account and everything that is theirs, except the money records: payments and AI costs stay,
    with user_id NULL, so past months' revenue, profit and AI cost don't change when someone leaves.
    A keyed hash of the email and verified mobile number is kept (deleted_identities, no readable value), so the
    same person signing up again gets no second welcome sparks or invite bonus; their email is taken out of saved
    error details."""
    from . import coins  # late import: coins imports db

    u = conn.execute("SELECT email, phone, phone_verified FROM users WHERE id = ?", (user_id,)).fetchone()
    if u:
        for kind, h in coins.identity_hashes(u["email"], u["phone"] if u["phone_verified"] else None):
            conn.execute("INSERT INTO deleted_identities (kind, hash, deleted_at) VALUES (?, ?, ?) "
                         "ON CONFLICT (kind, hash) DO UPDATE SET deleted_at = excluded.deleted_at", (kind, h, _now()))
        if u["email"]:  # one % each: pg.translate doubles a % written in the SQL, not one in a parameter
            conn.execute("UPDATE app_errors SET detail = replace(detail, ?, '[deleted account]') WHERE detail LIKE ?",
                         (u["email"], "%" + u["email"] + "%"))
    conn.execute("UPDATE payments SET user_id = NULL WHERE user_id = ?", (user_id,))
    conn.execute("UPDATE usage SET user_id = NULL WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM users WHERE id = ?", (user_id,))  # the rest cascades (foreign keys)
    conn.commit()
    from . import feedback  # late import: feedback imports db

    feedback.reset_public_cache()  # their testimonial (cascaded away) leaves the site now


def get_setting(conn, key: str):
    return all_settings(conn).get(key)


def all_settings(conn) -> dict:
    cache = None if TEST_SCOPE else getattr(conn, "_req_cache", None)
    if cache is not None and "all_settings" in cache:
        return dict(cache["all_settings"])
    sc = scope()
    if not TEST_SCOPE:
        now_m = time.monotonic()
        with _APP_SETTINGS_LOCK:
            hit = _APP_SETTINGS_CACHE.get(sc)
            if hit and now_m < hit[0]:
                if cache is not None:
                    cache["all_settings"] = dict(hit[1])
                return dict(hit[1])
    out = {k: json.loads(v) for k, v in conn.execute("SELECT key, value FROM app_settings") if v is not None}
    if not TEST_SCOPE:
        with _APP_SETTINGS_LOCK:
            _APP_SETTINGS_CACHE[sc] = (time.monotonic() + _APP_SETTINGS_TTL, dict(out))
    if cache is not None:
        cache["all_settings"] = dict(out)
    return out


def set_setting(conn, key: str, value) -> None:
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, json.dumps(value)),
    )
    conn.commit()
    with _APP_SETTINGS_LOCK:
        _APP_SETTINGS_CACHE.pop(scope(), None)


# ================================================================== usage
def today() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def month_start() -> str:
    return datetime.now().strftime("%Y-%m-01")


def record_usage(conn, user_id: int, kind: str, billing: str, provider: str | None = None,
                 model: str | None = None, cost=None, job_id: int | None = None) -> None:
    """`cost` is an llm.CostTracker (or None when no AI ran). `job_id`: the job it was for (plan counting)."""
    conn.execute(
        """INSERT INTO usage (user_id, kind, billing, provider, model, calls, input_tokens,
                              output_tokens, cost_usd, created_at, job_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
        (user_id, kind, billing, provider, model,
         getattr(cost, "calls", 0), getattr(cost, "input_tokens", 0), getattr(cost, "output_tokens", 0),
         round(getattr(cost, "usd", 0.0), 6), _now(), job_id),
    )
    conn.commit()
    if billing == "platform":
        sc = scope()
        with _COST_LOCK:
            for ck in [k for k in _COST_CACHE if k[0] == sc]:
                _COST_CACHE.pop(ck, None)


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
def claim_daily_run(conn, user_id: int, day: str, *, queued_before: str | None = None,
                    running_before: str | None = None) -> bool:
    """Book one user's daily search for `day`: True for exactly one caller, even with several server processes.
    A booking for `day` that was lost (the process holding it restarted) can be claimed again: still `queued` and
    booked before `queued_before`, or `running` and started before `running_before` (scheduler.tick passes both).
    The re-claim sets claimed_at to now, so a second process asking at the same moment finds it taken."""
    cur = conn.execute(
        """INSERT INTO daily_runs (user_id, run_date, status, claimed_at) VALUES (?, ?, 'queued', ?)
           ON CONFLICT (user_id) DO UPDATE SET run_date = excluded.run_date, status = 'queued', reason = NULL,
             started_at = NULL, finished_at = NULL, new_jobs = 0, emailed = 0, claimed_at = excluded.claimed_at
           WHERE daily_runs.run_date <> excluded.run_date
              OR (daily_runs.finished_at IS NULL AND (
                    (daily_runs.status = 'queued' AND COALESCE(daily_runs.claimed_at, '') < ?)
                 OR (daily_runs.status = 'running' AND COALESCE(daily_runs.started_at, '') < ?)))""",
        (user_id, day, _now(), queued_before or "", running_before or ""))
    conn.commit()
    return cur.rowcount == 1


def save_daily_run(conn, user_id: int, day: str, **fields) -> None:
    """Record how a user's daily search went (also for admin "Run now", which skips the booking)."""
    allowed = {"status", "reason", "started_at", "finished_at", "new_jobs", "emailed"}
    fields = {k: v for k, v in fields.items() if k in allowed}
    cols = ", ".join(fields)
    marks = ", ".join("?" for _ in fields)
    sets = ", ".join(f"{k} = excluded.{k}" for k in fields)
    conn.execute(
        f"""INSERT INTO daily_runs (user_id, run_date, {cols}) VALUES (?, ?, {marks})
            ON CONFLICT (user_id) DO UPDATE SET run_date = excluded.run_date, {sets}""",
        (user_id, day, *fields.values()))
    conn.commit()


def daily_run(conn, user_id: int):
    return conn.execute("SELECT * FROM daily_runs WHERE user_id = ?", (user_id,)).fetchone()


def claim_daily(conn, key: str, day: str) -> bool:
    """True for exactly one caller per day, even with several server processes."""
    conn.execute("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING", (key, json.dumps("")))
    cur = conn.execute("UPDATE app_settings SET value = ? WHERE key = ? AND value != ?",
                       (json.dumps(day), key, json.dumps(day)))
    conn.commit()
    with _APP_SETTINGS_LOCK:
        _APP_SETTINGS_CACHE.pop(scope(), None)
    return cur.rowcount == 1


# ================================================================== job source usage (quotas, health)
def record_source_usage(conn, source: str, calls: int = 0, jobs: int = 0, errors: int = 0, skipped: int = 0) -> None:
    day = datetime.now().strftime("%Y-%m-%d")
    conn.execute(
        """INSERT INTO source_usage (day, source, calls, jobs, errors, skipped) VALUES (?,?,?,?,?,?)
           ON CONFLICT(day, source) DO UPDATE SET calls = source_usage.calls + excluded.calls,
             jobs = source_usage.jobs + excluded.jobs, errors = source_usage.errors + excluded.errors,
             skipped = source_usage.skipped + excluded.skipped""",
        (day, source, calls, jobs, errors, skipped),
    )
    conn.commit()


def source_calls(conn, source: str, since_day: str) -> int:
    return conn.execute("SELECT COALESCE(SUM(calls), 0) FROM source_usage WHERE source = ? AND day >= ?",
                        (source, since_day)).fetchone()[0]


# ------------------------------------------------------------------ job submissions (user-added jobs for review)
def submit_job(conn, user_id: int, job_id: int, job) -> None:
    """Queue a job the user added by hand for an admin to check (once per job)."""
    conn.execute(
        "INSERT INTO job_submissions (user_id, job_id, title, company, location, url, description, posted, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, job_id) DO NOTHING",
        (user_id, job_id, job.title[:300], job.company[:200], (job.location or "")[:200], (job.url or "")[:1000],
         job.description or "", (job.posted or "")[:60], _now()))
    conn.commit()


def submission_states(conn, user_id: int) -> dict[int, tuple[str, str]]:
    """job id -> (status, reason) for the jobs this user sent for review."""
    return {r["job_id"]: (r["status"], r["reason"]) for r in conn.execute(
        "SELECT job_id, status, reason FROM job_submissions WHERE user_id = ?", (user_id,))}


# ------------------------------------------------------------------ skill bank (agent/requirements.py)
def skill_bank(conn, user_id: int) -> list:
    return conn.execute(
        "SELECT id, skill_key, label, kind, has, source, place, level, detail, updated_at FROM skill_bank "
        "WHERE user_id = ? ORDER BY has DESC, label", (user_id,)).fetchall()


def save_skill(conn, user_id: int, key: str, label: str, kind: str, answer: dict) -> None:
    """Add or replace one answer (answer = requirements.clean_answer())."""
    now = _now()
    conn.execute(
        "INSERT INTO skill_bank (user_id, skill_key, label, kind, has, source, place, level, detail, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, skill_key) DO UPDATE SET "
        "label = excluded.label, kind = excluded.kind, has = excluded.has, source = excluded.source, "
        "place = excluded.place, level = excluded.level, detail = excluded.detail, updated_at = excluded.updated_at",
        (user_id, key[:160], label[:160], kind[:20], answer["has"], answer["source"], answer["place"],
         answer["level"], answer["detail"], now, now))


def delete_skill(conn, user_id: int, skill_id: int) -> bool:
    cur = conn.execute("DELETE FROM skill_bank WHERE id = ? AND user_id = ?", (skill_id, user_id))
    conn.commit()
    return bool(cur.rowcount)


def _token_hash(token: str) -> str:
    import hashlib
    return hashlib.sha256(token.encode()).hexdigest()


def _session_hashes(token: str) -> list[str]:
    """What a logout is stored as: the token itself (rows written before renewals existed) and the login's id,
    which a renewed cookie keeps (deps._resolve_user), so one logout ends every copy of that login."""
    from . import security

    sid = security.session_id(token)
    return [_token_hash(token)] + ([_token_hash("sid:" + sid)] if sid else [])


def revoke_session(conn, token: str, days: int) -> None:
    """Log out: this login token stops working at once (it is signed, so otherwise it would last until it expires)."""
    now = datetime.now()
    conn.execute("DELETE FROM revoked_sessions WHERE expires_at < ?", (now.isoformat(timespec="seconds"),))
    for h in _session_hashes(token):
        conn.execute("INSERT INTO revoked_sessions (token_hash, expires_at) VALUES (?, ?) ON CONFLICT DO NOTHING",
                     (h, (now + timedelta(days=days)).isoformat(timespec="seconds")))
    conn.commit()
    with _REVOKED_LOCK:
        _REVOKED_CACHE.pop(scope(), None)


def session_revoked(conn, token: str) -> bool:
    hs = _session_hashes(token)
    sc = scope()
    now_m = time.monotonic()
    with _REVOKED_LOCK:
        hit = _REVOKED_CACHE.get(sc)
        if hit and now_m < hit[0]:
            return any(h in hit[1] for h in hs)
    now_iso = datetime.now().isoformat(timespec="seconds")
    hashes = {r[0] for r in conn.execute("SELECT token_hash FROM revoked_sessions WHERE expires_at >= ?", (now_iso,))}
    with _REVOKED_LOCK:
        _REVOKED_CACHE[sc] = (now_m + _REVOKED_TTL, hashes)
    return any(h in hashes for h in hs)


# ------------------------------------------------------------------ contact messages (public /contact -> admin inbox)
def insert_contact_message(
    conn,
    name: str,
    email: str,
    topic_id: str,
    topic_label: str,
    message: str,
    emailed: bool = True,
) -> int:
    """Persist an incoming public /contact submission so admins can triage and track it."""
    now = _now()
    row = conn.execute(
        "INSERT INTO contact_messages (name, email, topic_id, topic_label, message, status, admin_note, emailed, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, 'new', '', ?, ?, ?) RETURNING id",
        (name[:120], email[:200], topic_id[:40], topic_label[:120], message[:4000], 1 if emailed else 0, now, now),
    ).fetchone()
    conn.commit()
    return int(row[0])


def list_contact_messages(conn, status: str = "", limit: int = 100) -> tuple[list[dict], dict[str, int]]:
    """Return contact messages (newest first) plus status counts for the Admin Contact tab."""
    where = "WHERE status = ?" if status in ("new", "replied", "archived") else ""
    params: list = [status] if where else []
    rows = conn.execute(
        f"SELECT id, name, email, topic_id, topic_label, message, status, admin_note, emailed, created_at, updated_at "
        f"FROM contact_messages {where} ORDER BY id DESC LIMIT ?",
        (*params, max(1, min(int(limit), 500))),
    ).fetchall()
    counts = {"new": 0, "replied": 0, "archived": 0, "all": 0}
    for r in conn.execute("SELECT status, COUNT(*) AS n FROM contact_messages GROUP BY status").fetchall():
        st_key = str(r["status"])
        n = int(r["n"])
        if st_key in counts:
            counts[st_key] = n
        counts["all"] += n
    items = [
        {
            "id": r["id"],
            "name": r["name"],
            "email": r["email"],
            "topic_id": r["topic_id"],
            "topic_label": r["topic_label"],
            "message": r["message"],
            "status": r["status"],
            "admin_note": r["admin_note"],
            "emailed": bool(r["emailed"]),
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }
        for r in rows
    ]
    return items, counts


def update_contact_message(conn, msg_id: int, status: str | None = None, admin_note: str | None = None) -> dict | None:
    """Update status and/or internal admin note on a contact message."""
    sets: list[str] = ["updated_at = ?"]
    vals: list = [_now()]
    if status is not None:
        sets.append("status = ?")
        vals.append(status)
    if admin_note is not None:
        sets.append("admin_note = ?")
        vals.append(admin_note[:1000])
    vals.append(msg_id)
    row = conn.execute(
        f"UPDATE contact_messages SET {', '.join(sets)} WHERE id = ? "
        "RETURNING id, name, email, topic_id, topic_label, message, status, admin_note, emailed, created_at, updated_at",
        tuple(vals),
    ).fetchone()
    conn.commit()
    if not row:
        return None
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "topic_id": row["topic_id"],
        "topic_label": row["topic_label"],
        "message": row["message"],
        "status": row["status"],
        "admin_note": row["admin_note"],
        "emailed": bool(row["emailed"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def delete_contact_message(conn, msg_id: int) -> bool:
    cur = conn.execute("DELETE FROM contact_messages WHERE id = ?", (msg_id,))
    conn.commit()
    return bool(cur.rowcount)
