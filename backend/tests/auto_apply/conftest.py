"""Fixtures of the Auto apply tests; the database and environment come from tests/conftest.py."""
import pytest
from fastapi.testclient import TestClient

from agent import db, platform_settings, security
from agent.api import app


@pytest.fixture()
def conn():
    c = db.connect()
    platform_settings.save_settings(c, {"apply_ready_enabled": True})
    yield c
    c.close()


RESUME = """Asha Rao
Frontend Developer
Bengaluru

Skills
Frontend: React, Next.js, TypeScript, JavaScript, HTML, CSS, Redux, Tailwind CSS
Backend: Node.js, REST APIs, Git

Experience
Frontend Developer, Udaan Web, Jan 2023 - Present
Built the booking app in React and Next.js with TypeScript
Connected 14 REST APIs and cut load time by 40%
Moved shared state to Redux and wrote the React component library
Reviewed pull requests on GitHub

Education
B.Tech, 2022
"""


@pytest.fixture()
def resume():
    return RESUME


@pytest.fixture()
def login(conn):
    """login("a@x.com") -> a client signed in the way the app signs people in (same cookie)."""
    def make(email="asha@x.com", resume=RESUME, cfg=None):
        uid = db.create_user(conn, email, "Asha", "x", cfg or {"search": {"locations": ["Bengaluru", "Pune"], "remote_ok": True},
                                                               "profile": {"experience_years": 3}}, email_verified=True)
        db.update_settings(conn, uid, resume_text=resume)
        c = TestClient(app, raise_server_exceptions=False)
        c.cookies.set("session", security.create_token(uid, db.user_by_id(conn, uid)["session_epoch"]))
        c.uid = uid
        return c
    return make
