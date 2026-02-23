#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-3000}"

echo "Starting Chain Lens Web Server on http://0.0.0.0:$PORT"
node server.js
