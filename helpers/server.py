#!/usr/bin/env python3
"""Serve docs/ on loopback with the Python standard library.

Run from the repository root: python3 -B helpers/server.py [port].
The default port is 8000; port 0 requests an available local port.
"""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import stat
import string
import sys
from urllib.parse import unquote

DOCS_ROOT = str((Path.cwd() / "docs").resolve())
ERROR_HEADERS = {"Content-Type": "text/plain;charset=UTF-8"}
MIME_TYPES = {
    ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
    ".ico": "image/x-icon", ".csv": "text/csv", ".tsv": "text/tab-separated-values",
    ".txt": "text/plain", ".xml": "application/xml", ".pdf": "application/pdf",
}


def get_mime_type(filename: str) -> str:
    extension = filename[filename.rfind("."):].lower() if "." in filename else ""
    return MIME_TYPES.get(extension, "application/octet-stream")


def resolve_request(url: str) -> tuple[str, str] | None:
    """Return the confined target and normalised requested name, or refuse it."""
    encoded = url[1:]
    if any(len(part) < 2 or any(c not in string.hexdigits for c in part[:2])
           for part in encoded.split("%")[1:]):
        return None
    try:
        decoded = unquote(encoded, errors="strict")
    except UnicodeError:
        return None
    if "\0" in decoded or Path(decoded).is_absolute():
        return None
    if decoded in ("", "/", "docs", "docs/"):
        decoded = "index.html"
    elif decoded.startswith("docs/"):
        decoded = decoded[5:]
    root = Path(DOCS_ROOT)
    # Normalise the entire path before following symlinks, including missing tails.
    requested = Path(os.path.normpath(root / decoded))
    if requested == root:
        requested = root / "index.html"
    try:
        target = requested.resolve()
        relative = target.relative_to(root)
    except (ValueError, OSError, RuntimeError):
        return None
    if str(relative).startswith(".."):
        return None
    return str(target), str(requested)


def read_response(path: str) -> tuple[int, dict, bytes]:
    resolved = resolve_request(path)
    if resolved is None:
        return 404, ERROR_HEADERS, b"Not Found"
    filename, requested = resolved
    try:
        target = Path(filename)
        if not stat.S_ISREG(target.stat().st_mode):
            return 404, ERROR_HEADERS, b"Not Found"
        body = target.read_bytes()
    except FileNotFoundError:
        return 404, ERROR_HEADERS, b"File Not Found"
    except OSError:
        return 500, ERROR_HEADERS, b"Internal Server Error"
    return 200, {
        "Content-Type": get_mime_type(requested),
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
    }, body


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        self.serve_file(include_body=True)

    def do_HEAD(self) -> None:
        self.serve_file(include_body=False)

    # The original static handler served the same resource for these methods.
    do_POST = do_GET
    do_PUT = do_GET
    do_PATCH = do_GET
    do_DELETE = do_GET
    do_OPTIONS = do_GET

    def serve_file(self, include_body: bool) -> None:
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        status, headers, body = read_response(path)
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if include_body:
            self.wfile.write(body)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", nargs="?", type=int, default=8000)
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(json.dumps({"hostname": server.server_address[0], "port": server.server_address[1]}), flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            return


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        print(f"[server] FAIL: {error}", file=sys.stderr)
        sys.exit(1)
