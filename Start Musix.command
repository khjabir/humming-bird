#!/bin/bash
# Serves this folder to your own computer only, and opens it in the browser.
cd "$(dirname "$0")" || exit 1
port=8765; while lsof -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; do port=$((port+1)); done
echo "Musix is running at http://localhost:$port"; echo "Close this window to stop it."
(sleep 1; open "http://localhost:$port") &
exec python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1
