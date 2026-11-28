"""Command-line interface for a local account (the web app uses agent/api.py).

  python main.py --email you@x.com run [--no-ai]
  python main.py --email you@x.com list [--status S]
  python main.py --email you@x.com mark ID STATUS
"""
from __future__ import annotations

import argparse
import logging
import sys

from agent import account, db, pipeline
from agent.config import ConfigError
from agent.llm import LLMError


def main():
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(message)s")
    p = argparse.ArgumentParser(description="ApplyAlter CLI")
    p.add_argument("--email", required=True, help="account email (create it in the web app first)")
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--no-ai", action="store_true", help="fetch + filter only (free)")
    lst = sub.add_parser("list")
    lst.add_argument("--status", choices=db.STATUSES)
    m = sub.add_parser("mark")
    m.add_argument("id", type=int)
    m.add_argument("status", choices=db.STATUSES)
    args = p.parse_args()

    conn = db.connect()
    user = db.user_by_email(conn, args.email)
    if not user:
        sys.exit(f"No account for {args.email}. Sign up in the web app first.")
    uid = user["id"]

    try:
        if args.cmd == "run":
            res = pipeline.run(account.context(conn, uid), use_ai=not args.no_ai, progress=print)
            for err in res.errors:
                print("  !", err)
        elif args.cmd == "list":
            for row in db.search(conn, uid, args.status):
                score = row["score"] if row["score"] is not None else "--"
                print(f"[{row['id']:>4}] {score:>3}  {row['status']:<11} {row['title'][:45]:<45} {row['company'][:25]}")
        elif args.cmd == "mark":
            if not db.get(conn, uid, args.id):
                sys.exit(f"No job with id {args.id}")
            db.set_status(conn, uid, args.id, args.status)
            print(f"Job {args.id} -> {args.status}")
    except (ConfigError, LLMError) as e:
        sys.exit(f"Error: {e}")


if __name__ == "__main__":
    main()
