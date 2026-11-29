"""ApplyAlter backend.

Settings files are loaded here, before any module reads them (agent/db.py picks the database at import), and
which file is chosen when the server starts:

  APPLYALTER_ENV=development (default)  backend/.env.development   local: SQLite file in backend/data, test data
  APPLYALTER_ENV=production             backend/.env.production    the live database (Neon) and settings

`npm run dev` runs development; `npm run dev:prod` (or `--env=production` on scripts/py.mjs) runs production.
backend/.env, if present, is read after the chosen file for settings shared by both; it never overrides it.
On a host (Render) there are no files: its dashboard sets the variables, and those always win over files.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

APP_ENV = (os.getenv("APPLYALTER_ENV") or "development").strip().lower()
_BACKEND = Path(__file__).resolve().parent.parent
ENV_FILE = _BACKEND / f".env.{APP_ENV}"
load_dotenv(ENV_FILE)
load_dotenv(_BACKEND / ".env")
