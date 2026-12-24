#!/usr/bin/env bash
# Run the ProVerif scaffold. Set PROVERIF to the binary path if it is not on PATH.
set -euo pipefail
cd "$(dirname "$0")"
PV="${PROVERIF:-proverif}"
for f in poa_handshake.pv poa_handshake_noguard.pv; do
  echo "== $f"
  "$PV" "$f" | grep '^RESULT'
done
