#!/usr/bin/env bash
# SakshyaTrace One-Click Local Launcher (macOS / Linux)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND="$ROOT/frontend"

echo "=== SakshyaTrace Local Setup & Launcher ==="

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 20+ is required. Install from https://nodejs.org/"
  exit 1
fi
echo "[OK] Detected Node.js $(node -v)"

if [ ! -f "$FRONTEND/.env.local" ] && [ -f "$FRONTEND/.env.example" ]; then
  cp "$FRONTEND/.env.example" "$FRONTEND/.env.local"
  echo "[INFO] Created frontend/.env.local from .env.example."
  echo "       /verify, /enf-lab, /enf-archive & Pre-Loaded Demo work immediately."
  echo "       Set DATABASE_URL + SAKSHYA_SESSION_SECRET for persistent Neon vaults."
fi

cd "$FRONTEND"
if [ ! -d "node_modules" ]; then
  echo "[INFO] Installing frontend dependencies (npm install)..."
  npm install
fi

echo "[OK] Launching SakshyaTrace at http://localhost:3000 ..."
(
  sleep 4
  if command -v open >/dev/null 2>&1; then open "http://localhost:3000"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "http://localhost:3000"
  fi
) &

npm run dev
