#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
POLICY_SRC="$ROOT/browser/policies/tampermonkey.json"
POLICY_DIR="/etc/opt/chrome/policies/managed"
POLICY_DST="$POLICY_DIR/tampermonkey.json"

if [[ ! -f "$POLICY_SRC" ]]; then
  echo "Missing policy file: $POLICY_SRC" >&2
  exit 1
fi

sudo mkdir -p "$POLICY_DIR"
sudo cp "$POLICY_SRC" "$POLICY_DST"
echo "Installed Chrome policy: $POLICY_DST"
