#!/usr/bin/env bash
# Start the Python test server: helpers/server.sh [port] (default 8000).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$(dirname "$SCRIPT_DIR")"

if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: Python 3 is not installed or not in PATH" >&2
    exit 1
fi

exec python3 -B "$SCRIPT_DIR/server.py" "${1:-8000}"
