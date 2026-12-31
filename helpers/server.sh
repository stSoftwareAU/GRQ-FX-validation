#!/bin/bash

# Test Server Starter Script for GRQ Validation Dashboard
#
# This script provides an easy way to start the test server
#
# Usage:
#   ./helpers/server.sh [port]
#
# Default port is 8000 if not specified.

set -e

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Change to project root directory
cd "$PROJECT_ROOT"

# Check if Python is installed
if ! command -v python3 &> /dev/null; then
    echo "❌ Error: Python 3 is not installed or not in PATH"
    echo "Please install Python 3.10 or newer"
    exit 1
fi

# Get port from command line arguments or use default
PORT=${1:-8000}

echo "🚀 Starting GRQ Validation Dashboard Test Server"
echo "📁 Project root: $PROJECT_ROOT"
echo "🌐 Server will be available at: http://localhost:$PORT"
echo "⏹️  Press Ctrl+C to stop the server"
echo ""

# Start the server using Python
exec python3 -B "$SCRIPT_DIR/server.py" "$PORT"
