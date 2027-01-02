"""ApplyAlter backend.

Settings files are loaded here, before any module reads them (agent/db.py picks the database at import), and
which file is chosen when the server starts:

  APPLYALTER_ENV=development (default)  backend/.env.development   local: the dev Postgres (`npm run db`), test data
  APPLYALTER_ENV=production             backend/.env.production    the live database (Neon) and settings

`npm run dev` runs development; `npm run dev:prod` (or `--env=production` on scripts/py.mjs) runs production.
backend/.env, if present, is read after the chosen file for settings shared by both; it never overrides it.
On a host (Render) there are no files: its dashboard sets the variables, and those always win over files.
"""
import os
import time
from pathlib import Path

from dotenv import load_dotenv

APP_ENV = (os.getenv("APPLYALTER_ENV") or "development").strip().lower()
_BACKEND = Path(__file__).resolve().parent.parent
ENV_FILE = _BACKEND / f".env.{APP_ENV}"
load_dotenv(ENV_FILE)
load_dotenv(_BACKEND / ".env")

# Development needs no settings file for its database: the local Postgres that `npm run db` starts
# (docker-compose.dev.yml). Production never gets a default: it must name its database.
DEV_DATABASE_URL = "postgresql://applyalter:applyalter@localhost:5433/applyalter"
if APP_ENV == "development" and not (os.getenv("DATABASE_URL") or "").strip():
    os.environ["DATABASE_URL"] = DEV_DATABASE_URL

# The server's clock is India time, whatever the host's is (Render runs on UTC). Every timestamp the app writes is
# a plain datetime.now() string with no zone, and the browser shows it as local time; "today" and "this month" in
# SQL filters (db.today(), db.month_start()) start at midnight IST. Without this, admin times were 5:30 h off and
# "today" began at 5:30 am. APP_TZ changes it. Rows written before this change keep their UTC times.
# Windows has no tzset and doesn't know names like "Asia/Kolkata": it takes them for UTC, so on a developer's computer
# "today" began at 5:30 am again. There the computer's own clock is used.
if hasattr(time, "tzset"):
    os.environ["TZ"] = (os.getenv("APP_TZ") or "Asia/Kolkata").strip()
    time.tzset()
