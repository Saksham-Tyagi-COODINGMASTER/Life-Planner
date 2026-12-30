#!/usr/bin/env bash
# Lifetime Planner — one-command start for macOS and Linux.
set -euo pipefail
cd "$(dirname "$0")"

PY=python3
if ! command -v "$PY" >/dev/null 2>&1; then
  PY=python
fi

if [ ! -x "backend/.venv/bin/python" ]; then
  echo "Creating Python virtual environment in backend/.venv ..."
  "$PY" -m venv backend/.venv
fi

echo "Checking backend dependencies ..."
backend/.venv/bin/python -m pip install --disable-pip-version-check -q -r backend/requirements.txt

if [ ! -f "frontend/dist/index.html" ]; then
  if command -v npm >/dev/null 2>&1; then
    echo "Building the frontend (first run only) ..."
    (cd frontend && (npm ci || npm install) && npm run build)
  else
    echo "frontend/dist is missing and npm was not found. Install Node.js 20+ and run: cd frontend && npm ci && npm run build" >&2
    exit 1
  fi
fi

URL="http://127.0.0.1:${LP_PORT:-8000}"
echo "Starting Lifetime Planner at $URL  (press Ctrl+C to stop)"

(
  sleep 2
  if command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 || true
  elif command -v open >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1 || true
  fi
) &

exec backend/.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port "${LP_PORT:-8000}"
