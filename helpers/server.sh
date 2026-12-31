#!/bin/bash

# Test Server Starter Script for GRQ Validation Dashboard
#
# This script provides an easy way to start the test server
#
# Usage:
#   ./helpers/server.sh [port]
#
# Default port is 8000 if not specified.

set -euo pipefail

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Change to project root directory
cd "$PROJECT_ROOT"

# Check if Python 3 is installed
if ! command -v python3 &> /dev/null; then
    echo "❌ Error: Python 3 is not installed or not in PATH" >&2
    echo "Please install Python 3 from https://www.python.org/" >&2
    exit 1
fi

# Get port from command line arguments or use default
PORT=${1:-8000}

echo "🚀 Starting GRQ Validation Dashboard Test Server" >&2
echo "📁 Project root: $PROJECT_ROOT" >&2
echo "🌐 Server will be available at: http://127.0.0.1:$PORT" >&2
echo "⏹️  Press Ctrl+C to stop the server" >&2
echo "" >&2

# Start the server using Python 3
exec python3 -B "$SCRIPT_DIR/server.py" "$PORT"
