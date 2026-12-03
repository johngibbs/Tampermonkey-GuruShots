#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROFILE="${CHROME_PROFILE_DIR:-$ROOT/browser/chrome-profile}"
LOG_DIR="$ROOT/browser/logs"
PORT="${REMOTE_DEBUGGING_PORT:-9222}"
URL="${1:-about:blank}"

mkdir -p "$PROFILE" "$LOG_DIR"
"$ROOT/browser/bin/apply-policy.sh"

# Prefer the real binary so Cursor's CDP wrapper does not override our profile/port.
CHROME_BIN="${CHROME_BIN:-/usr/bin/google-chrome-stable}"
if [[ ! -x "$CHROME_BIN" ]]; then
  CHROME_BIN="$(command -v google-chrome-stable || command -v google-chrome)"
fi

if curl -fsS "http://127.0.0.1:${PORT}/json/version" >/dev/null 2>&1; then
  echo "Chrome already listening on :${PORT}"
  exit 0
fi

# Stop a previous profile-bound instance if present.
pkill -f "--user-data-dir=${PROFILE}" >/dev/null 2>&1 || true
sleep 1

DISPLAY="${DISPLAY:-:1}" \
  "$CHROME_BIN" \
  --user-data-dir="$PROFILE" \
  --no-sandbox \
  --disable-gpu \
  --no-first-run \
  --no-default-browser-check \
  --remote-debugging-port="$PORT" \
  --window-size=1400,900 \
  "$URL" \
  >"$LOG_DIR/chrome.log" 2>&1 &

echo "Started Chrome pid $! (profile=$PROFILE port=$PORT)"

for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/json/version" >/dev/null 2>&1; then
    echo "DevTools ready on http://127.0.0.1:${PORT}"
    exit 0
  fi
  sleep 0.5
done

echo "Chrome failed to expose DevTools on :${PORT}" >&2
tail -n 40 "$LOG_DIR/chrome.log" >&2 || true
exit 1
