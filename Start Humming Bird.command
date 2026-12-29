#!/bin/bash
# Double-click to run Humming Bird on this Mac. Close the window to stop it.
cd "$(dirname "$0")" || exit 1
if command -v node >/dev/null 2>&1; then exec node tools/serve.js 4321 --open; fi
if command -v python3 >/dev/null 2>&1; then echo "Humming Bird is at http://localhost:4321"; (sleep 1; open "http://localhost:4321/") & exec python3 -m http.server 4321 --bind 127.0.0.1 --directory public; fi
echo "Install Node.js from https://nodejs.org and double-click this file again."; read -r
