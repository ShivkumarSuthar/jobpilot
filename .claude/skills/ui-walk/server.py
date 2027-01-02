"""A second backend for walking through the app: its own database, example accounts, no keys (so no email, SMS or AI).

Run with backend/.venv's Python from backend/:  python ../.claude/skills/ui-walk/server.py
The database is emptied at every start, so the name is fixed here: it can never be the developer's own."""
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

DB = "applyalter_walk"
PORT = 8001
backend = Path(__file__).resolve().parents[3] / "backend"
sys.path.insert(0, str(backend))

# Everything named in the developer's .env files is switched off ("" = not set), before the app reads them.
for name in (".env", ".env.development", ".env.production"):
    f = backend / name
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            key = line.split("=", 1)[0].strip().removeprefix("export ").strip()
            if key and not key.startswith("#"):
                os.environ[key] = ""
os.environ.update({
    "APPLYALTER_ENV": "development", "APPLYALTER_DATA_DIR": tempfile.mkdtemp(prefix="applyalter-walk-"),
    "APPLYALTER_SCHEDULER": "off", "GEOIP_AUTO_DOWNLOAD": "off", "ADMIN_EMAILS": "admin@walk.test",
    "DATABASE_URL": f"postgresql://applyalter:applyalter@localhost:5433/{DB}"})

import psycopg  # noqa: E402

admin = psycopg.connect("postgresql://applyalter:applyalter@localhost:5433/postgres", autocommit=True)
admin.execute(f"DROP DATABASE IF EXISTS {DB} WITH (FORCE)")
admin.execute(f"CREATE DATABASE {DB}")
admin.close()

from fastapi.testclient import TestClient  # noqa: E402

from agent import api, db, email_check  # noqa: E402

email_check._lookup = lambda domain: False  # no DNS
PASSWORD = "walk-Through-2027"
TEXT = ("We are hiring a frontend engineer to build our payments dashboard in React and TypeScript. You will own "
        "features end to end, work with design, review code and mentor juniors. Requirements: 3+ years of React, "
        "TypeScript, REST APIs, testing. Benefits: health insurance, learning budget, flexible hours.")
RESUME = """Aarav Sharma
Frontend Engineer
Jaipur, India | +91 98765 43210 | user@walk.test

SUMMARY
Frontend engineer with 4 years of experience building dashboards in React and TypeScript.

EXPERIENCE
Frontend Engineer, FinPay Labs, Jaipur (Jan 2023 - Present)
- Built the merchant dashboard in React and TypeScript used by 400 shops.
- Cut page load time from 4.1 s to 1.9 s by splitting the bundle.
Junior Developer, Webkul, Noida (Jun 2021 - Dec 2022)
- Wrote 30 reusable components and their tests.

EDUCATION
B.Sc. Information Technology, Mumbai University, 2021

SKILLS
React, TypeScript, JavaScript, HTML, CSS, Redux, Node.js, Git
"""
JOBS = [("Frontend Engineer", "Northwind Labs", "Jaipur", 88, "new"), ("React Developer", "Bluepeak Software", "Remote", 84, "new"),
        ("Senior UI Developer", "Kestrel Systems", "Bengaluru", 79, "shortlisted"), ("Web Developer", "Mapleline Tech", "Pune", 62, "new"),
        ("Full Stack Developer with a very long job title that has to wrap somewhere", "Quartz and Partners Technology Services Private Limited", "Hyderabad, Telangana, India", None, "new"),
        ("Frontend Engineer", "Redwood Apps", "Mumbai", 81, "applied"), ("UI Engineer", "Copperfield", "Delhi", 77, "interview"),
        ("React Native Developer", "Saffron Stack", "Chennai", 45, "rejected"), ("JavaScript Developer", "Indigo Works", "Kochi", 90, "offer")]


def ok(r):
    if r.status_code >= 300:
        raise SystemExit(f"seed failed: {r.request.url} {r.status_code} {r.text[:400]}")
    return r.json()


def account(email: str, jobs: int):
    c = TestClient(api.app)
    uid = ok(c.post("/api/auth/signup", json={"name": "Aarav Sharma", "email": email, "password": PASSWORD, "terms": True}))["id"]
    conn = db.connect()
    conn.execute("UPDATE users SET email_verified = 1 WHERE id = ?", (uid,))
    conn.commit()
    if not jobs:
        conn.close()
        return
    ok(c.put("/api/resume", json={"text": RESUME}))
    cfg = ok(c.get("/api/config"))
    cfg["search"].update(keywords=["UI Engineer", "React Engineer"], locations=["Jaipur", "Kochi"], skills=["React", "TypeScript", "Redux"])
    cfg.setdefault("meta", {})["search_reviewed"] = True
    ok(c.put("/api/config", json=cfg))
    ok(c.put("/api/apply/profile", json={"first_name": "Aarav", "last_name": "Sharma", "email": email, "phone": "+91 98765 43210",
                                                      "city": "Jaipur", "country": "India", "experience_years": 4, "notice_period_days": 30}))
    setup = ok(c.get("/api/auth/me"))["setup"]
    if not (setup["resume"] and setup["target_role"] and setup["details"]):
        raise SystemExit(f"seed: {email} would be sent to the setup: {setup}")
    for n in range(jobs):
        title, company, place, score, status = JOBS[n % len(JOBS)]
        at = (datetime.now() - timedelta(days=n // 4, hours=n % 5)).isoformat(timespec="seconds")
        conn.execute(
            "INSERT INTO jobs (user_id, job_key, source, title, company, location, url, description, posted, fetched_at, skill_matches, "
            "score, verdict, matching, missing, reason, status, status_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (uid, f"greenhouse:{n}", "greenhouse", title, company, place, f"https://boards.greenhouse.io/walk/jobs/{n}", TEXT, at[:10], at,
             json.dumps(["React", "TypeScript"]), score, None if score is None else "strong" if score >= 85 else "good" if score >= 65 else "weak",
             json.dumps(["React", "TypeScript"]), json.dumps(["GraphQL"]), "Your React work fits this role.", "new", at))
    conn.commit()
    made = conn.execute("SELECT id, job_key FROM jobs WHERE user_id = ? ORDER BY id", (uid,)).fetchall()
    conn.close()
    for row in made:  # moved the way a user does it, so the dates of each stage are there too
        status = JOBS[int(row["job_key"].split(":")[1]) % len(JOBS)][4]
        for step in (["applied", status] if status in ("interview", "offer", "rejected") else [status] if status != "new" else []):
            ok(c.patch(f"/api/jobs/{row['id']}", json={"status": step}))


account("user@walk.test", 60)
account("new@walk.test", 0)
account("admin@walk.test", 3)
print("READY", flush=True)

import uvicorn  # noqa: E402

uvicorn.run(api.app, host="127.0.0.1", port=PORT, log_level="warning")
