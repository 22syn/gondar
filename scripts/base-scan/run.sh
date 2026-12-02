#!/usr/bin/env bash
# Weekly base-before-breakout scan. Loads GOOGLE_SHEET_ID / TELEGRAM_* from the repo .env,
# falling back to the sibling smart-volume-radar-engine .env. Prints no values.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
load_env() { [ -f "$1" ] && { set -a; . "$1"; set +a; } || true; }
load_env "$REPO/.env"
if [ -z "${GOOGLE_SHEET_ID:-}" ] || [ -z "${TELEGRAM_BOT_TOKEN:-}" ]; then
  load_env "$HOME/dev/smart-volume-radar-engine/.env"
fi
PY="$HERE/.venv/bin/python"
[ -x "$PY" ] || PY="$(command -v python3)"
exec "$PY" "$HERE/scan.py" "$@"
