#!/usr/bin/env bash
# Launch Chrome with Tampermonkey, sync local userscripts, open GuruShots.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

python3 - <<'PY' || pip install --user websocket-client
import websocket  # noqa: F401
print("websocket-client ok")
PY

"$ROOT/browser/bin/launch-chrome.sh" "https://gurushots.com/"
python3 "$ROOT/browser/bin/install-userscript.py"

echo
echo "Ready."
echo "  Chrome DevTools: http://127.0.0.1:9222"
echo "  GuruShots:       https://gurushots.com/"
echo "Sign in in the Chrome window, then open Challenges to exercise the script."
