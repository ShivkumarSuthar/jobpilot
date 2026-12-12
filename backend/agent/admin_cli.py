"""Manage who is an admin, from the server's command line (no web login needed).

    npm run admin -- list
    npm run admin -- add you@example.com
    npm run admin -- remove someone@example.com
    npm run admin -- reset-2fa you@example.com   (lost phone and recovery codes: turns 2FA off, logs out everywhere)

Or directly from backend/: python -m agent.admin_cli list
Admins can also promote other users on the Admin page, and ADMIN_EMAILS in backend/.env makes those
addresses admin at signup (or at their next login once verified).
"""
from __future__ import annotations

import sys

from . import db


def main(argv: list[str]) -> int:
    from . import APP_ENV
    from urllib.parse import urlparse

    host = urlparse(db.DATABASE_URL).hostname if db.DATABASE_URL else None
    print(f"Environment: {APP_ENV} (Postgres at {host or 'nowhere: DATABASE_URL is not set'})")
    if not argv or argv[0] not in ("list", "add", "remove", "reset-2fa") or (argv[0] != "list" and len(argv) != 2):
        print(__doc__.strip())
        return 2
    conn = db.connect()
    if argv[0] == "list":
        rows = conn.execute("SELECT email, role FROM users ORDER BY role = 'admin' DESC, id").fetchall()
        if not rows:
            print("No accounts yet.")
        for r in rows:
            print(f"{'admin' if r['role'] == 'admin' else 'user ':5}  {r['email']}")
        return 0

    email = argv[1].strip().lower()
    user = db.user_by_email(conn, email)
    if not user:
        print(f"No account with the email {email}. Sign up first, then run this again.")
        return 1
    if argv[0] == "reset-2fa":
        conn.execute("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = NULL, "
                     "mfa_recovery = NULL, session_epoch = session_epoch + 1 WHERE id = ?", (user["id"],))
        conn.commit()
        print(f"2FA is off for {email} and every session is logged out. Log in and set up 2FA again.")
        return 0
    if argv[0] == "add":
        conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user["id"],))
        conn.commit()
        print(f"{email} is now an admin. They'll see the Admin page after refreshing.")
        return 0
    if user["role"] != "admin":
        print(f"{email} is not an admin.")
        return 0
    conn.execute("UPDATE users SET role = 'user' WHERE id = ?", (user["id"],))
    conn.commit()
    left = db.count_admins(conn)
    print(f"{email} is no longer an admin.")
    if not left:
        print("Note: there is no admin now. Add one with: npm run admin -- add <email>")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
