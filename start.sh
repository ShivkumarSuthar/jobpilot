#!/usr/bin/env bash
# Start JobPilot (backend + frontend) on Linux/macOS and open the browser.
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ] || [ ! -d frontend/node_modules ] || [ ! -d backend/.venv ]; then
  echo "First run: installing everything, this takes a few minutes..."
  npm run setup
fi
if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
  echo "Created backend/.env"
fi
( sleep 90; command -v xdg-open >/dev/null && xdg-open http://localhost:3000 || open http://localhost:3000 ) >/dev/null 2>&1 &
npm start   # fast mode; use "npm run dev" while editing code
